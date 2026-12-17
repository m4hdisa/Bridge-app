//go:build windows

package main

import (
	"context"
	"fmt"
	"log"
	"net/netip"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	A "github.com/wiresock/ndisapi-go"
	D "github.com/wiresock/ndisapi-go/driver"
	N "github.com/wiresock/ndisapi-go/netlib"
	"golang.org/x/sys/windows"
)

// Router watches every packet leaving the computer's main network adapter (through the Windows
// Packet Filter driver). A connection from a program the rules name is turned around to a local
// proxy (see Proxy), which carries it through Bridge's SOCKS inbound; everything else passes
// untouched, so no other program notices anything. Built on the driver maker's Go library
// (github.com/wiresock/ndisapi-go, MIT) and its ProxiFyre example.
type Router struct {
	api   *A.NdisApi
	rules *Rules
	nat   *NAT
	self  uint32
	// New connections whose program Windows couldn't name (they keep their normal route), with a
	// few of them as examples, and the ones found only on a second look; reported once a minute.
	unknown  atomic.Int64
	late     atomic.Int64
	sampleMu sync.Mutex
	samples  []string
	proxies  map[uint16]*Proxy // by SOCKS inbound
	tcpOf    map[uint16]uint16 // SOCKS inbound -> local proxy TCP port
	udpOf    map[uint16]uint16
	isTCP    map[uint16]bool // local proxy ports, to spot their replies
	isUDP    map[uint16]bool
	noQuic   atomic.Bool // the VPN carries TCP only (see Config.NoQuic)

	ctx    context.Context
	cancel context.CancelFunc

	mu      sync.Mutex
	filter  *D.QueuedPacketFilter
	ifIndex int
	notify  windows.Handle
}

func openDriver() (*A.NdisApi, error) {
	api, err := A.NewNdisApi()
	if err != nil {
		return nil, fmt.Errorf("can't open the Windows Packet Filter driver: %w", err)
	}
	if !api.IsDriverLoaded() {
		api.Close()
		return nil, fmt.Errorf("the Windows Packet Filter driver is not installed")
	}
	return api, nil
}

func NewRouter(c *Config) (*Router, error) {
	api, err := openDriver()
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(context.Background())
	r := &Router{
		api:     api,
		rules:   NewRules(c),
		nat:     NewNAT(),
		self:    uint32(os.Getpid()),
		proxies: map[uint16]*Proxy{},
		tcpOf:   map[uint16]uint16{},
		udpOf:   map[uint16]uint16{},
		isTCP:   map[uint16]bool{},
		isUDP:   map[uint16]bool{},
		ctx:     ctx,
		cancel:  cancel,
	}
	r.noQuic.Store(c.NoQuic)
	for _, inbound := range r.rules.Ports() {
		p, err := NewProxy(inbound, c.User, c.Password, r.nat)
		if err != nil {
			r.Close()
			return nil, fmt.Errorf("can't open a local proxy: %w", err)
		}
		r.proxies[inbound] = p
		r.tcpOf[inbound], r.udpOf[inbound] = p.TCPPort(), p.UDPPort()
		r.isTCP[p.TCPPort()], r.isUDP[p.UDPPort()] = true, true
	}
	return r, nil
}

// Start begins redirecting, and follows the computer to another network (Wi-Fi to cable...).
func (r *Router) Start() error {
	for _, p := range r.proxies {
		go p.Serve(r.ctx)
	}
	go r.sweep()
	if err := r.attach(); err != nil {
		return err
	}
	h, err := N.NotifyIpInterfaceChange(r.networkChanged, 0, false)
	if err != nil {
		log.Printf("won't follow network changes: %v", err)
	} else {
		r.notify = h
	}
	return nil
}

// attach starts filtering the adapter Windows uses to reach the internet.
func (r *Router) attach() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.filter != nil {
		r.filter.Close()
		r.filter = nil
	}
	adapters, err := r.api.GetTcpipBoundAdaptersInfo()
	if err != nil {
		return err
	}
	index, name, err := internetAdapter(r.api, adapters)
	if err != nil {
		return err
	}
	filter, err := D.NewQueuedPacketFilter(r.ctx, r.api, adapters, nil, r.outgoing)
	if err != nil {
		return err
	}
	if err := filter.StartFilter(index); err != nil {
		return err
	}
	r.filter = filter
	r.ifIndex = index
	log.Printf("redirecting on %s", name)
	return nil
}

func (r *Router) networkChanged(_ uintptr, _ *windows.MibIpInterfaceRow, _ N.MibNotificationType) uintptr {
	go func() {
		// Let the new network settle first.
		time.Sleep(time.Second)
		adapters, err := r.api.GetTcpipBoundAdaptersInfo()
		if err != nil {
			return
		}
		index, _, err := internetAdapter(r.api, adapters)
		r.mu.Lock()
		same := err == nil && index == r.ifIndex && r.filter != nil
		r.mu.Unlock()
		if err != nil || same {
			return
		}
		if err := r.attach(); err != nil {
			log.Printf("couldn't move to the new network: %v", err)
		}
	}()
	return 0
}

func (r *Router) sweep() {
	t := time.NewTicker(15 * time.Second)
	defer t.Stop()
	reported := time.Now()
	for {
		select {
		case <-r.ctx.Done():
			return
		case now := <-t.C:
			r.nat.Sweep(now)
			if now.Sub(reported) >= time.Minute {
				reported = now
				r.sampleMu.Lock()
				samples := r.samples
				r.samples = nil
				r.sampleMu.Unlock()
				if n := r.unknown.Swap(0); n > 0 {
					log.Printf("%d new connection(s) in the last minute had no program Windows could name; they kept the normal route. For example: %s", n, strings.Join(samples, " | "))
				}
				if n := r.late.Swap(0); n > 0 {
					log.Printf("%d new connection(s) in the last minute were found only on a second look", n)
				}
			}
		}
	}
}

// Close stops redirecting; the adapter goes back to normal at once.
func (r *Router) Close() {
	if r.notify != 0 {
		_ = N.CancelMibChangeNotify2(r.notify)
	}
	r.mu.Lock()
	if r.filter != nil {
		r.filter.Close()
		r.filter = nil
	}
	r.mu.Unlock()
	r.cancel()
	r.api.Close()
}

// program is the full path of the program behind a new connection, or "" (also for this one).
func (r *Router) program(udp bool, src, dst netip.AddrPort) string {
	pid, err := connectionOwner(udp, src, dst)
	if err != nil && !udp {
		// Windows may list a connection a moment after its first packet leaves.
		time.Sleep(3 * time.Millisecond)
		if pid, err = connectionOwner(udp, src, dst); err == nil {
			r.late.Add(1)
		}
	}
	if err != nil {
		r.noProgram(udp, src, dst, err)
		return ""
	}
	if pid == r.self || pid == 4 {
		return ""
	}
	path, err := programPath(pid)
	if err != nil {
		r.noProgram(udp, src, dst, err)
		return ""
	}
	return path
}

func (r *Router) noProgram(udp bool, src, dst netip.AddrPort, err error) {
	r.unknown.Add(1)
	proto := "tcp"
	if udp {
		proto = "udp"
	}
	r.sampleMu.Lock()
	if len(r.samples) < 4 {
		r.samples = append(r.samples, fmt.Sprintf("%s %s -> %s: %v", proto, src, dst, err))
	}
	r.sampleMu.Unlock()
}

// refuse answers a UDP packet with "port unreachable", so the program tries TCP at once.
func refuse(f Frame, b *A.IntermediateBuffer) A.FilterAction {
	n := f.Unreachable()
	if n == 0 {
		return A.FilterActionDrop
	}
	b.Length = uint32(n)
	return A.FilterActionRedirect
}

// outgoing decides about one packet leaving the computer.
func (r *Router) outgoing(_ A.Handle, b *A.IntermediateBuffer) A.FilterAction {
	f, ok := ParseFrame(b.Buffer[:b.Length])
	if !ok {
		return A.FilterActionPass
	}
	tcp := f.TCP()
	src, dst := f.Src(), f.Dst()

	// A reply from a local proxy to a redirected program: give it the real server's address back.
	if !f.V6() && ((tcp && r.isTCP[f.SrcPort()]) || (!tcp && r.isUDP[f.SrcPort()])) {
		flow := r.nat.Get(tcp, FlowKey{dst, f.DstPort()})
		if flow == nil {
			return A.FilterActionPass
		}
		if tcp && f.Flags()&(tcpFIN|tcpRST) != 0 {
			flow.closed.CompareAndSwap(0, time.Now().Unix())
		}
		f.SetSrcPort(flow.Dst.Port())
		f.Turn()
		f.Seal()
		return A.FilterActionRedirect
	}

	key := FlowKey{dst, f.SrcPort()}
	flow := r.nat.Get(tcp, key)
	quic := !tcp && f.DstPort() == 443 && r.noQuic.Load()
	if quic && flow != nil {
		return refuse(f, b)
	}
	// A new connection on the port of one that closed a moment ago (or that went to another port)
	// starts over, instead of being sent after the old one and forgotten 30 seconds later.
	if flow != nil && tcp && f.Flags()&(tcpSYN|tcpACK) == tcpSYN && (flow.closed.Load() != 0 || flow.Dst.Port() != f.DstPort()) {
		r.nat.Forget(tcp, key, flow)
		flow = nil
	}
	if flow != nil {
		flow.Touch()
		if tcp && f.Flags()&(tcpFIN|tcpRST) != 0 {
			flow.closed.CompareAndSwap(0, time.Now().Unix())
		}
		f.SetDstPort(flow.ProxyPort)
		f.Turn()
		f.Seal()
		return A.FilterActionRedirect
	}

	// Only the start of a connection (or a new UDP destination) is looked at further.
	if tcp && f.Flags()&(tcpSYN|tcpACK) != tcpSYN {
		return A.FilterActionPass
	}
	if Local(dst) {
		return A.FilterActionPass
	}
	path := r.program(!tcp, netip.AddrPortFrom(src, f.SrcPort()), netip.AddrPortFrom(dst, f.DstPort()))
	inbound := r.rules.For(path, dst)
	if inbound == 0 {
		return A.FilterActionPass
	}
	// The local proxies speak IPv4; a program on the VPN that tries IPv6 is refused, so it falls
	// back to IPv4 instead of going around the VPN.
	if f.V6() {
		return A.FilterActionDrop
	}
	if quic {
		return refuse(f, b)
	}
	proxyPort := r.tcpOf[inbound]
	if !tcp {
		proxyPort = r.udpOf[inbound]
	}
	flow = r.nat.Add(tcp, key, &Flow{Dst: netip.AddrPortFrom(dst, f.DstPort()), ProxyPort: proxyPort})
	f.SetDstPort(flow.ProxyPort)
	f.Turn()
	f.Seal()
	return A.FilterActionRedirect
}
