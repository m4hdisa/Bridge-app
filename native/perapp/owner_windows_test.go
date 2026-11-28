//go:build windows

package main

import (
	"net"
	"net/netip"
	"os"
	"strings"
	"testing"
)

// Reads this computer's real tables: a connection and a UDP socket this test opens must come out
// as this program's.
func TestConnectionOwnerOnThisComputer(t *testing.T) {
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	c, err := net.Dial("tcp4", l.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	src := c.LocalAddr().(*net.TCPAddr).AddrPort()
	dst := c.RemoteAddr().(*net.TCPAddr).AddrPort()
	pid, err := connectionOwner(false, src, dst)
	if err != nil || pid != uint32(os.Getpid()) {
		t.Fatalf("TCP %s -> %s: got pid %d (%v), want %d", src, dst, pid, err, os.Getpid())
	}
	path, err := programPath(pid)
	if err != nil || !strings.HasSuffix(strings.ToLower(path), ".exe") {
		t.Fatalf("program path: %q %v", path, err)
	}

	u, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer u.Close()
	usrc := u.LocalAddr().(*net.UDPAddr).AddrPort()
	if pid, err := connectionOwner(true, usrc, netip.MustParseAddrPort("1.1.1.1:53")); err != nil || pid != uint32(os.Getpid()) {
		t.Fatalf("UDP %s: got pid %d (%v)", usrc, pid, err)
	}
}
