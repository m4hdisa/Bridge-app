package main

import (
	"encoding/json"
	"fmt"
	"net/netip"
	"os"
	"strings"
)

// Config is what Bridge writes before starting this program (see src/main/perapp.ts).
type Config struct {
	// The SOCKS user and password of Bridge's inbounds.
	User     string `json:"user"`
	Password string `json:"password"`
	// In order; the first that names a program wins. Bridge puts Block first.
	Proxies []ProxyRule `json:"proxies"`
	// Bridge's own programs, never redirected whatever the rules say.
	Exclude []string `json:"exclude"`
	// Sites on the VPN, from every program: Bridge's DNS answers their names with addresses from
	// this range (sing-box's fake IPs), and connections to them go to this inbound, which knows
	// the name behind each address.
	Sites *SitesRule `json:"sites,omitempty"`
	// The VPN carries TCP only (Opera, VeePN, Tor), so QUIC is refused at once. "quic off" and
	// "quic on" on stdin change it later, when Bridge switches servers.
	NoQuic bool `json:"noQuic,omitempty"`
}

type SitesRule struct {
	Range string `json:"range"`
	Port  uint16 `json:"port"`
}

// ProxyRule hands the programs it names to one of Bridge's SOCKS inbounds on 127.0.0.1.
type ProxyRule struct {
	// A name matches anywhere in the program's full path, ignoring case: a path, a folder
	// (so a rule outlives an app updating itself into a new versioned folder) or an exe name.
	Apps []string `json:"apps"`
	Port uint16   `json:"port"`
}

func LoadConfig(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var c Config
	if err := json.Unmarshal(data, &c); err != nil {
		return nil, fmt.Errorf("the config is not valid JSON: %w", err)
	}
	for _, p := range c.Proxies {
		if p.Port == 0 {
			return nil, fmt.Errorf("a rule has no port")
		}
	}
	if s := c.Sites; s != nil {
		if _, err := netip.ParsePrefix(s.Range); err != nil || s.Port == 0 {
			return nil, fmt.Errorf("the sites rule is not valid")
		}
	}
	return &c, nil
}

// Rules answers which inbound a program's connections go to.
type Rules struct {
	names     [][]string
	ports     []uint16
	exclude   []string
	sites     netip.Prefix
	sitesPort uint16
}

func NewRules(c *Config) *Rules {
	r := &Rules{}
	for _, p := range c.Proxies {
		var names []string
		for _, a := range p.Apps {
			if a = strings.ToLower(strings.TrimSpace(a)); a != "" {
				names = append(names, a)
			}
		}
		if len(names) > 0 {
			r.names = append(r.names, names)
			r.ports = append(r.ports, p.Port)
		}
	}
	for _, e := range c.Exclude {
		if e = strings.ToLower(strings.TrimSpace(e)); e != "" {
			r.exclude = append(r.exclude, e)
		}
	}
	if s := c.Sites; s != nil {
		if p, err := netip.ParsePrefix(s.Range); err == nil && s.Port != 0 {
			r.sites, r.sitesPort = p.Masked(), s.Port
		}
	}
	return r
}

// For is the inbound for a new connection from a program (its full path, "" when unknown) to an
// address, or 0 when it is left alone. The program's own rule wins (so Block stays Block);
// otherwise a site on the VPN goes to the sites inbound, whichever program opened it.
func (r *Rules) For(path string, dst netip.Addr) uint16 {
	if p := r.Port(path); p != 0 {
		return p
	}
	if r.sitesPort != 0 && r.sites.Contains(dst) {
		return r.sitesPort
	}
	return 0
}

// Port is the inbound for a program's full path, or 0 when its connections are left alone.
func (r *Rules) Port(path string) uint16 {
	if path == "" {
		return 0
	}
	p := strings.ToLower(path)
	for _, e := range r.exclude {
		if p == e {
			return 0
		}
	}
	for i, names := range r.names {
		for _, n := range names {
			if strings.Contains(p, n) {
				return r.ports[i]
			}
		}
	}
	return 0
}

// Ports lists every inbound the rules use, once each.
func (r *Rules) Ports() []uint16 {
	seen := map[uint16]bool{}
	var out []uint16
	all := r.ports
	if r.sitesPort != 0 {
		all = append(append([]uint16{}, r.ports...), r.sitesPort)
	}
	for _, p := range all {
		if !seen[p] {
			seen[p] = true
			out = append(out, p)
		}
	}
	return out
}
