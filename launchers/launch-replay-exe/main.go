// Launch Replay launcher.
//
// Embeds the static Launch Replay web app (index.html, style.css, app.js),
// serves it on 127.0.0.1 on a free port, and opens it in an app-style window
// using Microsoft Edge (--app=URL), falling back to the default browser.
//
// The server exits when the window closes. The served page opens a Server-Sent
// Events stream (/__launcher/alive); when the last such connection drops and
// none reconnects within closeGrace, the launcher shuts down. A page reload
// reconnects well within that grace period. If no window ever connects (for
// example the browser failed to start), the launcher gives up after
// startupTimeout.
package main

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"time"
)

//go:embed web
var webFS embed.FS

const (
	closeGrace     = 10 * time.Second
	startupTimeout = 120 * time.Second
	heartbeat      = 5 * time.Second
)

// Injected into index.html at serve time only; the files on disk are untouched.
const aliveScript = `<script>
(function () {
  // Keeps a connection open to the launcher while this window is open.
  try { window.__launchReplayAlive = new EventSource("/__launcher/alive"); } catch (e) {}
})();
</script>
</body>`

type tracker struct {
	mu        sync.Mutex
	active    int
	connected bool
	timer     *time.Timer
	quit      chan struct{}
	once      sync.Once
}

func (t *tracker) stop() { t.once.Do(func() { close(t.quit) }) }

func (t *tracker) open() {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.active++
	t.connected = true
	if t.timer != nil {
		t.timer.Stop()
		t.timer = nil
	}
}

func (t *tracker) closed() {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.active--
	if t.active <= 0 && t.connected {
		if t.timer != nil {
			t.timer.Stop()
		}
		t.timer = time.AfterFunc(closeGrace, t.stop)
	}
}

func main() {
	if err := run(); err != nil {
		logLine("error: " + err.Error())
		os.Exit(1)
	}
}

func run() error {
	sub, err := fs.Sub(webFS, "web")
	if err != nil {
		return err
	}
	index, err := fs.ReadFile(sub, "index.html")
	if err != nil {
		return err
	}
	html := string(index)
	if strings.Contains(html, "</body>") {
		html = strings.Replace(html, "</body>", aliveScript, 1)
	} else {
		html += aliveScript
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}
	port := ln.Addr().(*net.TCPAddr).Port
	url := fmt.Sprintf("http://127.0.0.1:%d/", port)

	t := &tracker{quit: make(chan struct{})}

	mux := http.NewServeMux()
	fileServer := http.FileServer(http.FS(sub))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.URL.Path == "/" || r.URL.Path == "/index.html" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte(html))
			return
		}
		fileServer.ServeHTTP(w, r)
	})
	mux.HandleFunc("/__launcher/alive", func(w http.ResponseWriter, r *http.Request) {
		fl, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "streaming unsupported", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Connection", "keep-alive")
		w.WriteHeader(http.StatusOK)
		_, _ = fmt.Fprint(w, "retry: 1000\n: connected\n\n")
		fl.Flush()
		t.open()
		defer t.closed()
		tick := time.NewTicker(heartbeat)
		defer tick.Stop()
		for {
			select {
			case <-r.Context().Done():
				return
			case <-t.quit:
				return
			case <-tick.C:
				if _, err := fmt.Fprint(w, ": ping\n\n"); err != nil {
					return
				}
				fl.Flush()
			}
		}
	})

	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	go func() {
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logLine("server error: " + err.Error())
			t.stop()
		}
	}()
	logLine("serving " + url)

	// Give up if no window ever connects.
	startup := time.AfterFunc(startupTimeout, func() {
		t.mu.Lock()
		never := !t.connected
		t.mu.Unlock()
		if never {
			logLine("no window connected; exiting")
			t.stop()
		}
	})
	defer startup.Stop()

	openBrowser(url)

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
	select {
	case <-t.quit:
	case <-sig:
	}

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
	logLine("exited")
	return nil
}

// logLine appends to a log file in the temp folder only when
// LAUNCH_REPLAY_LOG=1 is set (there is no console in the GUI build).
func logLine(msg string) {
	if os.Getenv("LAUNCH_REPLAY_LOG") != "1" {
		return
	}
	f, err := os.OpenFile(os.TempDir()+string(os.PathSeparator)+"LaunchReplay.log",
		os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return
	}
	defer f.Close()
	fmt.Fprintf(f, "%s %s\n", time.Now().Format(time.RFC3339), msg)
}

func findEdge() string {
	for _, env := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
		if base := os.Getenv(env); base != "" {
			p := filepath.Join(base, "Microsoft", "Edge", "Application", "msedge.exe")
			if st, err := os.Stat(p); err == nil && !st.IsDir() {
				return p
			}
		}
	}
	if p, err := exec.LookPath("msedge.exe"); err == nil {
		return p
	}
	return ""
}

func openBrowser(url string) {
	if runtime.GOOS != "windows" {
		openBrowserOther(url)
		return
	}
	// Use a private Edge profile so the --app window gets its own browser
	// process instead of being merged into an already-running Edge session.
	profile := filepath.Join(os.TempDir(), "LaunchReplayEdgeProfile")
	if edge := findEdge(); edge != "" {
		cmd := exec.Command(edge,
			"--app="+url,
			"--user-data-dir="+profile,
			"--no-first-run",
			"--no-default-browser-check",
			"--window-size=1280,800",
		)
		if err := cmd.Start(); err == nil {
			go cmd.Wait()
			logLine("opened Edge app window: " + edge)
			return
		}
	}
	cmd := exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	if err := cmd.Start(); err == nil {
		go cmd.Wait()
		logLine("opened default browser via rundll32")
		return
	}
	logLine("could not open a browser")
}

// Linux/macOS variant, used only for testing the launcher on the build box.
func openBrowserOther(url string) {
	if os.Getenv("LAUNCH_REPLAY_NO_BROWSER") == "1" {
		logLine("browser launch disabled")
		return
	}
	profile := filepath.Join(os.TempDir(), "LaunchReplayChromeProfile")
	var candidates []string
	if runtime.GOOS == "darwin" {
		candidates = []string{"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"}
	} else {
		for _, n := range []string{"google-chrome", "chromium", "chromium-browser", "microsoft-edge"} {
			if p, err := exec.LookPath(n); err == nil {
				candidates = append(candidates, p)
			}
		}
	}
	for _, c := range candidates {
		cmd := exec.Command(c, "--app="+url, "--user-data-dir="+profile, "--no-first-run", "--no-default-browser-check", "--window-size=1280,800")
		if err := cmd.Start(); err == nil {
			go cmd.Wait()
			logLine("opened app window: " + c)
			return
		}
	}
	cmd := exec.Command("xdg-open", url)
	if err := cmd.Start(); err == nil {
		go cmd.Wait()
	}
}
