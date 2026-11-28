package main

import (
	"context"
	"net"
	"net/netip"
	"sync/atomic"
	"testing"
	"time"

	"github.com/wzshiming/socks5"
)

// countingListener counts the SOCKS connections the server still has open.
type countingListener struct {
	net.Listener
	open atomic.Int32
}

type countedConn struct {
	net.Conn
	l    *countingListener
	once atomic.Bool
}

func (c *countedConn) Close() error {
	if c.once.CompareAndSwap(false, true) {
		c.l.open.Add(-1)
	}
	return c.Conn.Close()
}

func (l *countingListener) Accept() (net.Conn, error) {
	c, err := l.Listener.Accept()
	if err != nil {
		return nil, err
	}
	l.open.Add(1)
	return &countedConn{Conn: c, l: l}, nil
}

// A dropped UDP session must close the TCP connection that holds its SOCKS association, or
// every finished UDP flow leaves one open in sing-box (Discord Live stopped after ~40 minutes).
func TestDroppedUDPSessionClosesAssociation(t *testing.T) {
	raw, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	l := &countingListener{Listener: raw}
	defer l.Close()
	go socks5.NewServer().Serve(l)

	nat := NewNAT()
	p, err := NewProxy(uint16(raw.Addr().(*net.TCPAddr).Port), "", "", nat)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go p.Serve(ctx)

	const sessions = 5
	for i := 0; i < sessions; i++ {
		key := FlowKey{netip.MustParseAddr("104.29.142.114"), uint16(40000 + i)}
		flow := &Flow{Dst: netip.MustParseAddrPort("104.29.142.114:19306")}
		s, err := p.session(ctx, key, flow)
		if err != nil {
			t.Fatal(err)
		}
		p.drop(key, s)
	}

	deadline := time.Now().Add(3 * time.Second)
	for l.open.Load() != 0 && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if n := l.open.Load(); n != 0 {
		t.Fatalf("%d of %d SOCKS associations still open after their sessions were dropped", n, sessions)
	}
}
