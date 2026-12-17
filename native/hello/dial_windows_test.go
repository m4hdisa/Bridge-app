package main

import (
	"net"
	"syscall"
	"testing"
	"time"
)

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
