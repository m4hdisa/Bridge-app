# bridge-lantern

Lantern's own client core, [radiance](https://github.com/getlantern/radiance) (GPL-3.0), run as a
local SOCKS/HTTP proxy for Bridge's Lantern way. `main.go` is the only code of Bridge's here: it
starts radiance's `LocalBackend`, connects on Lantern's automatic server choice and prints
`BRIDGE-LANTERN READY <port>`.

`scripts/fetch-core.mjs` (FETCH_ONLY=lantern) clones radiance at the pinned commit, puts `main.go`
in `cmd/bridge-lantern` and builds it with the `novpn` tag, so radiance opens no TUN device and its
only entry point is the local proxy. Telemetry stays off.

Radiance gets one addition, `radiance/` here: `bridge_upstream.go` is copied into its `vpn` package and
`apply.mjs` adds three calls to it (end of `buildOptions`, start of the tunnel's two server-loading
functions). With `--through host:port` (which sets `BRIDGE_UPSTREAM_SOCKS`), every Lantern server that
dials directly gets the detour `bridge-upstream`, a SOCKS5 outbound to one of Bridge's relays; without it
nothing changes. The detour is only ever set on copies, never on the servers radiance saves, and a relayed
run keeps its files in `<data>-relay`, copied from `<data>` at each start and never copied back (test
0.9.13 once saved its relay into `servers.json`, after which Lantern didn't connect even without a relay).
