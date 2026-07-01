#!/bin/bash
set -euo pipefail

UUID="link-interceptor@tazaxer.github.io"
EXTENSION_DIR="$(dirname "$(realpath "$0")")/$UUID"
BIN_DIR="$HOME/.local/bin"
APP_DIR="$HOME/.local/share/applications"
ICON_DIR="$HOME/.local/share/icons/hicolor/scalable/actions"
STATE_DIR="$HOME/.config/link-catcher"
INTERCEPTOR_BIN="$BIN_DIR/link-catcher"
INTERCEPTOR_DESKTOP="$APP_DIR/link-catcher.desktop"
INTERCEPTOR_ICON="$ICON_DIR/link-interceptor-symbolic.svg"

# ──────────────────────────────────────────────────────────
# UNINSTALL
# ──────────────────────────────────────────────────────────
if [[ "${1:-}" == "--uninstall" ]]; then
    echo "Uninstalling Link Interceptor..."

    CURRENT_HANDLER=$(xdg-settings get default-url-scheme-handler http 2>/dev/null || true)
    if [[ "$CURRENT_HANDLER" == "link-catcher.desktop" ]]; then
        if [[ -f "$STATE_DIR/original-browser.txt" ]]; then
            ORIGINAL=$(cat "$STATE_DIR/original-browser.txt")
            echo "Restoring original browser ($ORIGINAL)..."
            xdg-settings set default-url-scheme-handler http  "$ORIGINAL" || true
            xdg-settings set default-url-scheme-handler https "$ORIGINAL" || true
            xdg-settings set default-web-browser           "$ORIGINAL" || true
        else
            echo "Warning: original-browser.txt not found, falling back to firefox.desktop"
            xdg-settings set default-url-scheme-handler http  "firefox.desktop" || true
            xdg-settings set default-url-scheme-handler https "firefox.desktop" || true
        fi
    fi

    echo "Disabling and removing extension..."
    gnome-extensions disable "$UUID" 2>/dev/null || true
    gnome-extensions uninstall "$UUID" 2>/dev/null || true

    echo "Removing script, desktop entry, icon, and state..."
    rm -f "$INTERCEPTOR_BIN"
    rm -f "$INTERCEPTOR_DESKTOP"
    rm -f "$INTERCEPTOR_ICON"
    rm -rf "$STATE_DIR"

    gtk-update-icon-cache -f -t "$HOME/.local/share/icons/hicolor" 2>/dev/null || true
    update-desktop-database "$APP_DIR" || true

    echo "Uninstallation complete."
    exit 0
fi

# ──────────────────────────────────────────────────────────
# INSTALL
# ──────────────────────────────────────────────────────────
echo "Installing Link Interceptor..."

# Check and install dependencies
MISSING_PKGS=()
if ! command -v wl-copy >/dev/null 2>&1; then
    MISSING_PKGS+=("wl-clipboard")
fi
if ! command -v notify-send >/dev/null 2>&1; then
    MISSING_PKGS+=("libnotify")
fi

if [[ ${#MISSING_PKGS[@]} -gt 0 ]]; then
    echo "Installing missing dependencies: ${MISSING_PKGS[*]}..."
    sudo dnf install -y "${MISSING_PKGS[@]}"
fi

# Install custom icon into the user hicolor theme
# GNOME Shell resolves 'link-interceptor-symbolic' from here automatically.
echo "Installing icon..."
mkdir -p "$ICON_DIR"
cp "$EXTENSION_DIR/icons/link-interceptor-symbolic.svg" "$INTERCEPTOR_ICON"
gtk-update-icon-cache -f -t "$HOME/.local/share/icons/hicolor" 2>/dev/null || true

# Write interceptor script
echo "Writing interceptor script..."
mkdir -p "$BIN_DIR"
ICON_PATH="$INTERCEPTOR_ICON"
cat > "$INTERCEPTOR_BIN" << EOF
#!/bin/bash
set -euo pipefail
URL="\${1:-}"
[ -n "\$URL" ] || exit 0
printf '%s' "\$URL" | wl-copy
notify-send "Link Interceptor" "\$URL" \
    --app-name="Link Interceptor" \
    --icon="$ICON_PATH" \
    --urgency=normal
EOF
chmod +x "$INTERCEPTOR_BIN"

# Write desktop entry
echo "Writing desktop entry..."
mkdir -p "$APP_DIR"
cat > "$INTERCEPTOR_DESKTOP" << EOF
[Desktop Entry]
Version=1.0
Name=Link Interceptor
GenericName=Link Clipboard Handler
Comment=Intercepts links and copies them to the clipboard instead of opening a browser
Exec=$HOME/.local/bin/link-catcher %u
Terminal=false
Type=Application
NoDisplay=true
Categories=Network;Utility;
MimeType=x-scheme-handler/http;x-scheme-handler/https;
Icon=link-interceptor-symbolic
StartupNotify=false
EOF

update-desktop-database "$APP_DIR" || true

# Prepare extension metadata (inject real GNOME Shell version)
echo "Preparing extension metadata..."
GNOME_VERSION=$(gnome-shell --version | grep -oP '[0-9]+' | head -1)
if [[ -z "$GNOME_VERSION" ]]; then
    echo "Could not detect GNOME Shell version. Assuming 50."
    GNOME_VERSION="50"
fi

# Restore template placeholder before re-stamping (idempotent on re-runs)
sed -i -E 's/"shell-version": \[.*\]/"shell-version": ["__SHELL_VERSION__"]/' "$EXTENSION_DIR/metadata.json"
sed -i "s/__SHELL_VERSION__/$GNOME_VERSION/" "$EXTENSION_DIR/metadata.json"

# Pack and install extension
echo "Packing and installing extension..."
TMP_DIR=$(mktemp -d)
gnome-extensions pack "$EXTENSION_DIR" --force --out-dir="$TMP_DIR"
gnome-extensions install --force "$TMP_DIR/$UUID.shell-extension.zip"
rm -rf "$TMP_DIR"

# Enable extension
echo "Enabling extension..."
if ! gnome-extensions enable "$UUID"; then
    echo "Note: Extension installed but could not be enabled immediately."
    echo "Log out and back in, then run: gnome-extensions enable $UUID"
else
    echo "Extension enabled successfully."
fi

echo ""
echo "Installation complete!"
echo "Open Quick Settings (top-right panel) to find the Link Interceptor toggle."
