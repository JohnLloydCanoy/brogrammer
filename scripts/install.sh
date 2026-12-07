#!/usr/bin/env sh
set -eu

REPO="JohnLloydCanoy/brogrammer"
VERSION="${BROGRAMMER_VERSION:-latest}"
INSTALL_DIR="${BROGRAMMER_INSTALL_DIR:-$HOME/.local/bin}"
BASE_URL="${BROGRAMMER_BASE_URL:-}"
SKIP_PATH_UPDATE="${BROGRAMMER_SKIP_PATH_UPDATE:-0}"

detect_asset() {
    os="$(uname -s)"
    arch="$(uname -m)"
    case "$os:$arch" in
        Linux:x86_64|Linux:amd64)
            printf '%s\n' "brogrammer-linux-amd64"
            ;;
        Darwin:arm64|Darwin:aarch64)
            printf '%s\n' "brogrammer-macos-arm64"
            ;;
        *)
            printf 'Unsupported platform (%s/%s). Install via Python instead: pipx install brogrammer\n' "$os" "$arch" >&2
            exit 1
            ;;
    esac
}

download_file() {
    url="$1"
    dest="$2"
    if command -v curl >/dev/null 2>&1; then
        curl -fsSL "$url" -o "$dest"
    elif command -v wget >/dev/null 2>&1; then
        wget -qO "$dest" "$url"
    else
        printf 'Error: curl or wget is required to install Brogrammer.\n' >&2
        exit 1
    fi
}

sha256_file() {
    file="$1"
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum "$file" | awk '{print tolower($1)}'
    elif command -v shasum >/dev/null 2>&1; then
        shasum -a 256 "$file" | awk '{print tolower($1)}'
    else
        printf 'Error: sha256sum or shasum is required to verify the download.\n' >&2
        exit 1
    fi
}

ASSET_NAME="$(detect_asset)"

if [ -z "$BASE_URL" ]; then
    if [ "$VERSION" = "latest" ]; then
        BASE_URL="https://github.com/$REPO/releases/latest/download"
    else
        BASE_URL="https://github.com/$REPO/releases/download/$VERSION"
    fi
fi
BASE_URL="${BASE_URL%/}"

TMP_DIR="$(mktemp -d)"
cleanup() {
    rm -rf "$TMP_DIR"
}
trap cleanup EXIT INT TERM

TMP_BIN="$TMP_DIR/$ASSET_NAME"
TMP_SUMS="$TMP_DIR/SHA256SUMS.txt"

printf 'Downloading %s...\n' "$ASSET_NAME"
download_file "$BASE_URL/$ASSET_NAME" "$TMP_BIN"
download_file "$BASE_URL/SHA256SUMS.txt" "$TMP_SUMS"

EXPECTED_HASH="$(awk -v target="$ASSET_NAME" '{
    file = $2
    sub(/^\*/, "", file)
    if (file == target) {
        print tolower($1)
        exit
    }
}' "$TMP_SUMS")"

if [ -z "$EXPECTED_HASH" ]; then
    printf 'Error: SHA256SUMS.txt does not contain an entry for %s.\n' "$ASSET_NAME" >&2
    exit 1
fi

ACTUAL_HASH="$(sha256_file "$TMP_BIN")"
if [ "$ACTUAL_HASH" != "$EXPECTED_HASH" ]; then
    printf 'Error: checksum mismatch for %s (expected %s, got %s).\n' "$ASSET_NAME" "$EXPECTED_HASH" "$ACTUAL_HASH" >&2
    exit 1
fi
printf 'Verified SHA-256 checksum.\n'

mkdir -p "$INSTALL_DIR"
chmod 755 "$TMP_BIN"
mv -f "$TMP_BIN" "$INSTALL_DIR/brogrammer"

if [ "$SKIP_PATH_UPDATE" != "1" ]; then
    case ":${PATH:-}:" in
        *":$INSTALL_DIR:"*)
            ;;
        *)
            SHELL_NAME="$(basename "${SHELL:-sh}")"
            case "$SHELL_NAME" in
                zsh)  RC_FILE="$HOME/.zshrc" ;;
                bash) RC_FILE="$HOME/.bashrc" ;;
                *)    RC_FILE="$HOME/.profile" ;;
            esac
            LINE="export PATH=\"$INSTALL_DIR:\$PATH\""
            if [ ! -f "$RC_FILE" ] || ! grep -Fq "$INSTALL_DIR" "$RC_FILE"; then
                printf '\n# Added by Brogrammer installer\n%s\n' "$LINE" >> "$RC_FILE"
                printf "Added '%s' to %s.\n" "$INSTALL_DIR" "$RC_FILE"
            fi
            ;;
    esac
fi

printf 'Installed Brogrammer to %s/brogrammer\n' "$INSTALL_DIR"
printf "Run 'brogrammer --help' (restart your shell if PATH was just updated).\n"
