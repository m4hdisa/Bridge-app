// bridge-lantern runs Lantern's own client core (github.com/getlantern/radiance, GPL-3.0) as a
// local SOCKS/HTTP proxy for Bridge. It is built inside a radiance checkout with the novpn tag
// (see build.sh), so radiance opens no TUN device and changes nothing on the computer: its only
// entry point is the local proxy. Lantern picks the server itself.
//
// Usage: bridge-lantern --port 18090 --data <dir>
// Prints "BRIDGE-LANTERN READY <port>" once the tunnel is up, and stops when stdin closes
// (Bridge quitting) or on Ctrl+C.
package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/signal"
	"path/filepath"
	"time"

	"github.com/getlantern/radiance/backend"
	"github.com/getlantern/radiance/common/env"
)

func main() {
	port := flag.Int("port", 18090, "local SOCKS/HTTP port")
	data := flag.String("data", "", "data folder (Lantern's settings and its device id)")
	connectFor := flag.Duration("timeout", 3*time.Minute, "how long to wait for a first connection")
	flag.Parse()
	if *data == "" {
		fmt.Fprintln(os.Stderr, "--data is required")
		os.Exit(2)
	}
	logs := filepath.Join(*data, "logs")
	_ = os.MkdirAll(logs, 0o755)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	// Bridge keeps stdin open; when Bridge goes, so does this.
	go func() {
		_, _ = io.Copy(io.Discard, os.Stdin)
		stop()
	}()

	be, err := backend.NewLocalBackend(ctx, backend.Options{
		DataDir:  *data,
		LogDir:   logs,
		LogLevel: "info",
		Locale:   "en-US",
		EnvOverrides: map[string]string{
			string(env.SocksAddress): fmt.Sprintf("127.0.0.1:%d", *port),
		},
	})
	if err != nil {
		fmt.Fprintln(os.Stderr, "lantern could not start:", err)
		os.Exit(1)
	}
	defer be.Close()
	be.Start()

	cctx, cancel := context.WithTimeout(ctx, *connectFor)
	err = be.ConnectVPN(cctx, "")
	cancel()
	if err != nil {
		slog.Error("connect failed", "error", err)
		fmt.Fprintln(os.Stderr, "lantern could not connect:", err)
		os.Exit(1)
	}
	fmt.Printf("BRIDGE-LANTERN READY %d\n", *port)
	<-ctx.Done()
	_ = be.DisconnectVPN()
}
