# Link Interceptor — GNOME Shell Extension
> [IMPORTANT]
> **Attention:** This extension is **FULLY** vibe-coded.
A Quick Settings toggle that intercepts clicked links, copying the URL to the clipboard instead of opening a browser. Feel free to review the code yourself before installing to your system.

## Features

- **Quick Settings toggle** — enable/disable link interception directly from the GNOME top panel
- **Safe restore** — always reverts to your real browser when toggled off or when the extension is disabled
- **Custom icon** — clean symbolic icon, adapts to your shell theme
- **Notifications** — a `Link Interceptor` notification appears whenever a URL is captured, showing the URL
- **Wayland-native** — uses `wl-copy` for clipboard access

## Requirements

- GNOME Shell 45+
- Fedora / any systemd+GNOME distro
- `wl-clipboard` and `libnotify` (auto-installed by `install.sh`)

## Installation

```bash
git clone https://github.com/tazaxer/gnome-link-interceptor.git
cd gnome-link-interceptor
chmod +x install.sh
./install.sh
```

Then open Quick Settings (top-right corner) — you'll see the **Link Interceptor** toggle.

## Uninstall

```bash
./install.sh --uninstall
```

This restores your original browser, removes the desktop entry, icon, and GNOME extension cleanly.

## How it works

1. `install.sh` installs a small bash script (`~/.local/bin/link-catcher`) and a `.desktop` entry that registers it as an HTTP/HTTPS handler.
2. The GNOME Shell extension adds a toggle to Quick Settings.
3. When the toggle is **on**, `xdg-settings` points `x-scheme-handler/http` and `https` at `link-catcher.desktop`.
4. Any URL click runs `link-catcher`, which pipes the URL to `wl-copy` and fires a `notify-send` notification.
5. When toggled **off** (or on extension disable), your original browser is restored from `~/.config/link-catcher/original-browser.txt`.

## Manual Publishing to extensions.gnome.org

1. Go to https://extensions.gnome.org/upload/
2. Pack the extension: `gnome-extensions pack link-interceptor@tazaxer.github.io --out-dir=.`
3. Upload the generated `.shell-extension.zip`
4. Fill in the description, screenshots, and select compatible GNOME Shell versions