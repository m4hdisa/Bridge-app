package main

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestParseStatus(t *testing.T) {
	c, ok := parseStatus("Name:\tbridge-vpn\nUid:\t1000\t1000\t1000\t1000\nGid:\t1001\t1001\t1001\t1001\nGroups:\t4 27 1001 \n")
	if !ok || c.Uid != 1000 || c.Gid != 1001 || !slices.Equal(c.Groups, []uint32{4, 27, 1001}) {
		t.Errorf("got %+v, %v", c, ok)
	}
	if _, ok := parseStatus(""); ok {
		t.Error("an empty status gave a user")
	}
}

func TestOnlyRootRefusesOthersFiles(t *testing.T) {
	p := filepath.Join(t.TempDir(), "sing-box")
	if err := os.WriteFile(p, nil, 0o777); err != nil {
		t.Fatal(err)
	}
	_ = os.Chmod(p, 0o777)
	if onlyRoot(p) == nil {
		t.Error("a file anyone can write was accepted")
	}
}
