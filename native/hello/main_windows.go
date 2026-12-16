// bridge-hello: a small SOCKS5 relay between aether.exe and Cloudflare's WARP gateways that hides
// the server name in a tunnel's first message (the TLS ClientHello) from the firewall. It sends one
// junk byte as TCP urgent data at the start, which Cloudflare's side leaves out and a firewall
// reading the stream doesn't (see split in hello.go). No administrator rights and no driver.
//
//	bridge-hello relay <port> <style>   listens on 127.0.0.1:<port>, prints "ready"; ends with its stdin
//	bridge-hello network                prints which network this PC is on, as JSON
//
// Part of Bridge (GPL-3.0-or-later). The idea of hiding a ClientHello with urgent data is from
// github.com/patterniha and from Aether; this is Bridge's own code.
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/netip"
	"os"
	"strconv"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	msgOOB          = 1  // MSG_OOB
	ipUnicastIf     = 31 // IP_UNICAST_IF, IPV6_UNICAST_IF
	dialTimeout     = 10 * time.Second
	hardwareIf      = 1 // InterfaceAndOperStatusFlags.HardwareInterface
	operUp          = 1 // IfOperStatusUp
	ifTypePPP       = 23
	metricIfUnknown = 1 << 20
)

func main() {
	args := os.Args[1:]
	switch {
	case len(args) == 3 && args[0] == "relay":
		port, err := strconv.ParseUint(args[1], 10, 16)
		style, err2 := strconv.Atoi(args[2])
		if err != nil || err2 != nil {
			fail("bad arguments")
		}
		l, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", port))
		if err != nil {
			fail(err.Error())
		}
		fmt.Println("ready")
		// Bridge holds the other end of stdin: when it goes away, however it does, so does this.
		go func() {
			_, _ = io.Copy(io.Discard, os.Stdin)
			os.Exit(0)
		}()
		serve(l, style)
	case len(args) == 1 && args[0] == "network":
		_ = json.NewEncoder(os.Stdout).Encode(currentNetwork())
	default:
		fail("usage: bridge-hello relay <port> <style> | network")
	}
}

func fail(text string) {
	fmt.Fprintln(os.Stderr, text)
	os.Exit(1)
}

func serve(l net.Listener, style int) {
	for {
		c, err := l.Accept()
		if err != nil {
			time.Sleep(50 * time.Millisecond)
			continue
		}
		go func() {
			defer c.Close()
			if err := relay(c, style); err != nil {
				fmt.Fprintln(os.Stderr, err)
			}
		}()
	}
}

func relay(c net.Conn, style int) error {
	_ = c.SetDeadline(time.Now().Add(dialTimeout))
	to, err := socksRequest(c)
	if err != nil {
		return err
	}
	out, err := dial(to)
	if err != nil {
		_ = reply(c, replyUnreachable)
		return err
	}
	defer out.Close()
	if err := reply(c, replyOK); err != nil {
		return err
	}
	_ = c.SetDeadline(time.Time{})
	hello, err := readHello(c)
	if err != nil {
		return err
	}
	for i, p := range split(hello, style) {
		if i > 0 {
			time.Sleep(pause)
		}
		if p.oob {
			err = sendUrgent(out, p.data)
		} else {
			_, err = out.Write(p.data)
		}
		if err != nil {
			return err
		}
	}
	// A side that closes ends both: a tunnel has no use for half a connection.
	done := make(chan struct{}, 2)
	go func() { _, _ = io.Copy(out, c); done <- struct{}{} }()
	go func() { _, _ = io.Copy(c, out); done <- struct{}{} }()
	<-done
	return nil
}

// sendUrgent sends data with its last byte as TCP urgent data.
func sendUrgent(c *net.TCPConn, data []byte) error {
	raw, err := c.SyscallConn()
	if err != nil {
		return err
	}
	var sendErr error
	err = raw.Control(func(fd uintptr) {
		buf := windows.WSABuf{Len: uint32(len(data)), Buf: &data[0]}
		var sent uint32
		sendErr = windows.WSASend(windows.Handle(fd), &buf, 1, &sent, msgOOB, nil, nil)
	})
	if err != nil {
		return err
	}
	return sendErr
}

// dial connects to a gateway, past Bridge's own VPN when it is on: through the VPN adapter the
// urgent byte would end up inside the stream (sing-box makes the connection again itself).
func dial(to netip.AddrPort) (*net.TCPConn, error) {
	d := net.Dialer{Timeout: dialTimeout}
	v6 := to.Addr().Is6()
	if throughVPN(to.Addr()) {
		r, ok := pickRoute(defaultRoutes(v6))
		if !ok {
			return nil, fmt.Errorf("no way to %s past the VPN", to)
		}
		d.Control = bindTo(r.index, v6)
	}
	c, err := d.Dial("tcp", to.String())
	if err != nil {
		return nil, err
	}
	return c.(*net.TCPConn), nil
}

func bindTo(index uint32, v6 bool) func(string, string, syscall.RawConn) error {
	return func(_, _ string, raw syscall.RawConn) error {
		var setErr error
		err := raw.Control(func(fd uintptr) {
			if v6 {
				setErr = windows.SetsockoptInt(windows.Handle(fd), windows.IPPROTO_IPV6, ipUnicastIf, int(index))
				return
			}
			// For IPv4 the index goes in network byte order.
			b := [4]byte{byte(index >> 24), byte(index >> 16), byte(index >> 8), byte(index)}
			setErr = windows.SetsockoptInt(windows.Handle(fd), windows.IPPROTO_IP, ipUnicastIf, int(*(*int32)(unsafe.Pointer(&b))))
		})
		if err != nil {
			return err
		}
		return setErr
	}
}

func throughVPN(a netip.Addr) bool {
	var sa windows.Sockaddr = &windows.SockaddrInet4{}
	if a.Is6() {
		sa = &windows.SockaddrInet6{Addr: a.As16()}
	} else {
		sa = &windows.SockaddrInet4{Addr: a.As4()}
	}
	var index uint32
	if windows.GetBestInterfaceEx(sa, &index) != nil {
		return false
	}
	row := windows.MibIfRow2{InterfaceIndex: index}
	return windows.GetIfEntry2Ex(windows.MibIfEntryNormal, &row) == nil && windows.UTF16ToString(row.Alias[:]) == vpnAdapter
}

// defaultRoutes lists the default routes of adapters that are up.
func defaultRoutes(v6 bool) []route {
	family := uint16(windows.AF_INET)
	if v6 {
		family = windows.AF_INET6
	}
	var table *windows.MibIpForwardTable2
	if windows.GetIpForwardTable2(family, &table) != nil {
		return nil
	}
	defer windows.FreeMibTable(unsafe.Pointer(table))
	var out []route
	for _, r := range table.Rows() {
		if r.DestinationPrefix.PrefixLength != 0 {
			continue
		}
		row := windows.MibIfRow2{InterfaceIndex: r.InterfaceIndex}
		if windows.GetIfEntry2Ex(windows.MibIfEntryNormal, &row) != nil || row.OperStatus != operUp {
			continue
		}
		metric := uint64(metricIfUnknown)
		ip := windows.MibIpInterfaceRow{Family: family, InterfaceIndex: r.InterfaceIndex}
		if windows.GetIpInterfaceEntry(&ip) == nil {
			metric = uint64(ip.Metric)
		}
		out = append(out, route{
			index:  r.InterfaceIndex,
			name:   windows.UTF16ToString(row.Alias[:]),
			metric: metric + uint64(r.Metric),
			// A dial-up (PPPoE) connection is the user's own internet too, not another VPN's tunnel.
			hardware: row.InterfaceAndOperStatusFlags&hardwareIf != 0 || row.Type == ifTypePPP && row.TunnelType == 0,
			gateway:  sockaddrIP(&r.NextHop),
		})
	}
	return out
}

func sockaddrIP(sa *windows.RawSockaddrInet) netip.Addr {
	if sa.Family == windows.AF_INET {
		return netip.AddrFrom4((*windows.RawSockaddrInet4)(unsafe.Pointer(sa)).Addr)
	}
	if sa.Family == windows.AF_INET6 {
		return netip.AddrFrom16((*windows.RawSockaddrInet6)(unsafe.Pointer(sa)).Addr)
	}
	return netip.Addr{}
}

// network is what tells one internet connection from another.
type network struct {
	Adapter string `json:"adapter,omitempty"`
	Gateway string `json:"gateway,omitempty"`
	MAC     string `json:"mac,omitempty"`
}

var sendARP = windows.NewLazySystemDLL("iphlpapi.dll").NewProc("SendARP")

// currentNetwork: the adapter and the router. Two networks can use the same addresses, so the
// router's hardware address is what really tells them apart.
func currentNetwork() network {
	r, ok := pickRoute(defaultRoutes(false))
	if !ok {
		if r, ok = pickRoute(defaultRoutes(true)); !ok {
			return network{}
		}
	}
	n := network{Adapter: r.name}
	if r.gateway.IsValid() && !r.gateway.IsUnspecified() {
		n.Gateway = r.gateway.WithZone("").String()
	}
	if r.gateway.Is4() && !r.gateway.IsUnspecified() {
		ip := r.gateway.As4()
		mac := make([]byte, 8)
		size := uint32(len(mac))
		ret, _, _ := sendARP.Call(uintptr(*(*uint32)(unsafe.Pointer(&ip))), 0, uintptr(unsafe.Pointer(&mac[0])), uintptr(unsafe.Pointer(&size)))
		if ret == 0 && size == 6 {
			n.MAC = net.HardwareAddr(mac[:6]).String()
		}
	}
	return n
}
