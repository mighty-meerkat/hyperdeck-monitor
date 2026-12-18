# Changelog

## 0.9.11

- All column headers are centered on their columns
- Fixed offline and connecting rows being one cell short, which put "Last seen" under FORMAT and the ••• button under LAST UPDATE

## 0.9.10

- Fixed the whole dashboard freezing when a deck reports free space but not total size (older firmware); free space is shown without a percentage instead
- The app now only reuses a server on port 3000 that identifies itself as HyperDeck Monitor, and shows a clear message instead of crashing if another application already has the port
- Fixed the ONLINE / RECORDING counts including decks that had been removed
- Drag-to-reorder no longer glitches when a status update arrives mid-drag
- The local server only answers requests addressed to this computer and only accepts API calls from its own page, so other websites can't use it to probe the network
- New app icon (record button on a HyperDeck face), matching HyperDeck Transfer
- DMG builds are now ad-hoc signed, so a downloaded copy no longer shows "is damaged and can't be opened"; macOS still asks for approval once on first launch

## 0.9.9

- Packaged as a self-contained Electron macOS app with an **Open in Browser** button and menu item
- Fixed `EADDRINUSE :::3000` at launch: `server.js` no longer listens just because it is imported; the app reuses an existing monitor server on port 3000 and only stops a server it started
- Fixed the app staying in the menu bar with no window: restored `startServer()` / `stopServer()` exports, and the window is explicitly shown and focused once ready, with startup errors reported
- Added a standard **Edit** menu so ⌘C / ⌘V / ⌘X / ⌘A work in text fields
- DMG builder script builds only the native architecture, which avoids the Intel/Apple Silicon DMG collision

## 0.8.3

- Double-click launchers for running the web server (`.command` / `.bat`); superseded by the macOS app

## 0.8.2

- Fullscreen button next to the polling selector

## 0.8.1

- Hotfix: restored the missing `formatVideoFormat()` helper that left decks stuck on CONNECTING in 0.8

## 0.8

- Video format strings normalized for display (`1080i5994` → `1080i59.94` etc.), in the main row and slot details

## 0.7

- Slot detail storage bars match the main rows (used-space fill, white while recording, red / blinking warnings)
- Drag to reorder decks, with the order saved
- `PLAYING` status with a green badge
- Clip column shows the active clip while recording or playing

## 0.6

- More reliable clip-name retrieval while recording
- Column header alignment and centering fixes
- Storage fill shows used space
