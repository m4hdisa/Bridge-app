//go:build windows

package main

import (
	"net"
	"net/netip"
	"os"
	"os/exec"
	"strconv"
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

// Sockets opened for "every address" in Go are IPv6 sockets that also speak IPv4, as in many
// programs: Windows lists them in the IPv4 table too, so their IPv4 connections are found.
func TestDualStackOnThisComputer(t *testing.T) {
	u, err := net.ListenUDP("udp", &net.UDPAddr{})
	if err != nil {
		t.Fatal(err)
	}
	defer u.Close()
	if u.LocalAddr().(*net.UDPAddr).IP.To4() != nil {
		t.Skip("this computer has no IPv6, so no dual-stack sockets")
	}
	src := netip.AddrPortFrom(netip.MustParseAddr("127.0.0.1"), uint16(u.LocalAddr().(*net.UDPAddr).Port))
	if pid, err := connectionOwner(true, src, netip.MustParseAddrPort("1.1.1.1:53")); err != nil || pid != uint32(os.Getpid()) {
		t.Fatalf("UDP %s: got pid %d (%v)", src, pid, err)
	}

	l, err := net.Listen("tcp", ":0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	c, err := net.Dial("tcp4", netip.AddrPortFrom(netip.MustParseAddr("127.0.0.1"), uint16(l.Addr().(*net.TCPAddr).Port)).String())
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	s, err := l.Accept()
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	// The accepted side is the dual-stack socket: look it up from its own end.
	from := s.LocalAddr().(*net.TCPAddr).AddrPort()
	to := s.RemoteAddr().(*net.TCPAddr).AddrPort()
	from, to = netip.AddrPortFrom(from.Addr().Unmap(), from.Port()), netip.AddrPortFrom(to.Addr().Unmap(), to.Port())
	if pid, err := connectionOwner(false, from, to); err != nil || pid != uint32(os.Getpid()) {
		t.Fatalf("TCP %s -> %s: got pid %d (%v)", from, to, pid, err)
	}
}

// Programs the helper can't open (here a protected one; for Bridge without administrator rights,
// any program run as administrator or as a service) are still named.
func TestProgramPathWithoutOpening(t *testing.T) {
	self, err := openedPath(uint32(os.Getpid()))
	if err != nil {
		t.Fatal(err)
	}
	if got, err := imagePath(uint32(os.Getpid())); err != nil || !strings.EqualFold(got, self) {
		t.Fatalf("got %q (%v), want %q", got, err, self)
	}
	out, err := exec.Command("tasklist", "/fi", "imagename eq csrss.exe", "/fo", "csv", "/nh").Output()
	if err != nil {
		t.Skip(err)
	}
	f := strings.Split(strings.SplitN(string(out), "\n", 2)[0], `","`)
	if len(f) < 2 {
		t.Skip("no csrss.exe listed")
	}
	pid, _ := strconv.Atoi(f[1])
	if _, err := openedPath(uint32(pid)); err == nil {
		t.Log("csrss.exe could be opened here")
	}
	if got, err := programPath(uint32(pid)); err != nil || !strings.EqualFold(got, os.Getenv("SystemRoot")+`\System32\csrss.exe`) {
		t.Fatalf("csrss.exe (pid %d): got %q (%v)", pid, got, err)
	}
}
