# AI Dock

Desktop hub for AI web tools: one tab per service, separate logins, split view, and a glow plus notification when a reply finishes. Built with Electron.

## Features

- **One tab per service** — starts with Gemini, ChatGPT, Claude and Muse; add any other AI chat via the presets or a custom URL and color.
- **Separate logins** — every service gets its own persistent session partition, so accounts never collide.
- **Split view** — show two services side by side and pick which pane gets keyboard focus.
- **Reply-ready glow and notification** — tabs glow and the window flashes when a background reply looks finished; clicking the notification jumps straight to that tab.
- **Sleep and remove** — sleep a background tab to free memory (session is kept), or remove it and wipe its stored login and site data.
- **Tray icon** — closing the window hides it to the tray; the tray menu switches services or quits.
- **Per-tab navigation** — back, forward, reload, home, zoom, open in default browser, and an external-link guard that opens unknown URLs outside the app while keeping same-site links and OAuth popups in a window.

## Run

Needs Node.js 22.12 or newer.

    npm install
    npm start

## Build

    npm run build:linux   # AppImage and deb, in dist/
    npm run build:win     # run on Windows

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+1` … `Ctrl+9` | Switch to tab 1–9 |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous tab |
| `Ctrl+R` | Reload the focused tab |

## Data

State (services, split layout, notification preference) is stored in `aidock-state.json` under Electron's `userData` directory (`~/.config/ai-dock` on Linux, `%APPDATA%\ai-dock` on Windows). Per-service logins live in Electron session partitions next to it.

## Note

Reply detection is a best guess: a reply counts as finished when page text has grown and then stays still for a few seconds. It can miss replies or fire early.
