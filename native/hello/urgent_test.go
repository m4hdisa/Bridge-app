package main

import (
	"io"
	"net"
	"testing"
	"time"
)

// Urgent bytes are taken out by the receiving side's TCP, which is what hides nothing from Cloudflare.
func TestUrgentByteIsLeftOut(t *testing.T) {
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	got := make(chan string, 1)
	go func() {
		c, _ := l.Accept()
		b, _ := io.ReadAll(c)
		got <- string(b)
	}()
	c, err := net.Dial("tcp4", l.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	if err := sendUrgent(c.(*net.TCPConn), []byte("hX")); err != nil {
		t.Fatal(err)
	}
	time.Sleep(pause)
	_, _ = c.Write([]byte("ello"))
	c.Close()
	if s := <-got; s != "hello" {
		t.Errorf("the other side read %q", s)
	}
}
