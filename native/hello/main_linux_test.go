package main

import (
	"strings"
	"testing"
)

func TestRouteLines(t *testing.T) {
	r, ok := parseRoute4(strings.Fields("wlp2s0\t00000000\t0101A8C0\t0003\t0\t0\t600\t00000000\t0\t0\t0"))
	if !ok || r.name != "wlp2s0" || r.metric != 600 || r.gateway.String() != "192.168.1.1" {
		t.Errorf("got %+v, %v", r, ok)
	}
	if _, ok := parseRoute4(strings.Fields("wlp2s0\t0001A8C0\t00000000\t0001\t0\t0\t600\t00FFFFFF\t0\t0\t0")); ok {
		t.Error("a local route was taken for a default one")
	}
	zero := strings.Repeat("0", 32)
	r, ok = parseRoute6([]string{zero, "00", zero, "00", "fe800000000000000000000000000001", "00000258", "1", "0", "00000003", "wlp2s0"})
	if !ok || r.metric != 600 || r.gateway.String() != "fe80::1" {
		t.Errorf("got %+v, %v", r, ok)
	}
}

func TestHardwareAddress(t *testing.T) {
	arp := "IP address       HW type     Flags       HW address            Mask     Device\n192.168.1.1      0x1         0x2         aa:bb:cc:dd:ee:ff     *        wlp2s0\n"
	if got := hardwareAddress(arp, "192.168.1.1", "wlp2s0"); got != "aa:bb:cc:dd:ee:ff" {
		t.Errorf("got %q", got)
	}
	if got := hardwareAddress(arp, "192.168.1.1", "eth0"); got != "" {
		t.Errorf("another adapter's router: %q", got)
	}
}
