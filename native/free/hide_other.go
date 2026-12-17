//go:build !windows

package main

import "os/exec"

// hide does nothing here: only Windows opens a console window.
func hide(*exec.Cmd) {}
