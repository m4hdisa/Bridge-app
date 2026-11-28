package main

import (
	"net/netip"
	"testing"
)

func TestRules(t *testing.T) {
	r := NewRules(&Config{
		Proxies: []ProxyRule{
			{Apps: []string{`C:\Games\Blocked\`}, Port: 9000},
			{Apps: []string{`C:\Users\me\AppData\Local\Discord\`}, Port: 9001},
			{Apps: []string{`Telegram.exe`}, Port: 9002},
			{Apps: []string{" ", ""}, Port: 9003},
		},
		Exclude: []string{`C:\Program Files\Bridge\resources\core\sing-box.exe`},
	})
	cases := map[string]uint16{
		`C:\Users\me\AppData\Local\Discord\app-1.0.9187\Discord.exe`: 9001,
		`c:\users\ME\appdata\local\discord\app-1.0.9200\Discord.exe`: 9001,
		`D:\Apps\Telegram Desktop\Telegram.exe`:                      9002,
		`C:\Games\Blocked\game.exe`:                                  9000,
		`C:\Windows\System32\svchost.exe`:                            0,
		`C:\Program Files\Bridge\resources\core\sing-box.exe`:        0,
		``: 0,
	}
	for path, want := range cases {
		if got := r.Port(path); got != want {
			t.Errorf("%q: got %d, want %d", path, got, want)
		}
	}
	if ports := r.Ports(); len(ports) != 3 {
		t.Errorf("a rule without names shouldn't count: %v", ports)
	}
}

func TestSites(t *testing.T) {
	r := NewRules(&Config{
		Proxies: []ProxyRule{
			{Apps: []string{`C:\Games\Blocked\`}, Port: 9000},
			{Apps: []string{`Discord.exe`}, Port: 9001},
		},
		Sites: &SitesRule{Range: "198.18.0.0/15", Port: 9100},
	})
	site := netip.MustParseAddr("198.18.0.7")
	other := netip.MustParseAddr("142.250.1.1")
	cases := []struct {
		path string
		dst  netip.Addr
		want uint16
	}{
		{`C:\Program Files\Google\Chrome\Application\chrome.exe`, site, 9100},
		{`C:\Program Files\Google\Chrome\Application\chrome.exe`, other, 0},
		{``, site, 9100},
		{`C:\Games\Blocked\game.exe`, site, 9000},
		{`C:\x\Discord.exe`, site, 9001},
		{`C:\x\Discord.exe`, other, 9001},
		{`C:\x\Discord.exe`, netip.MustParseAddr("198.20.0.1"), 9001},
		{`C:\x\other.exe`, netip.MustParseAddr("198.20.0.1"), 0},
	}
	for _, c := range cases {
		if got := r.For(c.path, c.dst); got != c.want {
			t.Errorf("%q to %s: got %d, want %d", c.path, c.dst, got, c.want)
		}
	}
	if ports := r.Ports(); len(ports) != 3 || ports[2] != 9100 {
		t.Errorf("the sites inbound needs its own local proxy: %v", ports)
	}
	if NewRules(&Config{}).For(``, site) != 0 {
		t.Error("without sites, fake addresses are left alone")
	}
}
