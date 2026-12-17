package main

import (
	"bufio"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"net"
	"net/netip"
	"os"
	"regexp"
	"strconv"
	"strings"
	"syscall"

	"golang.org/x/sys/unix"
)

// sendUrgent sends data with its last byte as TCP urgent data.
func sendUrgent(c *net.TCPConn, data []byte) error {
	raw, err := c.SyscallConn()
	if err != nil {
		return err
	}
	var sendErr error
	err = raw.Write(func(fd uintptr) bool {
		sendErr = unix.Send(int(fd), data, unix.MSG_OOB)
		return sendErr != unix.EAGAIN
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
	if throughVPN(to.Addr()) {
		r, ok := pickRoute(defaultRoutes(to.Addr().Is6()))
		if !ok {
			return nil, fmt.Errorf("no way to %s past the VPN", to)
		}
		d.Control = bindTo(r.name)
	}
	c, err := d.Dial("tcp", to.String())
	if err != nil {
		return nil, err
	}
	return c.(*net.TCPConn), nil
}

// bindTo ties a connection to an adapter, which any program may do since Linux 5.7.
func bindTo(adapter string) func(string, string, syscall.RawConn) error {
	return func(_, _ string, raw syscall.RawConn) error {
		var setErr error
		if err := raw.Control(func(fd uintptr) { setErr = unix.BindToDevice(int(fd), adapter) }); err != nil {
			return err
		}
		return setErr
	}
}

// throughVPN asks the system which address it would use for this one; nothing is sent.
func throughVPN(a netip.Addr) bool {
	c, err := net.Dial("udp", netip.AddrPortFrom(a, 443).String())
	if err != nil {
		return false
	}
	defer c.Close()
	local := c.LocalAddr().(*net.UDPAddr).IP
	own, err := net.InterfaceByName(vpnAdapter)
	if err != nil {
		return false
	}
	addrs, err := own.Addrs()
	if err != nil {
		return false
	}
	for _, x := range addrs {
		if n, ok := x.(*net.IPNet); ok && n.IP.Equal(local) {
			return true
		}
	}
	return false
}

// defaultRoutes lists the default routes of adapters that are up.
func defaultRoutes(v6 bool) []route {
	file, parse := "/proc/net/route", parseRoute4
	if v6 {
		file, parse = "/proc/net/ipv6_route", parseRoute6
	}
	f, err := os.Open(file)
	if err != nil {
		return nil
	}
	defer f.Close()
	var out []route
	for s := bufio.NewScanner(f); s.Scan(); {
		r, ok := parse(strings.Fields(s.Text()))
		if !ok {
			continue
		}
		i, err := net.InterfaceByName(r.name)
		if err != nil || i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 {
			continue
		}
		r.index = uint32(i.Index)
		r.hardware = isHardware(r.name)
		out = append(out, r)
	}
	return out
}

// A dial-up connection (PPPoE, a SIM modem) is the user's own internet too, not another VPN's tunnel.
var dialUp = regexp.MustCompile(`^(ppp|wwan)\d`)

func isHardware(adapter string) bool {
	_, err := os.Stat("/sys/class/net/" + adapter + "/device")
	return err == nil || dialUp.MatchString(adapter)
}

// parseRoute4 reads a line of /proc/net/route: adapter, destination, gateway, flags, two counters, metric, mask.
func parseRoute4(f []string) (route, bool) {
	if len(f) < 8 || f[1] != "00000000" || f[7] != "00000000" {
		return route{}, false
	}
	gateway, err := strconv.ParseUint(f[2], 16, 32)
	if err != nil {
		return route{}, false
	}
	metric, _ := strconv.ParseUint(f[6], 10, 64)
	var ip [4]byte
	binary.LittleEndian.PutUint32(ip[:], uint32(gateway))
	return route{name: f[0], metric: metric, gateway: netip.AddrFrom4(ip)}, true
}

// parseRoute6 reads a line of /proc/net/ipv6_route: destination, its length, source, its length, gateway, metric, two counters, flags, adapter.
func parseRoute6(f []string) (route, bool) {
	if len(f) < 10 || f[1] != "00" || strings.Trim(f[0], "0") != "" {
		return route{}, false
	}
	b, err := hex.DecodeString(f[4])
	if err != nil || len(b) != 16 {
		return route{}, false
	}
	metric, _ := strconv.ParseUint(f[5], 16, 64)
	return route{name: f[9], metric: metric, gateway: netip.AddrFrom16([16]byte(b))}, true
}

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
		n.Gateway = r.gateway.String()
		arp, _ := os.ReadFile("/proc/net/arp")
		n.MAC = hardwareAddress(string(arp), n.Gateway, r.name)
	}
	return n
}

// hardwareAddress finds an address in /proc/net/arp. The router is nearly always there: every packet goes through it.
func hardwareAddress(arp, ip, adapter string) string {
	for line := range strings.Lines(arp) {
		f := strings.Fields(line)
		if len(f) >= 6 && f[0] == ip && f[5] == adapter && f[3] != "00:00:00:00:00:00" {
			return f[3]
		}
	}
	return ""
}
