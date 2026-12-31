# AI Dock

Desktop hub for AI web tools: one tab per service, separate logins, split view, and a glow plus notification when a reply finishes. Built with Electron.

![Opening two, then four sessions, resizing the panes, closing and restoring a tab, and changing the theme](docs/demo.gif)

| Two sessions | Four sessions | Colors and settings |
| --- | --- | --- |
| ![Two sessions side by side](docs/two-panes.png) | ![Four sessions in a grid](docs/four-panes.png) | ![Settings with color themes](docs/settings.png) |

<sub>Recorded in AI Dock with sample chat pages.</sub>

## Features

- **One tab per service** — starts with Gemini, ChatGPT, Claude and Muse; add any other AI chat via the presets or a custom URL and color.
- **Separate logins** — every service gets its own persistent session partition, so accounts never collide.
- **Split view** — show two or four services at once and drag the dividers to resize them. Click a pane, then a tab, to choose what it shows.
- **Reply-ready glow and notification** — tabs glow and the window flashes when a background reply looks finished; clicking the notification jumps straight to that tab.
- **Close, undo, reopen** — close a tab with its ×, a middle click, `Ctrl+W` or the right-click menu. Its login is kept, so you can undo right away or reopen it later from **Add AI session**. To sign out for good, choose **Delete login**.
- **Sleep** — put a background tab to sleep to free memory; its session is kept.
- **Tray icon** — closing the window hides it to the tray; the tray menu switches services or quits.
- **Settings** — the cogwheel (`Ctrl+,`) sets sidebar, top bar and highlight colors, where links open, notifications, tray behavior and automatic sleep for hidden tabs. Drag the sidebar edge to resize it, or far left to collapse it.
- **Per-tab navigation** — back, forward, reload, home, zoom, open in default browser, and links that open in your default browser while sign-in pages stay in the app.
- **Google sign-in** — on Google's sign-in pages the app identifies itself as Electron, because Google rejects a user agent that claims to be plain Chrome.

## Download

Grab an installer or portable build from the **[v1.5.0 release](https://github.com/AlvOps/ai-dock/releases/tag/v1.5.0)**:

| Platform | File | Install |
| --- | --- | --- |
| Windows | `AI-Dock-Setup.exe` | Run the installer. |
| Windows | `AI-Dock-Portable.exe` | Single file, no install. |
| Linux | `AI.Dock-1.5.0.AppImage` | `chmod +x` and run. |
| Debian/Ubuntu | `ai-dock_1.5.0_amd64.deb` | `sudo apt install ./ai-dock_1.5.0_amd64.deb` |

Updating keeps your tabs and logins. Starting AI Dock after an update also closes an older version that is still in the tray.

### Arch, CachyOS and other Arch-based systems

Add this at the end of `/etc/pacman.conf` once:

    [alvops]
    SigLevel = Optional TrustAll
    Server = https://github.com/AlvOps/ai-dock/releases/download/pacman

Then install with `sudo pacman -Syu ai-dock`. New versions arrive with your normal system updates. Packages are not signed; `TrustAll` applies to this repo only.

Switching from the AppImage? The Arch and Debian packages turn off its old menu and autostart entries (renamed to `.desktop.old`), so AI Dock always opens the packaged version. Your tabs and logins stay; you can delete the AppImage file.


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
| `Ctrl+W` | Close the focused tab |
| `Ctrl+Shift+T` | Reopen the last closed tab |
| `Ctrl+R` | Reload the focused tab |
| `Ctrl+,` | Open or close settings |

## Data

State (services, layout, settings) is stored in `aidock-state.json` under Electron's `userData` directory (`~/.config/ai-dock` on Linux, `%APPDATA%\ai-dock` on Windows). Per-service logins live in Electron session partitions next to it. If the file cannot be read, it is kept as `aidock-state-damaged-….json` and the app starts with the default tabs.

## Note

Reply detection is a best guess: a reply counts as finished when page text has grown and then stays still for a few seconds. It can miss replies or fire early.
