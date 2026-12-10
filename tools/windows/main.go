// PAC RAM for the arcade cabinet: one Windows program with the whole game
// inside. It serves the game from this computer (no internet needed) and opens
// it full screen in Microsoft Edge, which every Windows 10 PC has. When the
// game window closes (Alt+F4), the program ends too, so Playnite sees the game
// stop.
//
// Build (from the repo root, after `npm run build`): tools/windows/build.sh
package main

import (
	"embed"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
)

//go:embed all:game
var bundle embed.FS

// A fixed address, so high scores (kept by the browser per address) survive
// between runs. The next few are tried if one is taken.
const firstPort = 47817

func main() {
	game, err := fs.Sub(bundle, "game")
	if err != nil {
		fail("The game files are missing from this program.")
	}
	ln, url := listen()
	server := noCache(http.FileServer(http.FS(game)))
	// for testing on another computer: just serve, open no browser
	if os.Getenv("PACRAM_SERVE_ONLY") != "" {
		fmt.Println(url)
		_ = http.Serve(ln, server)
		return
	}
	go http.Serve(ln, server)

	browser := findBrowser()
	if browser == "" {
		fail("PAC RAM needs Microsoft Edge or Google Chrome, and neither was found.")
	}
	profile := filepath.Join(os.Getenv("LOCALAPPDATA"), "PacRam", "browser")
	_ = os.MkdirAll(profile, 0o755)
	cmd := exec.Command(browser,
		"--kiosk", url, "--edge-kiosk-type=fullscreen",
		"--user-data-dir="+profile,
		"--no-first-run", "--no-default-browser-check",
		"--autoplay-policy=no-user-gesture-required",
		"--disable-features=Translate,msEdgeTranslate",
		"--disable-pinch", "--overscroll-history-navigation=0",
	)
	if err := cmd.Run(); err != nil {
		fail("Could not open the game window: " + err.Error())
	}
}

func listen() (net.Listener, string) {
	for port := firstPort; port < firstPort+10; port++ {
		ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
		if err == nil {
			return ln, fmt.Sprintf("http://127.0.0.1:%d/", port)
		}
	}
	fail("Could not start the game: no free local port.")
	return nil, ""
}

func noCache(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		h.ServeHTTP(w, r)
	})
}

func findBrowser() string {
	dirs := []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles"), os.Getenv("LOCALAPPDATA")}
	names := []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`}
	for _, name := range names {
		for _, dir := range dirs {
			if dir == "" {
				continue
			}
			p := filepath.Join(dir, name)
			if _, err := os.Stat(p); err == nil {
				return p
			}
		}
	}
	return ""
}
