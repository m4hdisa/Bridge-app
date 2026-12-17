package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestOrderLeavesFullServers(t *testing.T) {
	p := newPool(nil, "", filepath.Join(t.TempDir(), "x.json"), nil)
	p.servers = []Server{{Address: "a", Region: "EU"}, {Address: "b", Region: "AM"}, {Address: "c", Region: "EU"}}
	names := func() (s string) {
		for _, x := range p.order() {
			s += x.Address
		}
		return
	}
	if got := names(); got != "acb" {
		t.Fatalf("the same location goes first: %s", got)
	}
	p.open["a"] = maxOpen
	if got := names(); got != "cba" {
		t.Fatalf("a server with many connections goes last: %s", got)
	}
	p.open["a"] = 0
	p.full["c"] = time.Now().Add(time.Minute)
	if got := names(); got != "abc" {
		t.Fatalf("a server that said it is full goes last: %s", got)
	}
}

// shortNetwork has servers only in the regions of `has`, and takes the ones it doesn't list.
type shortNetwork struct {
	has      map[string][]Server
	password string
	asked    int
}

func (n *shortNetwork) Load(json.RawMessage)        {}
func (n *shortNetwork) Save() any                   { return nil }
func (n *shortNetwork) Login(context.Context) error { return nil }
func (n *shortNetwork) Locations(context.Context) ([]Location, error) {
	return []Location{{Code: "AS", Name: "Asia"}, {Code: "EU", Name: "Europe"}}, nil
}
func (n *shortNetwork) Servers(_ context.Context, region string) ([]Server, error) {
	n.asked++
	if s := n.has[region]; len(s) > 0 {
		return s, nil
	}
	return nil, &apiError{"No Available Proxies for Region (801)"}
}
func (n *shortNetwork) Renew(s Server) Server {
	s.Password = n.password
	return s
}

func TestShortageKeepsGoodServers(t *testing.T) {
	n := &shortNetwork{password: "new", has: map[string][]Server{"AS": {{Address: "as1", Region: "AS", Password: "new"}}}}
	p := newPool(n, "", filepath.Join(t.TempDir(), "x.json"), nil)
	p.last = []Server{{Address: "eu1", Region: "EU", Password: "old"}, {Address: "as1", Region: "AS", Password: "old"}}
	got, err := p.discover(context.Background())
	if err != nil || len(got) != 2 || got[1].Address != "eu1" || got[1].Password != "new" {
		t.Fatalf("Europe has none to give now, but the one that worked is tried with the new sign-in: %v %v", got, err)
	}
	if !p.short || nextRenewal(p.short, 0) != shortRetry || nextRenewal(true, 20) != renewEvery || nextRenewal(false, 3) != renewEvery {
		t.Fatal("after a shortage it asks again soon, then less often")
	}
	n.has["EU"] = []Server{{Address: "eu2", Region: "EU"}}
	if got, _ = p.discover(context.Background()); len(got) != 3 || p.short {
		t.Fatalf("with servers everywhere there is no shortage: %v", got)
	}
	p.region, p.last, n.has = "EU", nil, nil
	var none *shortage
	if _, err = p.discover(context.Background()); !errors.As(err, &none) {
		t.Fatalf("nothing to give is told apart from not answering: %v", err)
	}
}

// The servers from before can all have stopped working while the network has none to give: it is asked again.
func TestStartAsksAgainWhenTheOldServersFail(t *testing.T) {
	defer func(was time.Duration) { shortPause = was }(shortPause)
	shortPause = time.Millisecond
	dead, _ := net.Listen("tcp", "127.0.0.1:0")
	address := dead.Addr().String()
	_ = dead.Close()
	n := &shortNetwork{has: map[string][]Server{}}
	p := newPool(n, "", filepath.Join(t.TempDir(), "x.json"), &Route{resolver: newResolver()})
	p.last = []Server{{Address: address, Region: "EU"}}
	if signIn, err := p.start(context.Background()); err == nil || !signIn || n.asked != 2 {
		t.Fatalf("nothing is given to this line at all: that is for signing in elsewhere, at once: %v %v %d", signIn, err, n.asked)
	}
	p.patient, n.asked = true, 0
	if signIn, err := p.start(context.Background()); err == nil || signIn {
		t.Fatalf("nothing works, and that is not the sign-in's fault: %v %v", signIn, err)
	}
	if n.asked != 2*shortTries {
		t.Fatalf("asked %d times", n.asked)
	}
}

// The sign-in stays the one the servers worked with, and the network isn't asked first.
func TestStartsWithTheServersFromLastTime(t *testing.T) {
	signedIn := make(chan string, 2)
	server, _ := net.Listen("tcp", "127.0.0.1:0")
	defer server.Close()
	go func() {
		for {
			c, err := server.Accept()
			if err != nil {
				return
			}
			_ = c.Close()
			signedIn <- "asked"
		}
	}()
	n := &shortNetwork{password: "new", has: map[string][]Server{}}
	p := newPool(n, "", filepath.Join(t.TempDir(), "x.json"), &Route{resolver: newResolver()})
	p.last = []Server{{Address: server.Addr().String(), Region: "EU", Password: "old", Seen: time.Now().Unix()}}
	if p.startBefore(context.Background()) {
		t.Fatal("a server that hangs up doesn't work")
	}
	if <-signedIn; n.asked != 0 || p.last[0].Password != "old" {
		t.Fatalf("it is tried as it was, before the network is asked: %v %d", p.last, n.asked)
	}
	p.last[0].Seen = time.Now().Add(-2 * beforeFor).Unix()
	if p.startBefore(context.Background()) || len(signedIn) != 0 {
		t.Fatal("one from long ago is not tried first")
	}
}

func TestRemember(t *testing.T) {
	now := time.Now()
	day := int64(24 * 3600)
	before := []Server{{Address: "a", Region: "EU", Seen: now.Unix() - day}, {Address: "b", Region: "AS", Seen: now.Unix() - day}, {Address: "c", Region: "EU", Seen: now.Unix() - 4*day}}
	names := func(list []Server) (s string) {
		for _, x := range list {
			s += x.Address
		}
		return
	}
	working := []Server{{Address: "b", Region: "AS"}}
	if got := remember(working, before, now, true); names(got) != "ba" || got[0].Seen != now.Unix() {
		t.Fatalf("what worked lately stays, what is old goes: %v", got)
	}
	if got := remember(working, before, now, false); names(got) != "b" {
		t.Fatalf("other networks keep only what works: %v", got)
	}
	many := []Server{}
	for i := range 20 {
		many = append(many, Server{Address: string(rune('a' + i)), Region: "EU", Seen: now.Unix()})
	}
	if got := remember(nil, many, now, true); len(got) != rememberEach {
		t.Fatalf("%d of one location", len(got))
	}
}

func TestConnectTellsAnswersApart(t *testing.T) {
	for status, want := range map[string]any{
		"509 Bandwidth Limit Exceeded": new(*busy),
		"503 Service Unavailable":      new(*busy),
		"502 Bad Gateway":              new(*hiccup),
		"403 Forbidden":                new(*refusal),
	} {
		here, there := net.Pipe()
		go func() {
			_, _ = http.ReadRequest(bufio.NewReader(there))
			_, _ = there.Write([]byte("HTTP/1.1 " + status + "\r\nContent-Length: 0\r\n\r\n"))
		}()
		if _, err := connect(here, Server{}, "example.com:443"); !errors.As(err, want) {
			t.Errorf("%s: %T", status, err)
		}
	}
}

// TestManyConnections needs the internet: OPERA_DIR=<folder> go test -run ManyConnections -v
func TestManyConnections(t *testing.T) {
	dir := os.Getenv("OPERA_DIR")
	if dir == "" {
		t.Skip("OPERA_DIR is not set")
	}
	route := &Route{resolver: newResolver()}
	p := newPool(newOpera(route), "", filepath.Join(dir, "opera.json"), route)
	ctx := context.Background()
	if _, err := p.start(ctx); err != nil {
		t.Fatal(err)
	}
	time.Sleep(3 * time.Second)
	var held []net.Conn
	for range 18 {
		ch := make(chan net.Conn, 10)
		for range 10 {
			go func() {
				c, err := p.Dial(ctx, "www.gstatic.com:443")
				if err != nil {
					t.Error(err)
				}
				ch <- c
			}()
		}
		for range 10 {
			if c := <-ch; c != nil {
				held = append(held, c)
			}
		}
	}
	p.mu.Lock()
	t.Log(len(held), "open:", p.open)
	p.mu.Unlock()
	for _, c := range held {
		_ = c.Close()
		_ = c.Close()
	}
	for a, n := range p.open {
		if n != 0 {
			t.Errorf("%s still counts %d", a, n)
		}
	}
}
