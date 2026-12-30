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
- **Google sign-in** — on Google's sign-in pages the app identifies itself as Electron, because Google rejects a user agent that claims to be plain Chrome.

## Download

Grab an installer or portable build from the **[v1.3.0 release](https://github.com/AlvOps/ai-dock/releases/tag/v1.3.0)**:

| Platform | File | Install |
| --- | --- | --- |
| Windows | `AI-Dock-Setup.exe` | Run the installer. |
| Windows | `AI-Dock-Portable.exe` | Single file, no install. |
| Linux | `AI.Dock-1.3.0.AppImage` | `chmod +x` and run. |
| Debian/Ubuntu | `ai-dock_1.3.0_amd64.deb` | `sudo apt install ./ai-dock_1.3.0_amd64.deb` |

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

## Data

State (services, split layout, notification preference) is stored in `aidock-state.json` under Electron's `userData` directory (`~/.config/ai-dock` on Linux, `%APPDATA%\ai-dock` on Windows). Per-service logins live in Electron session partitions next to it.

## Note

Reply detection is a best guess: a reply counts as finished when page text has grown and then stays still for a few seconds. It can miss replies or fire early.
