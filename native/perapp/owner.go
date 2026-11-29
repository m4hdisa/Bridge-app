package main

import (
	"encoding/binary"
	"fmt"
	"net/netip"
	"strings"
)

// The layout of the rows in Windows' connection tables with owning PIDs (GetExtendedTcpTable /
// GetExtendedUdpTable): a row count, then fixed-size rows. Addresses and ports are in network
// order, the rest in the machine's (little-endian).
type rowLayout struct {
	size                   int
	localAddr, localPort   int
	remoteAddr, remotePort int // TCP only
	state, pid             int // state is TCP only
	v6                     bool
}

var (
	// MIB_TCPROW_OWNER_PID, MIB_UDPROW_OWNER_PID
	tcp4Rows = rowLayout{size: 24, state: 0, localAddr: 4, localPort: 8, remoteAddr: 12, remotePort: 16, pid: 20}
	udp4Rows = rowLayout{size: 12, localAddr: 0, localPort: 4, pid: 8}
	// MIB_TCP6ROW_OWNER_PID, MIB_UDP6ROW_OWNER_PID (each address is followed by its scope id)
	tcp6Rows = rowLayout{size: 56, localAddr: 0, localPort: 20, remoteAddr: 24, remotePort: 44, state: 48, pid: 52, v6: true}
	udp6Rows = rowLayout{size: 28, localAddr: 0, localPort: 20, pid: 24, v6: true}
)

// MIB_TCP_STATE_TIME_WAIT: a connection that has already closed, owned by no process.
const tcpTimeWait = 11

func (l rowLayout) addr(row []byte, at int) netip.Addr {
	if l.v6 {
		return netip.AddrFrom16([16]byte(row[at : at+16])).Unmap()
	}
	return netip.AddrFrom4([4]byte(row[at : at+4]))
}

func (l rowLayout) port(row []byte, at int) uint16 { return binary.BigEndian.Uint16(row[at : at+2]) }

func (l rowLayout) rows(table []byte) [][]byte {
	if len(table) < 4 {
		return nil
	}
	n := int(binary.LittleEndian.Uint32(table))
	if max := (len(table) - 4) / l.size; n > max {
		n = max
	}
	out := make([][]byte, n)
	for i := range out {
		out[i] = table[4+i*l.size : 4+(i+1)*l.size]
	}
	return out
}

// tcpOwner is the PID of the program behind the TCP connection src -> dst. The whole connection
// must match: matching the local port alone (what the driver library did) also finds connections
// that closed on the same port earlier, whose PID is 0, so after half an hour or so of use a new
// connection of an app on the VPN (Discord's Live) was taken for nobody's and went out directly.
func tcpOwner(l rowLayout, table []byte, src, dst netip.AddrPort) (uint32, bool) {
	for _, row := range l.rows(table) {
		pid := binary.LittleEndian.Uint32(row[l.pid:])
		if pid == 0 || binary.LittleEndian.Uint32(row[l.state:]) == tcpTimeWait {
			continue
		}
		if l.port(row, l.localPort) == src.Port() && l.port(row, l.remotePort) == dst.Port() &&
			l.addr(row, l.localAddr) == src.Addr().Unmap() && l.addr(row, l.remoteAddr) == dst.Addr().Unmap() {
			return pid, true
		}
	}
	return 0, false
}

// udpOwner is the PID of the program with a UDP socket on src: bound to that address, or else to
// all addresses.
func udpOwner(l rowLayout, table []byte, src netip.AddrPort) (uint32, bool) {
	var any uint32
	for _, row := range l.rows(table) {
		pid := binary.LittleEndian.Uint32(row[l.pid:])
		if pid == 0 || l.port(row, l.localPort) != src.Port() {
			continue
		}
		switch a := l.addr(row, l.localAddr); {
		case a == src.Addr().Unmap():
			return pid, true
		case a.IsUnspecified() && any == 0:
			any = pid
		}
	}
	return any, any != 0
}

// describe says what a table has on src's port, for the log when no row matched.
func describe(l rowLayout, table []byte, udp bool, src netip.AddrPort) string {
	var seen []string
	for _, row := range l.rows(table) {
		if l.port(row, l.localPort) != src.Port() {
			continue
		}
		pid := binary.LittleEndian.Uint32(row[l.pid:])
		if udp {
			seen = append(seen, fmt.Sprintf("socket on %s, pid %d", l.addr(row, l.localAddr), pid))
		} else {
			seen = append(seen, fmt.Sprintf("%s -> %s:%d, state %d, pid %d", l.addr(row, l.localAddr), l.addr(row, l.remoteAddr),
				l.port(row, l.remotePort), binary.LittleEndian.Uint32(row[l.state:]), pid))
		}
		if len(seen) == 3 {
			break
		}
	}
	if len(seen) == 0 {
		return "nothing on that port"
	}
	return strings.Join(seen, "; ")
}
