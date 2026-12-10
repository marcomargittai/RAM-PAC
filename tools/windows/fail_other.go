//go:build !windows

package main

import (
	"fmt"
	"os"
)

// Off Windows (testing only) a problem is just printed.
func fail(msg string) {
	fmt.Fprintln(os.Stderr, "PAC RAM:", msg)
	os.Exit(1)
}
