// Bridge's one addition inside radiance (copied into radiance's vpn package by
// scripts/fetch-core.mjs, which also adds the one call to it at the end of
// buildOptions). With BRIDGE_UPSTREAM_SOCKS set to host:port, every Lantern server
// is dialled through that SOCKS5 proxy: another of Bridge's tunnels, such as WARP.
// Without it, nothing changes.

package vpn

import (
	"log/slog"
	"net"
	"os"
	"strconv"

	C "github.com/sagernet/sing-box/constant"
	O "github.com/sagernet/sing-box/option"
)

const bridgeUpstreamTag = "bridge-upstream"

func bridgeUpstream(opts *O.Options) {
	addr := os.Getenv("BRIDGE_UPSTREAM_SOCKS")
	if addr == "" {
		return
	}
	host, portText, err := net.SplitHostPort(addr)
	port, _ := strconv.Atoi(portText)
	if err != nil || port <= 0 || port > 65535 {
		slog.Error("bridge: bad BRIDGE_UPSTREAM_SOCKS, Lantern dials directly", "value", addr)
		return
	}
	through := func(o any) bool {
		w, ok := o.(O.DialerOptionsWrapper)
		if !ok {
			return false
		}
		d := w.TakeDialerOptions()
		if d.Detour != "" {
			// Already dials through another outbound, which in turn comes here.
			return true
		}
		d.Detour = bridgeUpstreamTag
		w.ReplaceDialerOptions(d)
		return true
	}
	routed, left := 0, 0
	for i := range opts.Outbounds {
		switch opts.Outbounds[i].Type {
		case C.TypeDirect, C.TypeBlock, C.TypeDNS, C.TypeSelector, C.TypeURLTest:
			continue
		}
		if through(opts.Outbounds[i].Options) {
			routed++
		} else {
			left++
		}
	}
	for i := range opts.Endpoints {
		if through(opts.Endpoints[i].Options) {
			routed++
		} else {
			left++
		}
	}
	opts.Outbounds = append(opts.Outbounds, O.Outbound{
		Type: C.TypeSOCKS,
		Tag:  bridgeUpstreamTag,
		Options: &O.SOCKSOutboundOptions{
			ServerOptions: O.ServerOptions{Server: host, ServerPort: uint16(port)},
			Version:       "5",
		},
	})
	slog.Info("bridge: Lantern's servers dial through Bridge's tunnel", "upstream", addr, "servers", routed, "left_direct", left)
}
