// bridge-lantern runs Lantern's own client core (github.com/getlantern/radiance, GPL-3.0) as a
// local SOCKS/HTTP proxy for Bridge. It is built inside a radiance checkout with the novpn tag
// (see scripts/fetch-core.mjs), so radiance opens no TUN device and changes nothing on the
// computer: its only entry point is the local proxy.
//
// Usage:
//
//	bridge-lantern --port 18090 --data <dir> [--country DE] [--through 127.0.0.1:1080]
//	bridge-lantern --list --data <dir>
//
// Prints "BRIDGE-LANTERN PLACES <json>" once Lantern's servers are known (the countries on offer),
// then "BRIDGE-LANTERN READY <port>" once a request has really passed through the tunnel. Each
// server is tried in turn: one that passes nothing within a few seconds (some are blocked on some
// networks) gives "BRIDGE-LANTERN SKIP <country>" and the next is tried; with none left,
// "BRIDGE-LANTERN DEAD <countries>" and exit 1. With --country only that country's servers are
// tried; without it, the one that worked last time first, then the rest. --through dials Lantern's
// servers through that SOCKS5 proxy (another of Bridge's tunnels). --list stops after the places.
// Stops when stdin closes (Bridge quitting) or on Ctrl+C.
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/getlantern/radiance/backend"
	"github.com/getlantern/radiance/common/env"
	"github.com/getlantern/radiance/servers"
)

type place struct {
	Code    string `json:"code"`
	Country string `json:"country,omitempty"`
	Name    string `json:"name"`
}

// candidates are the servers to try, in order: with a country, only that country's; without one,
// the server that worked last time first, then the rest as Lantern lists them.
func candidates(own []*servers.Server, country, last string) []*servers.Server {
	var out []*servers.Server
	for _, s := range own {
		if country == "" || strings.ToUpper(s.Location.CountryCode) == country {
			out = append(out, s)
		}
	}
	if country == "" && last != "" {
		sort.SliceStable(out, func(i, j int) bool { return out[i].Tag == last && out[j].Tag != last })
	}
	return out
}

func lastGood(data string) string {
	b, _ := os.ReadFile(filepath.Join(data, "bridge-last-server.txt"))
	return strings.TrimSpace(string(b))
}

// passes reports whether a request gets through the local proxy within the time given.
func passes(ctx context.Context, port int, within time.Duration) bool {
	proxy, _ := url.Parse(fmt.Sprintf("http://127.0.0.1:%d", port))
	deadline := time.Now().Add(within)
	for time.Now().Before(deadline) && ctx.Err() == nil {
		client := &http.Client{
			Timeout:   time.Until(deadline),
			Transport: &http.Transport{Proxy: http.ProxyURL(proxy), DisableKeepAlives: true},
		}
		if resp, err := client.Get("http://cp.cloudflare.com/generate_204"); err == nil {
			resp.Body.Close()
			if resp.StatusCode == http.StatusNoContent || resp.StatusCode == http.StatusOK {
				return true
			}
		}
		select {
		case <-ctx.Done():
		case <-time.After(700 * time.Millisecond):
		}
	}
	return false
}

// lanternServers waits for Lantern's own servers, from its last saved list or a fresh one.
func lanternServers(ctx context.Context, be *backend.LocalBackend) []*servers.Server {
	for {
		var own []*servers.Server
		for _, s := range be.AllServers() {
			if s.IsLantern && s.Location.CountryCode != "" {
				own = append(own, s)
			}
		}
		if len(own) > 0 {
			return own
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(500 * time.Millisecond):
		}
	}
}

func places(list []*servers.Server) []place {
	seen := map[string]bool{}
	var out []place
	for _, s := range list {
		code := strings.ToUpper(s.Location.CountryCode)
		if seen[code] {
			continue
		}
		seen[code] = true
		name := s.Location.Country
		if s.Location.City != "" {
			name = s.Location.City
		}
		out = append(out, place{Code: code, Country: code, Name: name})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Code < out[j].Code })
	return out
}

func main() {
	port := flag.Int("port", 18090, "local SOCKS/HTTP port")
	data := flag.String("data", "", "data folder (Lantern's settings and its device id)")
	country := flag.String("country", "", "two-letter country to leave from; empty tries every server")
	list := flag.Bool("list", false, "print the countries on offer and stop")
	connectFor := flag.Duration("timeout", 3*time.Minute, "how long to wait for Lantern's server list")
	through := flag.String("through", "", "host:port of a SOCKS5 proxy to reach Lantern's servers through")
	flag.Parse()
	if *data == "" {
		fmt.Fprintln(os.Stderr, "--data is required")
		os.Exit(2)
	}
	if *through != "" {
		// Read by bridgeUpstream (bridge_upstream.go) whenever radiance builds its tunnel.
		_ = os.Setenv("BRIDGE_UPSTREAM_SOCKS", *through)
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
	defer cancel()
	own := lanternServers(cctx, be)
	if found, err := json.Marshal(places(own)); err == nil && len(own) > 0 {
		fmt.Printf("BRIDGE-LANTERN PLACES %s\n", found)
	}
	if *list {
		if len(own) == 0 {
			fmt.Fprintln(os.Stderr, "lantern could not get its servers")
			os.Exit(1)
		}
		return
	}

	want := strings.ToUpper(*country)
	tags := candidates(own, want, lastGood(*data))
	if len(tags) == 0 {
		fmt.Printf("BRIDGE-LANTERN DEAD %s\n", want)
		if len(own) == 0 {
			fmt.Fprintln(os.Stderr, "lantern could not get its servers")
		} else {
			fmt.Fprintf(os.Stderr, "lantern has no server in %s now\n", want)
		}
		os.Exit(1)
	}
	var won *servers.Server
	var skipped []string
	for i, s := range tags {
		// The first also waits for the tunnel itself to come up.
		wait := 12 * time.Second
		if i == 0 {
			wait = 20 * time.Second
			err = be.ConnectVPN(cctx, s.Tag)
		} else {
			err = be.SelectServer(s.Tag)
		}
		if err != nil {
			slog.Error("connect failed", "tag", s.Tag, "error", err)
			if i == 0 {
				fmt.Fprintln(os.Stderr, "lantern could not connect:", err)
				os.Exit(1)
			}
		} else if passes(ctx, *port, wait) {
			won = s
			break
		}
		if ctx.Err() != nil {
			return
		}
		code := strings.ToUpper(s.Location.CountryCode)
		skipped = append(skipped, code)
		fmt.Printf("BRIDGE-LANTERN SKIP %s\n", code)
	}
	cancel()
	if won == nil {
		fmt.Printf("BRIDGE-LANTERN DEAD %s\n", strings.Join(skipped, ","))
		fmt.Fprintln(os.Stderr, "lantern could not pass anything through its servers from this network")
		_ = be.DisconnectVPN()
		os.Exit(1)
	}
	_ = os.WriteFile(filepath.Join(*data, "bridge-last-server.txt"), []byte(won.Tag), 0o644)
	fmt.Printf("BRIDGE-LANTERN SERVER %s\n", strings.ToUpper(won.Location.CountryCode))
	fmt.Printf("BRIDGE-LANTERN READY %d\n", *port)
	// Lantern may give a free device a monthly allowance; Bridge shows it when there is one.
	go func() {
		qctx, done := context.WithTimeout(ctx, 30*time.Second)
		defer done()
		if info, err := be.DataCapInfo(qctx); err == nil {
			if b, err := json.Marshal(info); err == nil {
				fmt.Printf("BRIDGE-LANTERN CAP %s\n", b)
			}
		} else {
			slog.Warn("data cap unknown", "error", err)
		}
	}()
	<-ctx.Done()
	_ = be.DisconnectVPN()
}
