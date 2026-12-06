<p align="center"><img src="brand/yoink-mark.svg" width="96" alt="Yoink logo" /></p>

<h1 align="center">Yoink</h1>
<p align="center">Grab any part of any video.</p>

<p align="center">
  <a href="https://github.com/Komovcsi/yoink/releases/latest">Download</a> ·
  <a href="https://komovcsi.github.io/yoink/">Website</a>
</p>

![Yoink on Windows](docs/assets/app-dark.png)

Paste a link, pick where it starts and ends, and Yoink saves just that part. It's a small desktop app for Windows and macOS on top of [yt-dlp](https://github.com/yt-dlp/yt-dlp) and [ffmpeg](https://ffmpeg.org).

## Features

- **Cut before you download.** Drag the handles on the timeline, or press `I` and `O` while the video plays.
- **Several clips from one video.** Press `A` to add the part you picked to a list, pick the next one, and download them all at once.
- **Save a frame.** Press `S` (or click **Save frame**) to save the picture you see as a full-size PNG, in the video's best resolution. Handy for thumbnails.
- **Chapters.** They show on the timeline. Pick one to use it as your clip, or turn every chapter into its own clip.
- **Preview for other sites too.** Twitch VODs, Dailymotion and others play right in the app, not just YouTube.
- **Timestamps in links work.** `?t=1h2m3s` sets the start for you.
- **Output for editing or posting.** H.264 MP4 that DaVinci Resolve and Premiere open, vertical 9:16 for Shorts, Reels and TikTok (with a crop frame on the preview), or a GIF. It uses your GPU when it can: NVIDIA NVENC, AMD AMF, Intel Quick Sync or Apple VideoToolbox.
- **Playlists.** Paste a playlist link, tick the videos you want, download them all.
- **From your browser.** A bookmark button opens the video you're watching in Yoink (`yoink://` link), and Yoink offers links you copy when you switch to it.
- **Notifications and history.** You get a notification when downloads finish, and finished downloads are still listed next time.
- **English and Slovenian.**
- **Skip sponsors.** With SponsorBlock on, sponsor segments are cut from whole videos and shown on the timeline for clips, where one click splits your clip around them.
- **Audio only** in MP3, M4A, Opus, WAV or FLAC.
- **A download queue** with progress, cancel, retry, and open or show the finished file.
- **Updates itself.** New versions are checked on start and installed with one click.
- 1000+ sites: anything yt-dlp supports.

## What's new

See [CHANGELOG.md](CHANGELOG.md).

## Install

Get the installer from the [latest release](https://github.com/Komovcsi/yoink/releases/latest).

- **Windows:** the `-setup.exe`. Yoink needs yt-dlp and ffmpeg: click **Install them** in the app, or run `winget install yt-dlp.yt-dlp Gyan.FFmpeg`.
- **Linux:** the `.AppImage` or `.deb`. Install yt-dlp and ffmpeg with your package manager.
- **macOS:** the `aarch64.dmg` for Apple Silicon (M1 and newer) or the `x64.dmg` for Intel. yt-dlp and ffmpeg are included, nothing else to install. If you already have them (for example from Homebrew), Yoink uses yours.

**macOS:** the app isn't notarized by Apple yet. The first time you open it, go to **System Settings > Privacy & Security** and click **Open Anyway**.

## Build from source

You need [Node.js](https://nodejs.org) and [Rust](https://rustup.rs).

```sh
npm install
npm run dev     # run with hot reload
npm run build   # make an installer in src-tauri/target/release/bundle
```

On macOS, run `bash scripts/fetch-mac-tools.sh arm64` (or `amd64`) first to bundle yt-dlp and ffmpeg.

## Releasing

Push a tag like `v0.2.0`. GitHub Actions builds Windows, macOS and Linux, signs the update files and makes a **draft** release. Publish the draft and every installed copy offers the update.

After the builds, `scripts/tidy-release.sh` trims the draft to the installers and `latest.json`. The Mac update archives move to the `updates` pre-release, and `latest.json` points to them there. Add the new section from `CHANGELOG.md` to the release notes before you publish.

Update files are signed with the key in the `TAURI_SIGNING_PRIVATE_KEY` repository secret. Keep a backup of that key: without it, existing installs can't receive updates.

## Please be fair

Only download videos you have the right to save, and respect each site's terms and the creators' work.

## License

[MIT](LICENSE)

Includes [hls.js](https://github.com/video-dev/hls.js) (Apache-2.0) for previewing HLS streams, and [Fluent UI System Icons](https://github.com/microsoft/fluentui-system-icons) (MIT).
