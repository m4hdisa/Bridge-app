package main

import (
	"encoding/binary"
	"net/netip"
	"testing"
)

// table builds a connection table like Windows', with rows written by fill.
func table(l rowLayout, n int, fill func(i int, row []byte)) []byte {
	b := make([]byte, 4+n*l.size)
	binary.LittleEndian.PutUint32(b, uint32(n))
	for i := 0; i < n; i++ {
		fill(i, b[4+i*l.size:4+(i+1)*l.size])
	}
	return b
}

func putAddr(l rowLayout, row []byte, at int, a netip.Addr) {
	if l.v6 {
		s := a.As16()
		copy(row[at:], s[:])
		return
	}
	s := a.As4()
	copy(row[at:], s[:])
}

type tcpRow struct {
	state, pid uint32
	src, dst   netip.AddrPort
}

func tcpTable(l rowLayout, rs ...tcpRow) []byte {
	return table(l, len(rs), func(i int, row []byte) {
		r := rs[i]
		binary.LittleEndian.PutUint32(row[l.state:], r.state)
		binary.LittleEndian.PutUint32(row[l.pid:], r.pid)
		putAddr(l, row, l.localAddr, r.src.Addr())
		binary.BigEndian.PutUint16(row[l.localPort:], r.src.Port())
		putAddr(l, row, l.remoteAddr, r.dst.Addr())
		binary.BigEndian.PutUint16(row[l.remotePort:], r.dst.Port())
	})
}

// The table lists connections by local address and port, so a closed connection that used the
// same port comes first. It must not be taken for the new one.
func TestTCPOwnerSkipsClosedConnectionsOnTheSamePort(t *testing.T) {
	src := netip.MustParseAddrPort("192.168.1.20:51000")
	voice := netip.MustParseAddrPort("162.159.138.234:443")
	tb := tcpTable(tcp4Rows,
		tcpRow{state: tcpTimeWait, pid: 0, src: src, dst: netip.MustParseAddrPort("57.144.248.34:443")},
		tcpRow{state: 5, pid: 777, src: src, dst: netip.MustParseAddrPort("35.186.224.39:443")},
		tcpRow{state: 2, pid: 4242, src: src, dst: voice}, // SYN_SENT: Discord's new connection
	)
	if pid, ok := tcpOwner(tcp4Rows, tb, src, voice); !ok || pid != 4242 {
		t.Fatalf("got pid %d (%v), want Discord's 4242", pid, ok)
	}
	if _, ok := tcpOwner(tcp4Rows, tb, src, netip.MustParseAddrPort("57.144.248.34:443")); ok {
		t.Fatal("a closed connection has no owner")
	}
}

func TestTCPOwnerIPv6(t *testing.T) {
	src := netip.MustParseAddrPort("[2a01:5ec0::10]:52000")
	dst := netip.MustParseAddrPort("[2606:4700::6810:1]:443")
	tb := tcpTable(tcp6Rows,
		tcpRow{state: tcpTimeWait, src: src, dst: netip.MustParseAddrPort("[2606:4700::1]:443")},
		tcpRow{state: 2, pid: 99, src: src, dst: dst},
	)
	if pid, ok := tcpOwner(tcp6Rows, tb, src, dst); !ok || pid != 99 {
		t.Fatalf("got %d %v", pid, ok)
	}
}

func TestUDPOwner(t *testing.T) {
	src := netip.MustParseAddrPort("192.168.1.20:60000")
	type udpRow struct {
		addr netip.Addr
		port uint16
		pid  uint32
	}
	build := func(rs ...udpRow) []byte {
		return table(udp4Rows, len(rs), func(i int, row []byte) {
			putAddr(udp4Rows, row, udp4Rows.localAddr, rs[i].addr)
			binary.BigEndian.PutUint16(row[udp4Rows.localPort:], rs[i].port)
			binary.LittleEndian.PutUint32(row[udp4Rows.pid:], rs[i].pid)
		})
	}
	any4 := netip.IPv4Unspecified()
	tb := build(udpRow{any4, 60000, 11}, udpRow{src.Addr(), 60000, 22}, udpRow{any4, 60001, 33})
	if pid, _ := udpOwner(udp4Rows, tb, src); pid != 22 {
		t.Errorf("a socket bound to the address wins: got %d", pid)
	}
	tb = build(udpRow{netip.MustParseAddr("10.0.0.5"), 60000, 44}, udpRow{any4, 60000, 11})
	if pid, _ := udpOwner(udp4Rows, tb, src); pid != 11 {
		t.Errorf("else the one on all addresses: got %d", pid)
	}
	if _, ok := udpOwner(udp4Rows, build(udpRow{any4, 60001, 33}), src); ok {
		t.Error("nobody has that port")
	}
}

func TestShortTable(t *testing.T) {
	// A count larger than the rows present (or no table at all) must not read past the end.
	b := make([]byte, 4+tcp4Rows.size)
	binary.LittleEndian.PutUint32(b, 1000)
	if n := len(tcp4Rows.rows(b)); n != 1 {
		t.Errorf("got %d rows", n)
	}
	if tcp4Rows.rows(nil) != nil {
		t.Error("no table, no rows")
	}
}

func TestDescribe(t *testing.T) {
	src := netip.MustParseAddrPort("192.168.1.20:51000")
	tb := tcpTable(tcp4Rows, tcpRow{state: tcpTimeWait, src: src, dst: netip.MustParseAddrPort("57.144.248.34:443")})
	want := "192.168.1.20 -> 57.144.248.34:443, state 11, pid 0"
	if got := describe(tcp4Rows, tb, false, src); got != want {
		t.Errorf("got %q, want %q", got, want)
	}
	if got := describe(tcp4Rows, tb, false, netip.MustParseAddrPort("192.168.1.20:1")); got != "nothing on that port" {
		t.Errorf("got %q", got)
	}
}
