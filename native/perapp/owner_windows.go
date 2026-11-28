//go:build windows

package main

import (
	"fmt"
	"net/netip"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	iphlpapi                = windows.NewLazySystemDLL("iphlpapi.dll")
	procGetExtendedTcpTable = iphlpapi.NewProc("GetExtendedTcpTable")
	procGetExtendedUdpTable = iphlpapi.NewProc("GetExtendedUdpTable")
)

const (
	tcpTableOwnerPidConnections = 4 // TCP_TABLE_OWNER_PID_CONNECTIONS
	udpTableOwnerPid            = 1 // UDP_TABLE_OWNER_PID
)

// connectionTable reads one of Windows' connection tables.
func connectionTable(udp, v6 bool) ([]byte, error) {
	proc, class := procGetExtendedTcpTable, uintptr(tcpTableOwnerPidConnections)
	if udp {
		proc, class = procGetExtendedUdpTable, udpTableOwnerPid
	}
	family := uintptr(windows.AF_INET)
	if v6 {
		family = windows.AF_INET6
	}
	size := uint32(32 << 10)
	for range 5 {
		buf := make([]byte, size)
		r, _, _ := proc.Call(uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&size)), 0, family, class, 0)
		switch windows.Errno(r) {
		case 0:
			return buf, nil
		case windows.ERROR_INSUFFICIENT_BUFFER:
			// It grew in the meantime; ask again with room to spare.
			size += size / 4
		default:
			return nil, windows.Errno(r)
		}
	}
	return nil, fmt.Errorf("the connection table keeps growing")
}

// connectionOwner is the PID of the program that opened a connection.
func connectionOwner(udp bool, src, dst netip.AddrPort) (uint32, error) {
	v6 := src.Addr().Is6() && !src.Addr().Is4In6()
	table, err := connectionTable(udp, v6)
	if err != nil {
		return 0, err
	}
	var pid uint32
	var ok bool
	switch {
	case udp && v6:
		pid, ok = udpOwner(udp6Rows, table, src)
	case udp:
		pid, ok = udpOwner(udp4Rows, table, src)
	case v6:
		pid, ok = tcpOwner(tcp6Rows, table, src, dst)
	default:
		pid, ok = tcpOwner(tcp4Rows, table, src, dst)
	}
	if !ok {
		return 0, fmt.Errorf("no program owns %s -> %s", src, dst)
	}
	return pid, nil
}

// programPath is the full path of a process's exe.
func programPath(pid uint32) (string, error) {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return "", err
	}
	defer windows.CloseHandle(h)
	buf := make([]uint16, windows.MAX_LONG_PATH)
	size := uint32(len(buf))
	if err := windows.QueryFullProcessImageName(h, 0, &buf[0], &size); err != nil {
		return "", err
	}
	return windows.UTF16ToString(buf[:size]), nil
}
