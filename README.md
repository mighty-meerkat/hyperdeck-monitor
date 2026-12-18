# HyperDeck Monitor

A dashboard for watching multiple Blackmagic HyperDecks at once over the HyperDeck Ethernet Protocol. Runs as a self-contained macOS app (Electron) or as a plain Node.js web server.

Monitoring only: it never sends record, stop, playback or configuration commands.

## Features

- Monitor any number of HyperDecks side by side
- Deck name, model and IP address
- Transport status badge: `RECORDING`, `PLAYING` (green) or `STOPPED`
- Live timecode
- Active clip name while recording or playing
- Active slot (`SLOT 1`, `SLOT 2`, …), free storage and record time remaining
- Storage bar shows used space: gray when stopped, white while recording, red at ≤10% free, blinking at ≤5% free
- Video format normalized for display (`1080i5994` → `1080i59.94`, `1080p2398` → `1080p23.98`)
- Expand a deck to see every storage slot and remove the deck
- Search across deck names, IPs, clip names, models and media names
- Drag to reorder decks; order and deck list are saved in local storage
- Adjustable polling interval (2 s by default) and fullscreen mode

## macOS app

### Installing

1. Download the DMG for your Mac from [Releases](../../releases): `arm64` for Apple Silicon (M1 and later), `x64` for Intel.
2. Open the DMG and drag **HyperDeck Monitor.app** to Applications.
3. Open the app. The first time, macOS says it can't verify the developer, because the app isn't notarized by Apple. Click **Done** (or **OK**).
4. Open **System Settings → Privacy & Security**, scroll down to the message about HyperDeck Monitor and click **Open Anyway**, then confirm with your password.

After that it opens normally. On macOS 14 and earlier, Control-click the app and choose **Open** instead of steps 3–4.

Alternatively, remove the download flag in Terminal, which skips the prompt:

```bash
xattr -dr com.apple.quarantine "/Applications/HyperDeck Monitor.app"
```

If macOS says the app **is damaged and can't be opened**, you have an older build that wasn't signed at all; use the Terminal command above or download the latest release.

### Details

- Intel (`x64`) and Apple Silicon (`arm64`) builds
- macOS 10.15 Catalina or newer (Electron 32 is pinned on purpose: Electron 33+ dropped 10.15)
- Doesn't need Node.js installed
- The dashboard is also available at `http://localhost:3000/` while the app runs; use **Open in Browser** or **HyperDeck Monitor → Open in Web Browser** (⇧⌘B)
- If something is already serving the monitor on port 3000, the app reuses it, and it only shuts down a server it started itself

- Builds are ad-hoc signed but not notarized, so macOS asks for approval once (see above)

### Building the DMG yourself

On a Mac with Node.js installed, double-click `Build HyperDeck Monitor DMG.command`. It installs the packaging tools, generates `build/icon.icns` from `build/icon.iconset` with `iconutil`, and builds a DMG for the Mac's native architecture into `dist/`.

Pushing a `v*` tag runs the GitHub Actions workflow, which builds both architectures and attaches the DMGs to the release.

## Web server only

Requires Node.js 18+.

```bash
npm run web
```

Then open `http://localhost:3000`. Set `PORT` to use a different port. The server only listens on `127.0.0.1`.

## How it works

The browser talks only to the local Node server (`GET /api/status?ip=…`). The server opens a TCP connection to each HyperDeck on port `9993` and queries device info, transport info, clip info and slot info.

## Project layout

| Path | Purpose |
| --- | --- |
| `server.js` | HTTP server and HyperDeck protocol client |
| `public/` | Dashboard UI (HTML/CSS/JS) |
| `electron-main.js`, `electron-preload.js` | macOS app wrapper |
| `build/` | App icon sources |

See [CHANGELOG.md](CHANGELOG.md) for version history.
