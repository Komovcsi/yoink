# What's new in Yoink

Downloads are on the [releases page](https://github.com/Komovcsi/yoink/releases/latest). Yoink checks for updates when it starts and installs them with one click.

## 0.1.5

- **Save a frame.** Press **S** (or click **Save frame** under the player) to save the picture you're looking at as a PNG. It's taken from the best version of the video, so a 4K video gives you a 4K picture, not a copy of the small preview. Handy for thumbnails and stills.
- **Tidier downloads page.** Each release now lists only the files you install. The update files live elsewhere.

## 0.1.4

- **Playlists.** Paste a playlist link and pick the videos you want, or select all. Each video has a **Cut** button that opens it for trimming. When a YouTube link has `&list=` in it, you can open the whole playlist.
- **Browser button.** Drag "Yoink it" from the [website](https://komovcsi.github.io/yoink/#browser) to your bookmarks bar. Clicking it on a video page opens that video in Yoink. On YouTube and Twitch it starts where you paused. This uses `yoink://` links, which the installer registers.
- **Copied links.** When you switch to Yoink, it offers to load a video link you just copied. You can turn this off in Settings.
- **Download history.** Finished downloads stay in the list after you restart.
- **Notifications.** You get a system notification when all downloads are done and Yoink isn't the active window.
- **Download settings.** Choose how many downloads run at once (1–4) and set a speed limit per download.
- **Slovenian.** The app follows your system language, or you can pick one in Settings.
- **Linux.** You can now download Yoink as an AppImage or a `.deb`. Install yt-dlp and ffmpeg with your package manager.

## 0.1.3

- **Several clips from one video.** Mark a part, press **A** (or click **Add clip**), then mark the next one. All clips download in one go, and each is shown on the timeline.
- **Chapters.** Chapters are marked on the timeline, and the current chapter's name shows next to the time. You can pick a chapter as your selection, or turn every chapter into its own clip, named after the chapter.
- **Preview for other sites.** Twitch VODs, Dailymotion and other sites now play inside the app, not just YouTube.
- **New output formats.**
  - **Vertical 9:16** (1080×1920) for Shorts, Reels and TikTok. The preview shows the crop frame, and you can choose left, center or right.
  - **GIF** at 320, 480 or 720 px wide.
- **Skip sponsors (SponsorBlock, YouTube only).** Sponsor segments are cut out of whole-video downloads. For clips, they're shown in green on the timeline, and **Skip sponsor parts** splits your clip around them.
- **Download queue.** Two downloads run at once and the rest wait their turn. Queued items can be cancelled.

## 0.1.2

- **Mac:** yt-dlp and ffmpeg now come inside the app, so there's nothing extra to install. This includes Intel Macs, where Homebrew no longer works.
- **Fix:** "Check for updates" now says "You're on the latest version" instead of showing an error.

## 0.1.1

- First public release for Windows and macOS (Apple Silicon and Intel).
- Yoink checks for updates on start and installs them with one click.
- **Convert for editing:** turns AV1/VP9 video into H.264 MP4 that DaVinci Resolve and Premiere can open, using your GPU when it can.
