package main

import (
	"io"
	"net"
	"syscall"
	"testing"
	"time"
)

// Urgent bytes are taken out by the receiving side's TCP, which is what hides nothing from Cloudflare.
func TestUrgentByteIsLeftOut(t *testing.T) {
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	got := make(chan string, 1)
	go func() {
		c, _ := l.Accept()
		b, _ := io.ReadAll(c)
		got <- string(b)
	}()
	c, err := net.Dial("tcp4", l.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	if err := sendUrgent(c.(*net.TCPConn), []byte("hX")); err != nil {
		t.Fatal(err)
	}
	time.Sleep(pause)
	_, _ = c.Write([]byte("ello"))
	c.Close()
	if s := <-got; s != "hello" {
		t.Errorf("the other side read %q", s)
	}
}

// Needs the internet: a connection tied to the real adapter, the way it is made while the VPN is on.
func TestDialTiedToAnAdapter(t *testing.T) {
	r, ok := pickRoute(defaultRoutes(false))
	if !ok {
		t.Skip("no internet")
	}
	t.Logf("route %+v, network %+v", r, currentNetwork())
	d := net.Dialer{Timeout: 5 * time.Second, Control: bindTo(r.index, false)}
	c, err := d.Dial("tcp4", "162.159.198.2:443")
	if err != nil {
		t.Fatal(err)
	}
	c.Close()
	// An adapter that doesn't exist must fail, or the option does nothing.
	d.Control = func(n, a string, raw syscall.RawConn) error { return bindTo(9999, false)(n, a, raw) }
	if c, err := d.Dial("tcp4", "162.159.198.2:443"); err == nil {
		c.Close()
		t.Error("connected through an adapter that doesn't exist")
	}
}
