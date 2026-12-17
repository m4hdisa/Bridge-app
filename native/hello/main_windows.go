package main

import (
	"fmt"
	"net"
	"net/netip"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	msgOOB          = 1  // MSG_OOB
	ipUnicastIf     = 31 // IP_UNICAST_IF, IPV6_UNICAST_IF
	hardwareIf      = 1 // InterfaceAndOperStatusFlags.HardwareInterface
	operUp          = 1 // IfOperStatusUp
	ifTypePPP       = 23
	metricIfUnknown = 1 << 20
)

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
