# AI Dock

Desktop hub for AI web tools: one tab per service, separate logins, split view, and a glow plus notification when a reply finishes. Built with Electron.

## Features

- **One tab per service** — starts with Gemini, ChatGPT, Claude and Muse; add any other AI chat via the presets or a custom URL and color.
- **Separate logins** — every service gets its own persistent session partition, so accounts never collide.
- **Split view** — show two or four services at once and drag the dividers to resize them. Click a pane, then a tab, to choose what it shows.
- **Reply-ready glow and notification** — tabs glow and the window flashes when a background reply looks finished; clicking the notification jumps straight to that tab.
- **Sleep and remove** — sleep a background tab to free memory (session is kept), or remove it and wipe its stored login and site data.
- **Tray icon** — closing the window hides it to the tray; the tray menu switches services or quits.
- **Settings** — the cogwheel (`Ctrl+,`) sets sidebar, top bar and highlight colors, where links open, notifications, tray behavior and automatic sleep for hidden tabs. Drag the sidebar edge to resize it, or far left to collapse it.
- **Per-tab navigation** — back, forward, reload, home, zoom, open in default browser, and links that open in your default browser while sign-in pages stay in the app.
- **Google sign-in** — on Google's sign-in pages the app identifies itself as Electron, because Google rejects a user agent that claims to be plain Chrome.

## Download

Grab an installer or portable build from the **[v1.4.0 release](https://github.com/AlvOps/ai-dock/releases/tag/v1.4.0)**:

| Platform | File | Install |
| --- | --- | --- |
| Windows | `AI-Dock-Setup.exe` | Run the installer. |
| Windows | `AI-Dock-Portable.exe` | Single file, no install. |
| Linux | `AI.Dock-1.4.0.AppImage` | `chmod +x` and run. |
| Debian/Ubuntu | `ai-dock_1.4.0_amd64.deb` | `sudo apt install ./ai-dock_1.4.0_amd64.deb` |

### Arch, CachyOS and other Arch-based systems

Add this at the end of `/etc/pacman.conf` once:

    [alvops]
    SigLevel = Optional TrustAll
    Server = https://github.com/AlvOps/ai-dock/releases/download/pacman

Then install with `sudo pacman -Syu ai-dock`. New versions arrive with your normal system updates. Packages are not signed; `TrustAll` applies to this repo only.

All builds are produced by GitHub Actions from the tag (see `.github/workflows/release.yml`).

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
| `Ctrl+,` | Open or close settings |

## Data

State (services, layout, settings) is stored in `aidock-state.json` under Electron's `userData` directory (`~/.config/ai-dock` on Linux, `%APPDATA%\ai-dock` on Windows). Per-service logins live in Electron session partitions next to it.

## Note

Reply detection is a best guess: a reply counts as finished when page text has grown and then stays still for a few seconds. It can miss replies or fire early.
