# bridge-lantern

Lantern's own client core, [radiance](https://github.com/getlantern/radiance) (GPL-3.0), run as a
local SOCKS/HTTP proxy for Bridge's Lantern way. `main.go` is the only code of Bridge's here: it
starts radiance's `LocalBackend`, connects on Lantern's automatic server choice and prints
`BRIDGE-LANTERN READY <port>`.

`scripts/fetch-core.mjs` (FETCH_ONLY=lantern) clones radiance at the pinned commit, puts `main.go`
in `cmd/bridge-lantern` and builds it with the `novpn` tag, so radiance opens no TUN device and its
only entry point is the local proxy. Radiance is unmodified. Telemetry stays off.
