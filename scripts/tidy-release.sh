#!/usr/bin/env bash
# Keep a release page down to the files people install, plus latest.json for the updater.
#   - .sig files go: their signatures are already inside latest.json.
#   - The Mac .app.tar.gz files (only the updater uses them) move to the "updates" release,
#     renamed with the version, and latest.json points there.
# Usage: scripts/tidy-release.sh v0.1.5   (needs gh and node; works on draft releases too)
set -euo pipefail
TAG="$1"
REPO="${REPO:-Komovcsi/yoink}"
VER="${TAG#v}"
UPD=updates
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# The release that holds update files. A pre-release, so it never becomes "Latest".
if ! gh release view "$UPD" --repo "$REPO" >/dev/null 2>&1; then
  gh release create "$UPD" --repo "$REPO" --prerelease --title "Update files (not for download)" \
    --notes "These files are used by Yoink's automatic updates. To install Yoink, go to the [latest release](https://github.com/$REPO/releases/latest)." >/dev/null
fi

ASSETS="$(gh release view "$TAG" --repo "$REPO" --json assets -q '.assets[].name')"

# Move the Mac update archives and point latest.json at the new place.
if grep -q '^latest.json$' <<<"$ASSETS"; then
  gh release download "$TAG" --repo "$REPO" -p latest.json -D "$WORK"
  for f in $(grep '\.app\.tar\.gz$' <<<"$ASSETS" || true); do
    new="Yoink_${VER}_${f#Yoink_}"            # Yoink_x64.app.tar.gz -> Yoink_0.1.5_x64.app.tar.gz
    gh release download "$TAG" --repo "$REPO" -p "$f" -D "$WORK"
    mv "$WORK/$f" "$WORK/$new"
    gh release upload "$UPD" "$WORK/$new" --repo "$REPO" --clobber
    node -e '
      const fs = require("fs"), [file, oldName, url] = process.argv.slice(1);
      const j = JSON.parse(fs.readFileSync(file, "utf8"));
      for (const p of Object.values(j.platforms)) if (p.url.endsWith("/" + oldName)) p.url = url;
      fs.writeFileSync(file, JSON.stringify(j, null, 2));
    ' "$WORK/latest.json" "$f" "https://github.com/$REPO/releases/download/$UPD/$new"
    echo "moved $f -> $UPD/$new"
  done
  gh release upload "$TAG" "$WORK/latest.json" --repo "$REPO" --clobber
fi

# Remove what isn't for installing.
for f in $(grep -E '\.sig$|\.app\.tar\.gz$' <<<"$ASSETS" || true); do
  gh release delete-asset "$TAG" "$f" --repo "$REPO" -y >/dev/null
  echo "removed $f"
done
