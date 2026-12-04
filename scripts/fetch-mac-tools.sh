#!/usr/bin/env bash
# Download yt-dlp, ffmpeg and ffprobe for the macOS app bundle.
# Usage: scripts/fetch-mac-tools.sh arm64|amd64
set -euo pipefail
ARCH="${1:?arch: arm64 or amd64}"
OUT="src-tauri/resources/mac"
TMP="$(mktemp -d)"
mkdir -p "$OUT"

# yt-dlp's macOS build is universal.
curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos -o "$OUT/yt-dlp"

# Static ffmpeg builds by Martin Riedl (listed on ffmpeg.org).
for tool in ffmpeg ffprobe; do
  curl -fsSL "https://ffmpeg.martin-riedl.de/redirect/latest/macos/${ARCH}/release/${tool}.zip" -o "$TMP/$tool.zip"
  unzip -oq "$TMP/$tool.zip" -d "$TMP/$tool"
  find "$TMP/$tool" -type f -name "$tool" -exec cp {} "$OUT/$tool" \;
done

chmod 755 "$OUT"/*
# Every executable needs at least an ad-hoc signature to run on Apple Silicon.
for f in "$OUT"/*; do codesign --force --sign - "$f"; done
file "$OUT"/*
"$OUT/ffmpeg" -version | head -1 || true
