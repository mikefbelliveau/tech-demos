# Launch Replay: Windows launcher (.exe)

A small Go program that turns the [Launch Replay](../../apps/launch-replay/) demo into a double-clickable Windows app. It has no dependencies outside the Go standard library.

## What it does

1. The demo's `index.html`, `style.css` and `app.js` are compiled into the .exe (`go:embed`), so the .exe is a single file with nothing to unzip.
2. When you double-click it, it starts a tiny web server on `127.0.0.1` on a free port. Only this computer can reach it.
3. It opens the page in an app-style window with Microsoft Edge (`msedge --app=URL`, using its own profile in `%TEMP%\LaunchReplayEdgeProfile`). If Edge isn't found, it opens the default browser instead (`rundll32 url.dll,FileProtocolHandler`).
4. It is built as a GUI program, so no console window appears.

## Closing

The launcher exits by itself about 10 seconds after the window closes. When the page is served, the launcher adds a small script that holds open a connection to it. When the window or tab closes, that connection drops, and if nothing reconnects within 10 seconds the launcher shuts down. Reloading the page reconnects right away, so a reload doesn't close the launcher. If no window ever connects (for example, no browser could be opened), it gives up after 2 minutes.

## Build

Requires Go 1.21 or newer.

```bash
cd launchers/launch-replay-exe
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-H windowsgui -s -w" -o LaunchReplay.exe .
```

To build a Linux version for testing: `go build -o launch-replay .` Setting `LAUNCH_REPLAY_NO_BROWSER=1` stops it from opening a browser, and `LAUNCH_REPLAY_LOG=1` writes a log to `%TEMP%\LaunchReplay.log` (or `/tmp/LaunchReplay.log`).

## Icon

`rsrc_windows_amd64.syso` is a compiled Windows resource that holds the rocket icon and the version info (Launch Replay 1.0.0). `go build` picks it up automatically for Windows builds. To regenerate it after changing `icon.ico`:

```bash
go install github.com/tc-hib/go-winres@latest
~/go/bin/go-winres simply --arch amd64 --manifest gui --icon icon.ico \
  --file-description "Launch Replay" --product-name "Launch Replay" \
  --original-filename LaunchReplay.exe --file-version 1.0.0 --product-version 1.0.0
```

`icon.py` (needs Pillow) redraws `icon.ico` and `icon.png`.

## Updating the demo

`web/` is a copy of `apps/launch-replay/`. If the demo changes, copy the three files over and rebuild:

```bash
cp ../../apps/launch-replay/{index.html,style.css,app.js} web/
```

## Note

The .exe is not code-signed. If it is downloaded from the internet, Windows SmartScreen may show "Windows protected your PC". Choose **More info**, then **Run anyway**.
