//go:build windows

package main

import (
	"fmt"
	"net/netip"
	"strings"
	"sync"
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
	// (A socket that speaks both IPv6 and IPv4 is listed in the IPv4 table too.)
	pid, seen, err := ownerIn(udp, src.Addr().Is6() && !src.Addr().Is4In6(), src, dst)
	if err != nil || pid != 0 {
		return pid, err
	}
	return 0, fmt.Errorf("no program owns it (%s)", seen)
}

// ownerIn looks in one table. Without a match, it says what the table has on that port.
func ownerIn(udp, v6 bool, src, dst netip.AddrPort) (uint32, string, error) {
	table, err := connectionTable(udp, v6)
	if err != nil {
		return 0, "", err
	}
	l := tcp4Rows
	switch {
	case udp && v6:
		l = udp6Rows
	case udp:
		l = udp4Rows
	case v6:
		l = tcp6Rows
	}
	var pid uint32
	var ok bool
	if udp {
		pid, ok = udpOwner(l, table, src)
	} else {
		pid, ok = tcpOwner(l, table, src, dst)
	}
	if ok {
		return pid, "", nil
	}
	return 0, describe(l, table, udp, src), nil
}

// programPath is the full path of a process's exe.
func programPath(pid uint32) (string, error) {
	path, err := openedPath(pid)
	if err == nil {
		return path, nil
	}
	// Bridge usually runs without administrator rights, and then can't open programs that run as
	// administrator or as a Windows service. Windows names any program without opening it, too.
	if path, err2 := imagePath(pid); err2 == nil {
		return path, nil
	}
	return "", err
}

// SYSTEM_PROCESS_ID_INFORMATION
type processIDInformation struct {
	pid  uintptr
	name windows.NTUnicodeString
}

const systemProcessIDInformation = 88

// imagePath asks Windows for a program's path by PID, which needs no rights. Windows gives it as
// a device path (\Device\HarddiskVolume3\...), turned here into one with a drive letter.
func imagePath(pid uint32) (string, error) {
	buf := make([]uint16, 32767)
	info := processIDInformation{pid: uintptr(pid), name: windows.NTUnicodeString{MaximumLength: uint16(len(buf) * 2), Buffer: &buf[0]}}
	if err := windows.NtQuerySystemInformation(systemProcessIDInformation, unsafe.Pointer(&info), uint32(unsafe.Sizeof(info)), nil); err != nil {
		return "", fmt.Errorf("pid %d: %w", pid, err)
	}
	return dosPath(windows.UTF16ToString(buf[:info.name.Length/2]))
}

var (
	drivesMu sync.Mutex
	drives   map[string]string // device (lower case) -> "C:"
)

func dosPath(nt string) (string, error) {
	drivesMu.Lock()
	defer drivesMu.Unlock()
	lower := strings.ToLower(nt)
	for try := 0; try < 2; try++ {
		// Read the drives again once if none matches: one may have been added since.
		if drives == nil || try == 1 {
			drives = map[string]string{}
			for c := 'A'; c <= 'Z'; c++ {
				letter := string(c) + ":"
				name, _ := windows.UTF16PtrFromString(letter)
				target := make([]uint16, windows.MAX_PATH)
				if n, err := windows.QueryDosDevice(name, &target[0], uint32(len(target))); err == nil && n > 0 {
					drives[strings.ToLower(windows.UTF16ToString(target))] = letter
				}
			}
		}
		for device, letter := range drives {
			if strings.HasPrefix(lower, device+`\`) {
				return letter + nt[len(device):], nil
			}
		}
	}
	return "", fmt.Errorf("no drive for %s", nt)
}

func openedPath(pid uint32) (string, error) {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return "", fmt.Errorf("pid %d: %w", pid, err)
	}
	defer windows.CloseHandle(h)
	buf := make([]uint16, windows.MAX_LONG_PATH)
	size := uint32(len(buf))
	if err := windows.QueryFullProcessImageName(h, 0, &buf[0], &size); err != nil {
		return "", fmt.Errorf("pid %d: %w", pid, err)
	}
	return windows.UTF16ToString(buf[:size]), nil
}
