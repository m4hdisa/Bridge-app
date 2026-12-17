// bridge-tun: starts sing-box with Bridge's VPN adapter on Linux.
//
//	bridge-tun run <config file> <work folder>
//
// It is the only part of Bridge that runs as root, through polkit (see src/main/tunhelper.ts), so it
// does as little as it can: it runs the sing-box that lies beside it, which only root can change, as
// the user who asked, with the right to manage the network and nothing else. Whatever the config
// says, sing-box can read and write only what that user can. Root is kept for two things: telling
// systemd-resolved to ask Bridge for names, and taking away routing rules a killed sing-box left.
//
// It ends when its input closes, so it never outlives Bridge.
//
// Part of Bridge (GPL-3.0-or-later).
package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"os/signal"
	"os/user"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"
)

const (
	adapter = "Bridge"     // interface_name in config.ts
	dnsHost = "172.19.0.2" // the other end of its address there; sing-box answers every name asked of it
	// Where sing-box puts its routes and rules (sing-tun's defaults).
	routeTable = "2022"
	firstRule  = 9000
	lastRule   = 9010

	capNetAdmin = 12
	capNetRaw   = 13

	stopTime = 4 * time.Second
)

func main() {
	if len(os.Args) != 4 || os.Args[1] != "run" {
		fail("usage: bridge-tun run <config file> <work folder>")
	}
	if os.Geteuid() != 0 {
		fail("bridge-tun needs to be started through pkexec")
	}
	// The child is told to end with the thread that started it, so that thread has to stay.
	runtime.LockOSThread()
	who, err := caller()
	if err != nil {
		fail(err.Error())
	}
	engine, err := findEngine()
	if err != nil {
		fail(err.Error())
	}
	if _, err := os.Stat("/dev/net/tun"); err != nil {
		_ = tool("modprobe", "tun").Run()
	}

	cmd := exec.Command(engine, "run", "-c", os.Args[2], "-D", os.Args[3])
	cmd.Dir = "/"
	// No PATH: sing-box would look for resolvectl and call it as the user, which asks for a password
	// on every connection. That is done here instead.
	cmd.Env = []string{"PATH=/nonexistent", "LANG=C"}
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	cmd.SysProcAttr = &syscall.SysProcAttr{
		Credential:  who,
		AmbientCaps: []uintptr{capNetAdmin, capNetRaw},
		Setpgid:     true,
		Pdeathsig:   syscall.SIGKILL,
	}
	if err := cmd.Start(); err != nil {
		fail("sing-box: " + err.Error())
	}

	stop := make(chan struct{}, 2)
	go func() {
		_, _ = io.Copy(io.Discard, os.Stdin)
		stop <- struct{}{}
	}()
	signals := make(chan os.Signal, 1)
	signal.Notify(signals, syscall.SIGTERM, syscall.SIGINT, syscall.SIGHUP)
	ended := make(chan error, 1)
	go func() { ended <- cmd.Wait() }()
	go useDNS()

	select {
	case err = <-ended:
	case <-stop:
		err = end(cmd, ended)
	case <-signals:
		err = end(cmd, ended)
	}
	tidy()
	var exit *exec.ExitError
	if errors.As(err, &exit) && exit.ExitCode() > 0 {
		os.Exit(exit.ExitCode())
	}
	if err != nil {
		os.Exit(1)
	}
}

func fail(text string) {
	fmt.Fprintln(os.Stderr, "FATAL bridge-tun: "+text)
	os.Exit(1)
}

func end(cmd *exec.Cmd, ended chan error) error {
	_ = cmd.Process.Signal(syscall.SIGTERM)
	select {
	case <-ended:
	case <-time.After(stopTime):
		_ = cmd.Process.Kill()
		<-ended
	}
	return nil
}

// caller is the user behind pkexec. Their groups come from the program that asked, which is theirs,
// since a user from a directory service isn't in /etc/passwd.
func caller() (*syscall.Credential, error) {
	asked := os.Getenv("PKEXEC_UID")
	if asked == "" {
		// Bridge itself runs as root.
		return &syscall.Credential{}, nil
	}
	uid, err := strconv.ParseUint(asked, 10, 32)
	if err != nil {
		return nil, errors.New("bad PKEXEC_UID")
	}
	status, _ := os.ReadFile(fmt.Sprintf("/proc/%d/status", os.Getppid()))
	if c, ok := parseStatus(string(status)); ok && c.Uid == uint32(uid) {
		return c, nil
	}
	u, err := user.LookupId(asked)
	if err != nil {
		return nil, err
	}
	gid, err := strconv.ParseUint(u.Gid, 10, 32)
	if err != nil {
		return nil, err
	}
	return &syscall.Credential{Uid: uint32(uid), Gid: uint32(gid)}, nil
}

// parseStatus reads the real user, group and extra groups from /proc/<pid>/status.
func parseStatus(status string) (*syscall.Credential, bool) {
	c := &syscall.Credential{}
	found := 0
	for line := range strings.Lines(status) {
		key, rest, _ := strings.Cut(line, ":")
		var ids []uint32
		for _, f := range strings.Fields(rest) {
			n, err := strconv.ParseUint(f, 10, 32)
			if err != nil {
				break
			}
			ids = append(ids, uint32(n))
		}
		switch {
		case key == "Uid" && len(ids) > 0:
			c.Uid = ids[0]
			found++
		case key == "Gid" && len(ids) > 0:
			c.Gid = ids[0]
			found++
		case key == "Groups":
			c.Groups = ids
		}
	}
	return c, found == 2
}

// findEngine is the sing-box beside this program (the AppImage's copy) or in ../core (the deb).
func findEngine() (string, error) {
	self, err := os.Executable()
	if err != nil {
		return "", err
	}
	dir := filepath.Dir(self)
	for _, p := range []string{filepath.Join(dir, "sing-box"), filepath.Join(filepath.Dir(dir), "core", "sing-box")} {
		if _, err := os.Stat(p); err != nil {
			continue
		}
		for _, f := range []string{p, filepath.Dir(p)} {
			if err := onlyRoot(f); err != nil {
				return "", err
			}
		}
		return p, nil
	}
	return "", errors.New("sing-box is missing")
}

func onlyRoot(file string) error {
	info, err := os.Lstat(file)
	if err != nil {
		return err
	}
	if s, ok := info.Sys().(*syscall.Stat_t); !ok || s.Uid != 0 || info.Mode()&os.ModeSymlink != 0 || info.Mode().Perm()&0o022 != 0 {
		return fmt.Errorf("%s can be changed by others", file)
	}
	return nil
}

// tool runs a system program from where the system keeps them, whatever PATH says.
func tool(name string, args ...string) *exec.Cmd {
	for _, dir := range []string{"/usr/sbin", "/usr/bin", "/sbin", "/bin"} {
		if p := filepath.Join(dir, name); exists(p) {
			cmd := exec.Command(p, args...)
			cmd.Env = []string{"PATH=/usr/sbin:/usr/bin:/sbin:/bin", "LANG=C"}
			return cmd
		}
	}
	return exec.Command("/nonexistent/" + name)
}

func exists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

// useDNS points systemd-resolved at Bridge's adapter for every name, as soon as the adapter is there.
// Without it the system would go on asking the network's own DNS over the real card, past the VPN.
// resolved forgets all of it when the adapter goes away. Systems without resolved ask port 53
// directly, which the adapter's routes already catch.
func useDNS() {
	if !exists("/run/systemd/resolve") {
		return
	}
	for range 600 {
		if exists("/sys/class/net/" + adapter) {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	for _, args := range [][]string{
		{"dns", adapter, dnsHost},
		{"domain", adapter, "~."},
		{"default-route", adapter, "yes"},
		// Bridge answers plainly and doesn't sign: a system set to insist on either would get nothing.
		{"dnsovertls", adapter, "no"},
		{"dnssec", adapter, "no"},
		{"flush-caches"},
	} {
		if text, err := tool("resolvectl", args...).CombinedOutput(); err != nil && args[0] == "dns" {
			fmt.Fprintf(os.Stderr, "WARN bridge-tun: systemd-resolved did not take Bridge's DNS: %s\n", strings.TrimSpace(string(text)))
			return
		}
	}
}

// tidy removes what a sing-box that was killed leaves behind. One that ended by itself left nothing.
func tidy() {
	for _, family := range []string{"-4", "-6"} {
		rules, err := tool("ip", family, "rule", "show").Output()
		if err != nil || !strings.Contains(string(rules), "lookup "+routeTable) {
			continue
		}
		for pref := firstRule; pref <= lastRule; pref++ {
			for tries := 0; tries < 10 && tool("ip", family, "rule", "del", "pref", strconv.Itoa(pref)).Run() == nil; tries++ {
			}
		}
		_ = tool("ip", family, "route", "flush", "table", routeTable).Run()
	}
	if exists("/run/systemd/resolve") {
		_ = tool("resolvectl", "flush-caches").Run()
	}
}
