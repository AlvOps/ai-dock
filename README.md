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
- **Close, undo, reopen** — close a tab with its ×, a middle click, `Ctrl+W` or the right-click menu, and undo right away or reopen it later from **Add AI session**.
- **Wipe session** — sign out one tab for good, from its right-click menu. See [Closing is not signing out](#closing-is-not-signing-out).
- **Move to another computer** — take your tabs and logins from Linux to Windows or back in one encrypted file. See [Moving to another computer](#moving-to-another-computer).
- **Sleep** — put a background tab to sleep to free memory; its session is kept.
- **Tray icon** — closing the window hides it to the tray; the tray menu switches services or quits.
- **Settings** — the cogwheel (`Ctrl+,`) sets sidebar, top bar and highlight colors, where links open, notifications, tray behavior and automatic sleep for hidden tabs. Drag the sidebar edge to resize it, or far left to collapse it.
- **Per-tab navigation** — back, forward, reload, home, zoom, open in default browser, and links that open in your default browser while sign-in pages stay in the app.
- **Google sign-in** — on Google's sign-in pages the app identifies itself as Electron, because Google rejects a user agent that claims to be plain Chrome.

## Download

Grab an installer or portable build from the **[v1.7.0 release](https://github.com/AlvOps/ai-dock/releases/tag/v1.7.0)**:

| Platform | File | Install |
| --- | --- | --- |
| Windows | `AI-Dock-Setup.exe` | Run the installer. |
| Windows | `AI-Dock-Portable.exe` | Single file, no install. |
| Linux | `AI.Dock-1.7.0.AppImage` | `chmod +x` and run. |
| Debian/Ubuntu | `ai-dock_1.7.0_amd64.deb` | `sudo apt install ./ai-dock_1.7.0_amd64.deb` |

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

## Closing is not signing out

Each tab has its own storage partition for cookies, site data and cache. Closing a tab leaves that partition on disk, and undo or reopen attaches the same one, so the tab comes back signed in.

To sign out, right-click the tab and choose **Wipe session…**. After you confirm, AI Dock deletes everything in that tab's partition and starts the tab again signed out. Other tabs are not affected, even if they use the same service. You can also wipe a session you already closed, from the message shown after closing or from **Add AI session**.

Wiping works on this computer only. To end your sessions on other devices, use the account settings of the service.

## Moving to another computer

1. On the old computer, open **Settings → Export…**, confirm the warning, choose the tabs and set a password of at least 12 characters. AI Dock restarts to copy them. Confirm the second warning to create the `.aidock` file.
2. Take the file to the new computer, for example on a USB stick, and open **Settings → Import…**. The tabs are added next to the ones already there.
3. Delete the file.

**Treat the file like a set of keys.** Anyone who has it and its password can use those accounts without your account password or two-step code. It is always encrypted (AES-256-GCM, with a scrypt key made from your password), and a lost password cannot be recovered.

It is a copy, not a sync. Some sites may ask you to sign in again when they notice a new computer, and signing out on one computer can sign out the other. The new computer needs the same version of AI Dock or a newer one.

## Data

State (services, layout, settings) is stored in `aidock-state.json` under Electron's `userData` directory (`~/.config/ai-dock` on Linux, `%APPDATA%\ai-dock` on Windows). Per-service logins live in Electron session partitions next to it. If the file cannot be read, it is kept as `aidock-state-damaged-….json` and the app starts with the default tabs.

## Note

Reply detection is a best guess: a reply counts as finished when page text has grown and then stays still for a few seconds. It can miss replies or fire early.
