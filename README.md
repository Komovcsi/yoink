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
- **Timestamps in links work.** `?t=1h2m3s` sets the start for you.
- **Convert for editing.** One switch turns AV1 and VP9 into H.264 MP4 that DaVinci Resolve and Premiere open. It uses your GPU when it can: NVIDIA NVENC, AMD AMF, Intel Quick Sync or Apple VideoToolbox.
- **Audio only** in MP3, M4A, Opus, WAV or FLAC.
- **A download queue** with progress, cancel, retry, and open or show the finished file.
- **Updates itself.** New versions are checked on start and installed with one click.
- 1000+ sites: anything yt-dlp supports.

## Install

Get the installer from the [latest release](https://github.com/Komovcsi/yoink/releases/latest).

- **Windows:** the `-setup.exe`. Yoink needs yt-dlp and ffmpeg: click **Install them** in the app, or run `winget install yt-dlp.yt-dlp Gyan.FFmpeg`.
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

Push a tag like `v0.2.0`. GitHub Actions builds Windows and macOS, signs the update files and makes a **draft** release. Publish the draft and every installed copy offers the update.

Update files are signed with the key in the `TAURI_SIGNING_PRIVATE_KEY` repository secret. Keep a backup of that key: without it, existing installs can't receive updates.

## Please be fair

Only download videos you have the right to save, and respect each site's terms and the creators' work.

## License

[MIT](LICENSE)
