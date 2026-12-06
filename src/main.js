// Yoink UI. Talks to the Rust side through window.__TAURI__.
const T = window.__TAURI__;
const invoke = (cmd, args) => T.core.invoke(cmd, args);
const $ = (id) => document.getElementById(id);
const IS_MAC = /Mac/i.test(navigator.platform);
if (IS_MAC) document.querySelectorAll("kbd").forEach((k) => { if (k.textContent === "Ctrl") k.textContent = "⌘"; });

// Mica only exists on Windows 11 (NT build 22000+). Elsewhere, paint a solid background.
(async () => {
  let win11 = false;
  try { const v = await navigator.userAgentData.getHighEntropyValues(["platformVersion"]); win11 = parseInt(v.platformVersion) >= 13; } catch {}
  if (!win11) document.documentElement.classList.add("no-mica");
})();

/* ---------- settings (local, per machine) ---------- */
const KEY = "yoink.settings.v1";
const defaults = {
  folder: "", tpl: "%(title)s", mode: "av", height: "best", codec: "any", container: "mp4",
  afmt: "mp3", cut: "fast", preroll: 0, embedMeta: true, embedThumb: false, embedChapters: false,
  subs: false, subLangs: "en.*,sl", autoSubs: false, cookies: "", ytdlpPath: "", ffmpegPath: "", extraArgs: "",
  post: "none", encoder: "", convQ: "high", keepOrig: false, crop: "center", gifW: "480", sponsor: false,
  parallel: "2", rate: "", clipWatch: true, notify: true, lang: "auto",
};
let S = { ...defaults };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
  S = { ...defaults, ...saved };
  if (saved.convert && !saved.post) S.post = "h264"; // 0.1.x had a single "Convert for editing" switch
  delete S.convert;
} catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };

/* ---------- time helpers ---------- */
// "27472", "27472.5", "7:37:52", "37:52", "1h2m3s", "2m", "90s" -> seconds (NaN if invalid)
function parseTime(str) {
  if (str == null) return NaN;
  const s = String(str).trim().toLowerCase();
  if (!s) return NaN;
  if (/^\d+(\.\d+)?s?$/.test(s)) return parseFloat(s);
  if (/^\d+(:\d{1,2}){1,2}(\.\d+)?$/.test(s)) return s.split(":").reduce((acc, p) => acc * 60 + parseFloat(p), 0);
  const m = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/);
  if (m && (m[1] || m[2] || m[3])) return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
  return NaN;
}
function fmt(sec, withFrac = true) {
  if (sec == null || isNaN(sec)) return "";
  const neg = sec < 0; sec = Math.abs(sec);
  let whole = Math.floor(sec), frac = Math.round((sec - whole) * 10);
  if (frac === 10) { whole += 1; frac = 0; }
  const h = Math.floor(whole / 3600), m = Math.floor((whole % 3600) / 60), s = whole % 60;
  const core = h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  return (neg ? "-" : "") + core + (withFrac && frac ? "." + frac : "");
}
const fileTime = (sec) => fmt(sec).replace(/:/g, ".");
const round1 = (x) => Math.round(x * 10) / 10;

// Read the start time from a link: ?t=27472, &t=1h2m3s, ?start=, #t=
function linkStart(url) {
  try {
    const u = new URL(url.trim());
    const raw = u.searchParams.get("t") ?? u.searchParams.get("start") ?? new URLSearchParams(u.hash.slice(1)).get("t");
    const v = parseTime(raw);
    return isNaN(v) ? null : v;
  } catch { return null; }
}

/* ---------- state ---------- */
let info = null;          // probe result
let duration = null;      // seconds or null
let start = null, end = null;
let player = null, playerReady = false;
let clips = [];           // [{ s, e, name }] parts queued up for one download
let sponsorSegs = [];     // [[s, e]] from SponsorBlock, for the timeline
let ytApi = null;

/* ---------- toast ---------- */
let toastTimer;
function toast(msg, err = false) {
  const t = $("toast"); t.innerHTML = icon(err ? "error" : "info"); t.append(window.t(msg)); t.className = "toast show" + (err ? " err" : "");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = "toast"), err ? 6000 : 2500);
}

/* ---------- YouTube player ---------- */
function loadYtApi() {
  if (ytApi) return ytApi;
  ytApi = new Promise((resolve) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    const s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api"; document.head.appendChild(s);
  });
  return ytApi;
}
async function showPlayer(videoId, at) {
  playerReady = false;
  $("thumb").classList.add("hidden");
  if (player) { try { player.destroy(); } catch {} player = null; }
  const wrap = document.querySelector(".player-wrap");
  if (!$("player")) { const d = document.createElement("div"); d.id = "player"; wrap.prepend(d); }
  const YT = await loadYtApi();
  player = new YT.Player("player", {
    videoId,
    playerVars: { start: Math.floor(at || 0), rel: 0, modestbranding: 1, playsinline: 1, origin: location.origin },
    events: {
      onReady: () => { playerReady = true; if (at) player.seekTo(at, true); player.pauseVideo?.(); },
      onError: (e) => { toast(`YouTube player error ${e.data}. You can still type times by hand.`, true); showThumb(); },
    },
  });
}
// Sites without an embeddable player: play the stream yt-dlp found in a <video> (HLS through hls.js).
// It behaves like the YouTube player object so the rest of the app doesn't care which one it is.
function showVideo(pv, at) {
  playerReady = false;
  $("thumb").classList.add("hidden");
  if (player) { try { player.destroy(); } catch {} player = null; }
  $("player")?.remove();
  const v = document.createElement("video");
  v.id = "player"; v.playsInline = true; v.preload = "auto";
  document.querySelector(".player-wrap").prepend(v);
  let hls = null, failed = false;
  const fail = () => {
    if (failed) return; failed = true;
    toast("This site's video can't be previewed here. You can still type the times by hand.", true);
    showThumb();
  };
  if (pv.kind === "hls" && !v.canPlayType("application/vnd.apple.mpegurl")) {
    if (!window.Hls?.isSupported()) return fail();
    // Fetch through the app (yproxy), since most video CDNs don't allow cross-origin requests.
    hls = new Hls({ maxBufferLength: 20, xhrSetup: (xhr, url) => xhr.open("GET", T.core.convertFileSrc(url, "yproxy"), true) });
    hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) fail(); });
    hls.loadSource(pv.url); hls.attachMedia(v);
  } else v.src = pv.url;
  v.addEventListener("error", fail);
  v.addEventListener("loadedmetadata", () => {
    if (failed) return;
    playerReady = true;
    if (at) v.currentTime = at;
    paintCrop();
    if (!duration && isFinite(v.duration)) { duration = v.duration; $("durLabel").textContent = fmt(duration, false); syncTimes(); }
  }, { once: true });
  v.addEventListener("click", togglePlay);
  player = {
    getCurrentTime: () => v.currentTime,
    seekTo: (t) => { v.currentTime = t; },
    getPlayerState: () => (v.paused ? 2 : 1),
    playVideo: () => v.play().catch(() => {}),
    pauseVideo: () => v.pause(),
    destroy: () => { hls?.destroy(); v.removeAttribute("src"); v.load(); v.remove(); },
  };
}
function showThumb() {
  if (player) { try { player.destroy(); } catch {} player = null; }
  if (!$("player")) { const d = document.createElement("div"); d.id = "player"; document.querySelector(".player-wrap").prepend(d); }
  playerReady = false;
  if (info?.thumbnail) { $("thumb").src = info.thumbnail; $("thumb").classList.remove("hidden"); }
}
const now = () => (playerReady && player?.getCurrentTime ? player.getCurrentTime() : null);
function seek(sec) {
  if (!playerReady) return;
  sec = Math.max(0, duration ? Math.min(sec, duration) : sec);
  player.seekTo(sec, true);
  updateHead(sec);
}

/* ---------- load a link ---------- */
async function load(url) {
  url = url.trim();
  if (!url) return;
  $("url").value = url;
  $("fetchBtn").disabled = true; $("fetchBtn").textContent = t("Loading…");
  try {
    info = await invoke("probe", { url, ytdlp: S.ytdlpPath || null, extra: cookieArgs() });
  } catch (e) {
    toast(String(e).split("\n").pop() || "Could not load this link.", true);
    $("fetchBtn").disabled = false; $("fetchBtn").textContent = t("Load");
    return;
  }
  $("fetchBtn").disabled = false; $("fetchBtn").textContent = t("Load");
  info.url = url;
  lastClip = url;
  if (info.playlist) return showPlaylist();
  duration = typeof info.duration === "number" ? info.duration : null;

  $("empty").classList.add("hidden"); $("listPane").classList.add("hidden"); $("videoPane").classList.remove("hidden");
  // A video opened from a YouTube playlist link: offer the whole list too.
  const list = (() => { try { return new URL(url).searchParams.get("list"); } catch { return null; } })();
  $("openList").classList.toggle("hidden", !(list && isYouTube()));
  $("openList").onclick = () => load(`https://www.youtube.com/playlist?list=${encodeURIComponent(list)}`);
  $("title").textContent = info.title || url;
  $("sub").textContent = [info.uploader, info.extractor, duration ? fmt(duration, false) : null].filter(Boolean).join(" · ");
  $("durLabel").textContent = duration ? fmt(duration, false) : "—";
  const badge = $("liveBadge");
  const ls = info.live_status;
  badge.className = "badge" + (ls === "is_live" ? " live" : "");
  badge.textContent = t(ls === "is_live" ? "LIVE NOW" : ls === "was_live" ? "Past livestream" : ls === "post_live" ? "Stream just ended (processing)" : "");
  if (!badge.textContent) badge.classList.add("hidden");
  if (ls === "is_live") toast("This stream is still live. Cutting parts works best after it ends.", true);
  if (ls === "post_live") toast("YouTube is still processing this stream; only recent parts may be available.", true);

  fillQualities();

  // start time from the link (minus "start earlier" offset)
  const lt = linkStart(url);
  start = lt != null ? Math.max(0, lt - (+S.preroll || 0)) : null;
  end = null;
  $("useSection").checked = start != null;
  syncTimes();

  clips = []; sponsorSegs = [];
  renderClips(); paintChapters(); loadSponsor(); paintCrop();
  if (isYouTube() && info.id) showPlayer(info.id, start || 0);
  else if (info.preview?.url) showVideo(info.preview, start || 0);
  else showThumb();
  $("downloadBtn").disabled = false;
  updatePreview();
}

/* ---------- playlists ---------- */
function showPlaylist() {
  if (player) { try { player.destroy(); } catch {} player = null; playerReady = false; }
  duration = null; clips = []; start = null; end = null;
  for (const e of info.entries) e.on = true;
  $("empty").classList.add("hidden"); $("videoPane").classList.add("hidden"); $("listPane").classList.remove("hidden");
  $("listTitle").textContent = info.title || t("Playlist");
  $("listSub").textContent = [info.uploader, info.extractor, t(`${info.entries.length} videos`)].filter(Boolean).join(" · ");
  const box = $("listItems"); box.innerHTML = "";
  info.entries.forEach((e) => {
    const row = document.createElement("label"); row.className = "pitem";
    row.innerHTML = `<input type="checkbox" checked /><img alt="" loading="lazy" /><span class="pt"></span><span class="muted mono"></span><button class="subtle small-btn" title="Open this video to cut a part of it">${icon("cut")}Cut</button>`;
    tDom(row);
    const [cb, img, tt, d, cut] = row.children;
    if (e.thumbnail) img.src = e.thumbnail;
    tt.textContent = e.title || e.url; tt.title = e.title || "";
    d.textContent = e.duration ? fmt(e.duration, false) : "";
    cb.onchange = () => { e.on = cb.checked; row.classList.toggle("off", !e.on); paintList(); };
    cut.onclick = (ev) => { ev.preventDefault(); load(e.url); };
    box.append(row);
  });
  $("listAll").checked = true;
  fillQualities();
  paintList();
  $("downloadBtn").disabled = false;
}
function paintList() {
  const n = info.entries.filter((e) => e.on).length;
  $("listAll").checked = n === info.entries.length;
  $("listAll").indeterminate = n > 0 && n < info.entries.length;
  $("listCount").textContent = t(`${n} of ${info.entries.length} selected`);
  updatePreview();
}
$("listAll").addEventListener("change", () => {
  const on = $("listAll").checked;
  $("listItems").querySelectorAll(".pitem").forEach((row, i) => { info.entries[i].on = on; row.firstElementChild.checked = on; row.classList.toggle("off", !on); });
  paintList();
});

function fillQualities() {
  const sel = $("quality");
  const best = {};
  // A playlist has no format list yet: offer the usual sizes, yt-dlp takes the closest one at or below.
  if (info.playlist) for (const h of [2160, 1440, 1080, 720, 480]) best[h] = 30;
  for (const f of info.formats || []) {
    if (!f.height || f.vcodec === "none") continue;
    best[f.height] = Math.max(best[f.height] || 0, f.fps || 0);
  }
  const hs = Object.keys(best).map(Number).sort((a, b) => b - a);
  const name = (h) => (h >= 2160 ? " (4K)" : h >= 1440 ? " (2K)" : h >= 1080 ? " (Full HD)" : h >= 720 ? " (HD)" : "");
  sel.innerHTML = `<option value="best">${t(hs[0] ? `Best (${hs[0]}p)` : "Best available")}</option>` +
    hs.map((h) => `<option value="${h}">${h}p${best[h] > 30 ? Math.round(best[h]) : ""}${name(h)}</option>`).join("");
  if (S.height !== "best") {
    const pick = hs.find((h) => h <= +S.height);
    sel.value = pick ? String(pick) : "best";
  } else sel.value = "best";
}

/* ---------- start / end ---------- */
function syncTimes() {
  $("start").value = start != null ? fmt(start) : "";
  $("end").value = end != null ? fmt(end) : "";
  $("startSec").textContent = start != null ? `${round1(start)} s` : "";
  $("endSec").textContent = end != null ? `${round1(end)} s` : "";
  const s = start ?? 0, e = end ?? duration;
  let txt = "whole video";
  if ($("useSection").checked) {
    if (e != null && e <= s) txt = "end is before start";
    else txt = e != null ? fmt(e - s) : `${fmt(s)} → end`;
  }
  $("clipLen").textContent = t(txt);
  drawTimeline();
  updatePreview();
}
function setStart(v) {
  if (v == null || isNaN(v)) { start = null; } else { start = Math.max(0, round1(v)); if (duration) start = Math.min(start, duration); }
  if (start != null && end != null && end <= start) end = null;
  $("useSection").checked = start != null || end != null;
  syncTimes();
}
function setEnd(v) {
  if (v == null || isNaN(v)) { end = null; } else { end = Math.max(0, round1(v)); if (duration) end = Math.min(end, duration); }
  $("useSection").checked = start != null || end != null;
  syncTimes();
  if (end != null && start != null && end <= start) toast("End is before start.", true);
}

/* ---------- timeline ---------- */
const pct = (sec) => (duration ? (100 * Math.max(0, Math.min(sec, duration))) / duration : 0);
function drawTimeline() {
  const on = duration && $("useSection").checked;
  const s = start ?? 0, e = end ?? duration ?? 0;
  $("tlRange").style.left = pct(s) + "%";
  $("tlRange").style.width = Math.max(0, pct(e) - pct(s)) + "%";
  $("tlStart").style.left = pct(s) + "%";
  $("tlEnd").style.left = pct(e) + "%";
  for (const id of ["tlRange", "tlStart", "tlEnd"]) $(id).classList.toggle("hidden", !on);
  drawMarks();
}
// Chapter ticks, clips already in the list and sponsor segments.
function drawMarks() {
  const box = $("tlMarks"); box.innerHTML = "";
  if (!duration) return;
  const add = (cls, l, w) => { const d = document.createElement("div"); d.className = cls; d.style.left = l + "%"; if (w != null) d.style.width = w + "%"; box.append(d); };
  for (const c of chapters()) if (c.start_time > 0) add("tl-tick", pct(c.start_time));
  for (const c of clips) add("tl-clip", pct(c.s), pct(c.e ?? duration) - pct(c.s));
  if (S.sponsor) for (const [a, b] of sponsorSegs) add("tl-sb", pct(a), pct(b) - pct(a));
  paintSkipSponsor();
}
// The selection minus sponsor segments, as separate parts (anything under a second is dropped).
function sponsorFree(sec) {
  if (!S.sponsor || !sec) return null;
  const e0 = sec.e ?? duration;
  if (e0 == null) return null;
  const hits = sponsorSegs.filter(([a, b]) => b > sec.s && a < e0).sort((x, y) => x[0] - y[0]);
  if (!hits.length) return null;
  const parts = []; let cur = sec.s;
  for (const [a, b] of hits) { if (a - cur >= 1) parts.push({ s: round1(cur), e: round1(a) }); cur = Math.max(cur, b); }
  if (e0 - cur >= 1) parts.push({ s: round1(cur), e: sec.e == null ? null : round1(e0) });
  return parts;
}
function paintSkipSponsor() { $("skipSponsor").classList.toggle("hidden", !sponsorFree(section())); }
$("skipSponsor").onclick = () => {
  const sec = section(), parts = sponsorFree(sec);
  if (!parts) return;
  const name = selName(sec);
  parts.forEach((p, i) => pushClip(p, name ? `${name} (${i + 1})` : ""));
  start = null; end = null; $("useSection").checked = false;
  syncTimes(); renderClips();
  toast(parts.length ? `Split into ${parts.length} clip${parts.length > 1 ? "s" : ""} without the sponsor parts.` : "That part is all sponsor.");
};
function updateHead(t) {
  t = t ?? now();
  if (t == null) return;
  $("tlHead").style.left = pct(t) + "%";
  const ch = chapters().find((c) => t >= c.start_time && t < c.end_time);
  $("nowLabel").textContent = window.t("now " + fmt(t)) + (ch?.title ? " · " + ch.title : "");
}
setInterval(() => {
  updateHead();
  const playing = playerReady && player?.getPlayerState?.() === 1;
  $("playIco").innerHTML = ICONS[playing ? "pause" : "play"];
}, 200);

function timeAt(ev) {
  const r = $("timeline").getBoundingClientRect();
  return duration ? Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * duration : null;
}
let drag = null;
$("timeline").addEventListener("pointerdown", (ev) => {
  if (!duration) return;
  if (ev.target.id === "tlStart" || ev.target.id === "tlEnd") {
    drag = ev.target.id; $("timeline").setPointerCapture(ev.pointerId);
  } else {
    const t = timeAt(ev); seek(t); updateHead(t);
  }
});
$("timeline").addEventListener("pointermove", (ev) => {
  if (!drag) return;
  const t = Math.round(timeAt(ev));
  if (drag === "tlStart") { start = Math.min(t, (end ?? duration) - 1); }
  else { end = Math.max(t, (start ?? 0) + 1); }
  syncTimes();
});
$("timeline").addEventListener("pointerup", () => {
  if (drag) seek(drag === "tlStart" ? start ?? 0 : end ?? duration);
  drag = null;
});

/* ---------- download args ---------- */
function splitArgs(s) {
  const out = []; const re = /"([^"]*)"|'([^']*)'|(\S+)/g; let m;
  while ((m = re.exec(s || ""))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}
function cookieArgs() { return S.cookies ? ["--cookies-from-browser", S.cookies] : []; }
function section() {
  if (!$("useSection").checked || (start == null && end == null)) return null;
  const s = start ?? 0, e = end ?? null;
  if (e != null && e <= s) return null;
  return { s, e };
}
// "%" starts a yt-dlp template field, and Windows won't take these in file names.
const safeName = (x) => String(x).replace(/[<>:"/\\|?*\x00-\x1f]/g, "").replace(/%/g, "%%").trim().slice(0, 80);
function buildArgs(sec = section(), name = "", url = info?.url) {
  const a = [
    "--newline", "--progress", "--no-playlist", "--no-update", "--color", "never", "--no-mtime",
    "--progress-template", "download:[PROG] %(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s",
    "-O", "after_move:[FILE] %(filepath)s",
  ];
  const label = (name ? " - " + safeName(name) : "") + (sec ? ` [${fileTime(sec.s)}-${sec.e != null ? fileTime(sec.e) : "end"}]` : "");
  a.push("-P", S.folder || ".", "-o", (S.tpl || "%(title)s") + label + ".%(ext)s");

  const h = $("quality").value;
  // Always rank resolution before audio codec, or "best" can pick a 360p combined file.
  const res = h === "best" ? "res" : `res:${h}`;
  let container = S.container;
  const conv = converting();
  if (S.mode === "a") {
    a.push("-f", "ba/b", "-x", "--audio-format", S.afmt, "--audio-quality", "0");
  } else {
    let sort;
    // GIFs don't need more than 720p to start from.
    if (conv) { sort = [S.post === "gif" && (h === "best" || +h > 720) ? "res:720" : res]; container = "mkv"; }
    else if (S.codec === "h264") { sort = ["vcodec:h264", res, "acodec:aac"]; if (container === "webm") container = "mp4"; }
    else sort = [res, container === "mp4" ? "ext:mp4:m4a" : ""];
    sort = sort.filter(Boolean).join(",");
    if (S.mode === "v") a.push("-f", "bv*/b", "--remux-video", container);
    else a.push("-f", "bv*+ba/b", "--merge-output-format", container);
    if (sort) a.push("-S", sort);
  }
  if (sec) {
    a.push("--download-sections", `*${sec.s}-${sec.e ?? "inf"}`);
    a.push("--downloader-args", "ffmpeg:-stats -stats_period 1");
    if (S.cut === "exact") a.push("--force-keyframes-at-cuts");
  }
  // yt-dlp's SponsorBlock cut works on whole-video times, so with a section it cuts the wrong part.
  // For sections the timeline shows the segments and "Skip sponsor parts" splits around them.
  if (S.sponsor && isYouTube() && !sec) a.push("--sponsorblock-remove", "sponsor,selfpromo,interaction");
  if (S.embedMeta) a.push("--embed-metadata");
  if (S.embedThumb && !(S.mode !== "a" && container === "webm") && S.afmt !== "wav") a.push("--embed-thumbnail");
  if (S.embedChapters && S.mode !== "a") a.push("--embed-chapters");
  if (S.subs && S.mode !== "a") {
    a.push("--embed-subs", "--sub-langs", S.subLangs || "en.*");
    if (S.autoSubs) a.push("--write-auto-subs");
  }
  a.push(...cookieArgs());
  if (+S.rate > 0) a.push("--limit-rate", `${+S.rate}M`);
  if (S.ffmpegPath) a.push("--ffmpeg-location", S.ffmpegPath);
  a.push(...splitArgs(S.extraArgs));
  a.push("--", url || $("url").value.trim());
  return { args: a, sec };
}
const converting = () => S.post !== "none" && S.mode !== "a";
const isYouTube = () => /youtube/i.test(info?.extractor || "");

/* ---------- convert for editing (ffmpeg, after the download) ---------- */
const ENC_NAMES = { libx264: "CPU (x264)", h264_nvenc: "NVIDIA (NVENC)", h264_amf: "AMD (AMF)", h264_qsv: "Intel (Quick Sync)", h264_videotoolbox: "Apple (VideoToolbox)" };
function encArgs(enc, q) {
  const v = { max: 14, high: 18, small: 23 }[q] ?? 18;
  switch (enc) {
    case "h264_nvenc": return ["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-cq", String(v + 1), "-b:v", "0", "-pix_fmt", "yuv420p"];
    case "h264_amf": return ["-c:v", "h264_amf", "-quality", "quality", "-rc", "cqp", "-qp_i", String(v), "-qp_p", String(v + 2), "-qp_b", String(v + 4), "-pix_fmt", "yuv420p"];
    case "h264_videotoolbox": return ["-c:v", "h264_videotoolbox", "-q:v", String({ max: 80, high: 65, small: 50 }[q] ?? 65), "-pix_fmt", "yuv420p"];
    case "h264_qsv": return ["-c:v", "h264_qsv", "-preset", "slower", "-global_quality", String(v + 2), "-pix_fmt", "nv12"];
    default: return ["-c:v", "libx264", "-preset", "medium", "-crf", String(v), "-pix_fmt", "yuv420p"];
  }
}
const POST_HINT = {
  none: "",
  h264: "Opens in DaVinci and Premiere",
  vertical: "For Shorts, Reels, TikTok",
  gif: "15 fps, no sound",
};
function postTarget(src, post) {
  const base = src.replace(/\.[^.\\/]+$/, "");
  if (post === "gif") return base + ".gif";
  if (post === "vertical") return base + " (9x16).mp4";
  return /\.mp4$/i.test(src) ? base + " (H.264).mp4" : base + ".mp4";
}
function postArgs(job) {
  if (job.post === "gif") {
    return ["-map", "0:v:0", "-an", "-loop", "0", "-vf",
      `fps=15,scale=${job.gifW}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`];
  }
  const vf = [];
  if (job.post === "vertical") {
    // Cut a 9:16 window out of the frame (works for any source shape), then size it for phones.
    const x = { left: "0", center: "(iw-ow)/2", right: "iw-ow" }[job.crop] || "(iw-ow)/2";
    vf.push("-vf", `crop=w=min(iw\\,ih*9/16):h=min(ih\\,iw*16/9):x=${x}:y=(ih-oh)/2,scale=1080:1920:flags=lanczos,setsar=1`);
  }
  return ["-map", "0:v:0", "-map", "0:a:0?", ...vf, ...encArgs(job.enc, job.q), "-c:a", "aac", "-b:a", "320k", "-movflags", "+faststart"];
}
async function startConvert(job) {
  job.phase = "convert"; job.src = job.file; job.out = postTarget(job.file, job.post);
  job.pct = 0; job.status = { gif: "Making GIF…", vertical: "Cropping to 9:16…" }[job.post] || "Converting for editing…"; updateJob(job);
  const args = ["-hide_banner", "-y", "-nostats", "-progress", "pipe:1", "-i", job.src, ...postArgs(job), job.out];
  job.log.push("ffmpeg " + args.join(" "));
  try { await invoke("start_convert", { id: job.id, ffmpeg: S.ffmpegPath || null, args }); }
  catch (e) { job.state = "failed"; job.err = String(e); updateJob(job); }
}
async function loadEncoders() {
  let list = ["libx264"];
  try { list = await invoke("list_encoders", { ffmpeg: S.ffmpegPath || null }); } catch {}
  const sel = $("encoder");
  // Hardware first: much faster than the CPU for 4K.
  const order = ["h264_nvenc", "h264_amf", "h264_qsv", "h264_videotoolbox", "libx264"].filter((e) => list.includes(e));
  sel.innerHTML = order.map((e) => `<option value="${e}">${ENC_NAMES[e]}</option>`).join("");
  if (!order.includes(S.encoder)) { S.encoder = order[0]; save(); }
  sel.value = S.encoder;
}
function paintConvert() {
  const conv = converting(), p = S.post;
  $("editOpts").classList.toggle("hidden", S.mode === "a");
  $("convOpts").classList.toggle("hidden", p === "none");
  $("cropRow").classList.toggle("hidden", p !== "vertical");
  $("gifRow").classList.toggle("hidden", p !== "gif");
  $("encRow").classList.toggle("hidden", p === "gif");
  $("convQRow").classList.toggle("hidden", p === "gif");
  $("postHint").textContent = t(POST_HINT[p] || "");
  paintCrop();
  $("codecRow").classList.toggle("hidden", conv);
  $("containerRow").classList.toggle("hidden", conv);
}

// Show the 9:16 window on the preview so you can see what stays in the frame.
// Placed over the picture itself, not the player box, since the video can be letterboxed.
function paintCrop() {
  const box = $("cropBox");
  const on = info && S.mode !== "a" && S.post === "vertical";
  box.classList.toggle("hidden", !on);
  if (!on) return;
  const wrap = document.querySelector(".player-wrap"), W = wrap.clientWidth, H = wrap.clientHeight;
  const v = $("player");
  const ar = v?.videoWidth ? v.videoWidth / v.videoHeight : 16 / 9;
  const cw = Math.min(W, H * ar), ch = Math.min(H, W / ar);
  const bw = Math.min(cw, (ch * 9) / 16);
  const x0 = (W - cw) / 2;
  const x = x0 + { left: 0, center: (cw - bw) / 2, right: cw - bw }[S.crop ?? "center"];
  Object.assign(box.style, { left: x + "px", top: (H - ch) / 2 + "px", width: bw + "px", height: ch + "px" });
}
new ResizeObserver(() => paintCrop()).observe(document.querySelector(".player-wrap"));

/* ---------- chapters ---------- */
const chapters = () => (info?.chapters || []).filter((c) => c.end_time > c.start_time);
function paintChapters() {
  const ch = chapters(), sel = $("chapterSel");
  sel.classList.toggle("hidden", !ch.length);
  sel.innerHTML = "";
  sel.append(new Option(t(`Chapters (${ch.length})…`), ""));
  ch.forEach((c, i) => sel.append(new Option(`${fmt(c.start_time, false)}  ${c.title || t("Chapter " + (i + 1))}`, String(i))));
  if (ch.length > 1) sel.append(new Option(t("Every chapter as its own clip"), "all"));
  sel.value = "";
}
$("chapterSel").addEventListener("change", () => {
  const v = $("chapterSel").value, ch = chapters();
  $("chapterSel").value = "";
  if (v === "all") {
    for (const c of ch) pushClip({ s: round1(c.start_time), e: round1(c.end_time) }, c.title || "");
    renderClips(); toast(`Added ${ch.length} chapters as clips.`);
  } else if (v !== "") {
    const c = ch[+v];
    start = round1(c.start_time); end = round1(c.end_time); $("useSection").checked = true;
    syncTimes(); seek(start);
    $("chapterSel").dataset.name = c.title || "";
  }
});

/* ---------- clip list ---------- */
const sameClip = (a, b) => a.s === b.s && (a.e ?? null) === (b.e ?? null);
function pushClip(sec, name) {
  if (clips.some((c) => sameClip(c, sec))) return false;
  clips.push({ s: sec.s, e: sec.e ?? null, name: name || "" });
  clips.sort((a, b) => a.s - b.s);
  return true;
}
// Name of the chapter the selection was picked from, if it still matches.
function selName(sec) {
  const n = $("chapterSel").dataset.name;
  return n && chapters().some((c) => round1(c.start_time) === sec.s && round1(c.end_time) === sec.e) ? n : "";
}
function addClip() {
  const sec = section();
  if (!sec) return toast("Set a start or an end first.", true);
  if (!pushClip(sec, selName(sec))) return toast("That part is already in the list.");
  start = null; end = null; $("useSection").checked = false;
  syncTimes(); renderClips();
}
function renderClips() {
  const list = $("clipList");
  list.classList.toggle("hidden", !clips.length);
  list.innerHTML = "";
  clips.forEach((c, i) => {
    const row = document.createElement("div"); row.className = "clip";
    const len = (c.e ?? duration ?? 0) - c.s;
    row.innerHTML = `<span class="n"></span><span class="mono"></span><span class="mono muted"></span><span class="ct"></span>
      <span class="acts"><button class="subtle icon" title="Play from here">${icon("play")}</button><button class="subtle icon" title="Edit: put it back on the timeline">${icon("cut")}</button><button class="subtle icon" title="Remove">${icon("delete")}</button></span>`;
    tDom(row);
    const [n, tt, l, ct] = row.children;
    n.textContent = i + 1;
    tt.textContent = tParts(`${fmt(c.s)} → ${c.e != null ? fmt(c.e) : "end"}`);
    l.textContent = len > 0 ? fmt(len) : "";
    ct.textContent = c.name; ct.title = c.name;
    const [play, edit, del] = row.querySelectorAll("button");
    play.onclick = () => { seek(c.s); player?.playVideo?.(); };
    edit.onclick = () => { clips.splice(i, 1); start = c.s; end = c.e; $("useSection").checked = true; syncTimes(); renderClips(); seek(c.s); };
    del.onclick = () => { clips.splice(i, 1); renderClips(); };
    list.append(row);
  });
  const total = clips.reduce((a, c) => a + Math.max(0, (c.e ?? duration ?? 0) - c.s), 0);
  $("clipsInfo").textContent = clips.length ? t(`${clips.length} clip${clips.length > 1 ? "s" : ""} · ${fmt(total)} in total`) : "";
  drawMarks(); paintDownloadBtn(); updatePreview();
}
// What a press of Download will fetch: every clip in the list plus the current selection.
function pending() {
  if (info?.playlist) {
    const sel = info.entries.filter((e) => e.on).map((e) => ({ sec: null, name: "", url: e.url, title: e.title, thumb: e.thumbnail, dur: e.duration }));
    return sel.length ? sel : [];
  }
  const out = clips.map((c) => ({ sec: { s: c.s, e: c.e }, name: c.name }));
  const sec = section();
  if (sec && !clips.some((c) => sameClip(c, sec))) out.push({ sec, name: selName(sec) });
  return out.length ? out : [{ sec: null, name: "" }];
}
function paintDownloadBtn() {
  if (info?.playlist) {
    const n = pending().length;
    $("downloadBtn").disabled = !n;
    $("downloadBtn").innerHTML = `${icon("download")}` + t(n === 1 ? "Download 1 video" : `Download ${n} videos`);
    return;
  }
  const n = info ? pending().filter((p) => p.sec).length : 0;
  $("downloadBtn").innerHTML = `${icon("download")}` + t(n > 1 ? `Download ${n} clips` : "Download");
}

/* ---------- SponsorBlock (only asked when the switch is on) ---------- */
async function loadSponsor() {
  sponsorSegs = [];
  if (!S.sponsor || !isYouTube() || !info?.id) return drawMarks();
  const id = info.id;
  try {
    const cats = encodeURIComponent(JSON.stringify(["sponsor", "selfpromo", "interaction"]));
    const r = await fetch(`https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(id)}&categories=${cats}`);
    if (r.ok && info?.id === id) sponsorSegs = (await r.json()).map((x) => x.segment);
  } catch {}
  drawMarks();
}

function h264Cap() {
  // Highest height that actually exists as H.264 for this video.
  let m = 0;
  for (const f of info?.formats || []) if (f.height && /^(avc|h264)/i.test(f.vcodec || "")) m = Math.max(m, f.height);
  return m;
}
function updateCodecWarn() {
  const w = $("codecWarn");
  const sel = $("quality").value;
  const top = sel === "best" ? +($("quality").options[1]?.value || 0) : +sel;
  const cap = h264Cap();
  const show = info && S.mode !== "a" && !converting() && S.codec === "h264" && cap && top > cap;
  w.classList.toggle("hidden", !show);
  if (show) w.textContent = t(`H.264 only goes up to ${cap}p for this video, so you'll get ${cap}p. Pick "Best quality" codec for ${top}p.`);
}
function updatePreview() {
  updateCodecWarn();
  if (!info) { $("cmdPreview").textContent = ""; return; }
  const q = (x) => (/[\s"&|<>^%]/.test(x) ? `"${x.replace(/"/g, '\\"')}"` : x);
  const first = pending()[0];
  $("cmdPreview").textContent = first ? "yt-dlp " + buildArgs(first.sec, first.name, first.url).args.map(q).join(" ") : "";
  paintDownloadBtn();
}

/* ---------- jobs ---------- */
const jobs = new Map();
let nextId = 1;
function describe(sec) {
  const q = $("quality").selectedOptions[0]?.textContent.replace(/ \(.*\)$/, "") || "";
  const what = S.mode === "a" ? S.afmt.toUpperCase() : `${q} ${S.mode === "v" ? "video only" : ""} ${S.codec === "h264" && !converting() ? "H.264" : ""}`;
  const part = sec ? `${fmt(sec.s)} → ${sec.e != null ? fmt(sec.e) : "end"} (${S.cut})` : "whole video";
  const post = !converting() ? "" : S.post === "gif" ? " · → GIF" : ` · → ${S.post === "vertical" ? "9:16" : "H.264"} (${ENC_NAMES[S.encoder] || "CPU"})`;
  return `${what.replace(/\s+/g, " ").trim()} · ${part}` + post;
}
async function startDownload() {
  if (!info) return;
  if ($("useSection").checked && start != null && end != null && end <= start) { toast("End must be after start.", true); return; }
  if (!S.folder) { toast("Pick a folder to save to.", true); return; }
  const list = pending();
  if (!list.length) return;
  for (const { sec, name, url, title, thumb, dur } of list) {
    const { args } = buildArgs(sec, name, url);
    const id = nextId++;
    const clipLen = sec ? (sec.e ?? duration ?? 0) - sec.s : url ? dur ?? null : duration;
    const job = { id, args, title: title || (name ? name + " · " : "") + info.title, thumb: thumb || info.thumbnail, desc: describe(sec), clipLen, log: [], state: "queued", file: null, err: null,
      post: converting() ? S.post : "none", enc: S.encoder || "libx264", q: S.convQ, crop: S.crop, gifW: S.gifW, keepOrig: S.keepOrig, phase: "download" };
    jobs.set(id, job);
    renderJob(job); updateJob(job);
  }
  if (info.playlist) toast(`${list.length} videos added to Downloads.`);
  else if (list.length > 1) {
    toast(`${list.length} clips added to Downloads.`);
    clips = []; start = null; end = null; $("useSection").checked = false; syncTimes(); renderClips();
  }
  runQueue();
}
/* ---------- save frame: the picture under the playhead, full size ---------- */
function saveFrame() {
  if (!info || info.playlist) return;
  const at = now();
  if (at == null) return toast("This preview can't show frames. Play the video first, or use a site with a preview.", true);
  if (!S.folder) return toast("Pick a folder to save to.", true);
  const sep = S.folder.includes("\\") ? "\\" : "/";
  const name = safeName(info.title || "frame").replace(/%%/g, "%") || "frame";
  const out = S.folder.replace(/[\\/]+$/, "") + sep + `${name} [${fileTime(at)}].png`;
  const job = { id: nextId++, kind: "frame", phase: "frame", at, out, url: info.url, title: info.title, thumb: info.thumbnail,
    desc: `Frame at ${fmt(at)} · PNG`, log: [], state: "running", file: null, err: null, post: "none" };
  jobs.set(job.id, job);
  renderJob(job);
  runFrame(job);
}
function runFrame(job) {
  job.state = "running"; job.status = "Saving frame…"; job.pct = null; updateJob(job);
  invoke("grab_frame", { id: job.id, url: job.url, at: job.at, out: job.out, ytdlp: S.ytdlpPath || null, ffmpeg: S.ffmpegPath || null, extra: cookieArgs() })
    .catch((e) => { job.state = "failed"; job.err = String(e); updateJob(job); toast("Download failed: " + job.err, true); });
}
$("saveFrame").onclick = saveFrame;

function runQueue() {
  let running = [...jobs.values()].filter((j) => j.state === "running").length;
  for (const job of [...jobs.values()].sort((a, b) => a.id - b.id)) {
    if (running >= (+S.parallel || 2)) break;
    if (job.state !== "queued") continue;
    running++;
    job.state = "running"; job.status = null; job.pct = null; updateJob(job);
    invoke("start_download", { id: job.id, ytdlp: S.ytdlpPath || null, args: job.args })
      .catch((e) => { job.state = "failed"; job.err = String(e); updateJob(job); runQueue(); });
  }
}
function renderJob(job) {
  $("jobs").querySelector(".qempty")?.remove();
  const el = document.createElement("div");
  el.className = "job"; el.id = "job" + job.id;
  el.innerHTML = `<img alt="" /><div style="min-width:0"><div class="jt"></div><div class="js desc"></div>
    <div class="bar indet"><i></i></div><div class="js status">Starting…</div></div>
    <div class="acts"><button class="cancel subtle icon" title="Cancel">${icon("dismiss")}</button><button class="open hidden" title="Open">${icon("open")}Open</button><button class="show subtle icon" title="Show in folder">${icon("folder")}</button><button class="retry subtle icon hidden" title="Retry">${icon("retry")}</button><button class="logb subtle icon" title="Log">${icon("log")}</button></div>
    <pre class="log hidden"></pre>`;
  tDom(el);
  if (job.thumb) el.querySelector("img").src = job.thumb;
  el.querySelector(".jt").textContent = job.title;
  el.querySelector(".desc").textContent = tParts(job.desc);
  el.querySelector(".cancel").onclick = () => {
    if (job.state === "queued") { job.state = "cancelled"; updateJob(job); return; }
    job.cancelled = true; invoke("cancel_download", { id: job.id });
  };
  el.querySelector(".show").onclick = () => invoke("reveal", { path: job.file || S.folder });
  el.querySelector(".open").onclick = () => job.file && invoke("open_file", { path: job.file });
  el.querySelector(".retry").onclick = () => {
    if (job.kind === "frame") { job.err = null; job.log = []; return runFrame(job); }
    job.state = "queued"; job.err = null; job.cancelled = false; job.log = []; job.pct = null; job.phase = "download"; job.status = null; job.file = null; updateJob(job);
    runQueue();
  };
  el.querySelector(".logb").onclick = () => { const l = el.querySelector(".log"); l.classList.toggle("hidden"); l.textContent = job.log.join("\n"); l.scrollTop = l.scrollHeight; };
  $("jobs").prepend(el);
  job.el = el;
}
function updateJob(job) {
  const el = job.el; if (!el) return;
  el.classList.toggle("done", job.state === "done");
  el.classList.toggle("failed", job.state === "failed" || job.state === "cancelled");
  const bar = el.querySelector(".bar");
  bar.classList.toggle("indet", job.state === "running" && job.pct == null);
  if (job.pct != null && job.state === "running") bar.firstElementChild.style.width = job.pct.toFixed(1) + "%";
  let status = job.state === "queued" ? "Waiting for a free slot…" : job.status || "Starting…";
  if (job.state === "done") status = "Done · " + (job.file || "");
  if (job.state === "failed") status = "Failed · " + (job.err || "see log");
  if (job.state === "cancelled") status = "Cancelled";
  status = t(status);
  el.querySelector(".status").textContent = status;
  el.querySelector(".status").title = status;
  el.querySelector(".cancel").classList.toggle("hidden", job.state !== "running" && job.state !== "queued");
  el.querySelector(".show").classList.toggle("hidden", job.state !== "done");
  el.querySelector(".open").classList.toggle("hidden", job.state !== "done");
  el.querySelector(".retry").classList.toggle("hidden", job.state === "running" || job.state === "done");
  const l = el.querySelector(".log");
  if (!l.classList.contains("hidden")) { l.textContent = job.log.join("\n"); l.scrollTop = l.scrollHeight; }
}

T.event.listen("job-log", ({ payload: { id, line } }) => {
  const job = jobs.get(id); if (!job) return;
  job.log.push(line); if (job.log.length > 400) job.log.splice(0, job.log.length - 400);
  let m;
  if (job.phase === "frame") { if (line.trim()) { job.err = line.trim(); updateJob(job); } return; }
  if (job.phase === "convert") {
    if ((m = line.match(/^out_time_us=(\d+)/)) && job.clipLen > 0) job.pct = Math.min(100, (100 * (+m[1] / 1e6)) / job.clipLen);
    else if ((m = line.match(/^speed=\s*([\d.]+x)/))) job.speed = m[1];
    else if (/error|invalid|failed/i.test(line) && !/^\w+=/.test(line)) job.err = line.trim();
    else return;
    if (job.pct != null) job.status = `Converting ${job.pct.toFixed(0)}%` + (job.speed ? ` · ${job.speed}` : "");
    updateJob(job);
    return;
  }
  if ((m = line.match(/^\[PROG\]\s*([\d.]+)%\|([^|]*)\|(.*)$/))) {
    job.pct = parseFloat(m[1]);
    const eta = m[3].trim(), speed = m[2].trim();
    job.status = `Downloading ${m[1]}%` + (speed && speed !== "NA" && speed !== "Unknown B/s" ? ` · ${speed}` : "") + (eta && eta !== "NA" && eta !== "Unknown" ? ` · ETA ${eta}` : "");
  } else if ((m = line.match(/time=(\d+):(\d+):([\d.]+).*?speed=\s*([\d.]+x|N\/A)/))) {
    const t = +m[1] * 3600 + +m[2] * 60 + +m[3];
    if (job.clipLen > 0) job.pct = Math.min(100, (100 * t) / job.clipLen);
    job.status = `Cutting ${fmt(t, false)} / ${fmt(job.clipLen, false)}` + (m[4] !== "N/A" ? ` · ${m[4]}` : "");
  } else if ((m = line.match(/^\[FILE\]\s*(.+)$/))) {
    job.file = m[1].trim();
  } else if (/^ERROR:/.test(line)) {
    job.err = line.replace(/^ERROR:\s*/, "");
  } else if (/^\[(Merger|ExtractAudio|EmbedThumbnail|Metadata|FixupM\w*|VideoRemuxer|EmbedSubtitle|FFmpeg\w*)\]/.test(line)) {
    job.status = "Processing (" + line.match(/^\[(\w+)\]/)[1] + ")…";
  } else if (/^\[(youtube|info)\]/i.test(line) && job.pct == null) {
    job.status = "Preparing…";
  }
  updateJob(job);
});
T.event.listen("job-done", async ({ payload: { id, code } }) => {
  const job = jobs.get(id); if (!job) return;
  if (!job.cancelled && code === 0 && job.post !== "none" && job.phase === "download" && job.file) { startConvert(job); return; }
  if (!job.cancelled && code === 0 && job.phase === "convert") {
    if (!job.keepOrig && job.src !== job.out) { try { await invoke("delete_file", { path: job.src }); } catch {} }
    job.file = job.out;
  }
  if (!job.cancelled && code === 0 && job.phase === "frame") job.file = job.out;
  if (job.cancelled) job.state = "cancelled";
  else if (code === 0) job.state = "done";
  else { job.state = "failed"; job.err = job.err || `${job.phase === "download" ? "yt-dlp" : "ffmpeg"} exited with code ${code}`; }
  updateJob(job);
  if (job.state === "done") { toast("Finished: " + job.title); remember(job); }
  if (job.state === "failed") toast("Download failed: " + job.err, true);
  if (job.state === "done" || job.state === "failed") finishedSinceNotify.push(job);
  runQueue();
  notifyIfIdle();
});

/* ---------- history: finished downloads stay listed after a restart ---------- */
const HKEY = "yoink.history.v1";
const history = () => { try { return JSON.parse(localStorage.getItem(HKEY) || "[]"); } catch { return []; } };
function remember(job) {
  const h = history().filter((x) => x.file !== job.file);
  h.unshift({ title: job.title, desc: job.desc, file: job.file, thumb: job.thumb, at: Date.now() });
  try { localStorage.setItem(HKEY, JSON.stringify(h.slice(0, 50))); } catch {}
}
function restoreHistory() {
  for (const x of history().reverse()) {
    const job = { id: nextId++, title: x.title, thumb: x.thumb, desc: x.desc, file: x.file, log: [], state: "done", restored: true };
    jobs.set(job.id, job); renderJob(job); updateJob(job);
  }
}

/* ---------- system notification when everything is done and Yoink is in the background ---------- */
let finishedSinceNotify = [];
async function notifyIfIdle() {
  if ([...jobs.values()].some((j) => j.state === "running" || j.state === "queued")) return;
  const done = finishedSinceNotify; finishedSinceNotify = [];
  if (!done.length || !S.notify || document.hasFocus() || !T.notification) return;
  const ok = done.filter((j) => j.state === "done").length, bad = done.length - ok;
  const title = bad ? (ok ? `${ok} downloaded, ${bad} failed` : `${bad} download${bad > 1 ? "s" : ""} failed`) : ok === 1 ? "Download finished" : `${ok} downloads finished`;
  try {
    let granted = await T.notification.isPermissionGranted();
    if (!granted) granted = (await T.notification.requestPermission()) === "granted";
    if (granted) T.notification.sendNotification({ title: t(title), body: done.length === 1 ? done[0].title : "Yoink" });
  } catch {}
}

/* ---------- offer a link copied in the browser ---------- */
let lastClip = "";
async function checkClipboard() {
  if (!S.clipWatch || !T.clipboardManager || $("settings").open) return;
  let text = "";
  try { text = ((await T.clipboardManager.readText()) || "").trim(); } catch { return; }
  if (!/^https?:\/\/\S+$/.test(text) || text === lastClip || text === info?.url) return;
  lastClip = text;
  $("clipUrl").textContent = text; $("clipUrl").title = text;
  $("clipBar").classList.remove("hidden");
}
window.addEventListener("focus", checkClipboard);
$("clipLoad").onclick = () => { $("clipBar").classList.add("hidden"); load(lastClip); };
$("clipNo").onclick = () => $("clipBar").classList.add("hidden");

/* ---------- yoink://open?url=... from the browser button ---------- */
function openDeepLinks(urls) {
  for (const u of urls || []) {
    try {
      const target = new URL(u).searchParams.get("url");
      if (target && /^https?:\/\//.test(target)) { $("clipBar").classList.add("hidden"); load(target); return; }
    } catch {}
  }
}
T.deepLink?.onOpenUrl?.(openDeepLinks);

/* ---------- wiring ---------- */
$("urlForm").addEventListener("submit", (e) => { e.preventDefault(); load($("url").value); });
$("url").addEventListener("paste", () => setTimeout(() => { if (/^https?:\/\//.test($("url").value.trim())) load($("url").value); }, 0));
document.addEventListener("paste", (e) => {
  if (e.target.closest("input, textarea")) return;
  const text = e.clipboardData.getData("text").trim();
  if (/^https?:\/\//.test(text)) { e.preventDefault(); load(text); }
});

document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => {
  e.preventDefault();
  const text = (e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text") || "").split("\n")[0].trim();
  if (/^https?:\/\//.test(text)) load(text);
});

$("setStart").onclick = () => { const t = now(); if (t == null) return toast("Player not ready."); setStart(t); };
$("setEnd").onclick = () => { const t = now(); if (t == null) return toast("Player not ready."); setEnd(t); };
$("goStart").onclick = () => seek(start ?? 0);
$("goEnd").onclick = () => seek(Math.max(0, (end ?? duration ?? 0) - 3));
$("clearTimes").onclick = () => { start = null; end = null; $("useSection").checked = false; syncTimes(); };
$("useSection").onchange = syncTimes;
for (const id of ["start", "end"]) {
  const commit = () => {
    const raw = $(id).value.trim();
    const v = raw ? parseTime(raw) : null;
    if (raw && isNaN(v)) { toast("Use seconds (27472) or h:mm:ss (7:37:52).", true); syncTimes(); return; }
    id === "start" ? setStart(v) : setEnd(v);
  };
  $(id).addEventListener("change", commit);
  $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") { commit(); e.target.blur(); } });
}
document.querySelectorAll("[data-adj]").forEach((b) => (b.onclick = () => {
  const d = +b.dataset.v;
  if (b.dataset.adj === "start") setStart((start ?? 0) + d);
  else setEnd((end ?? duration ?? 0) + d);
  seek(b.dataset.adj === "start" ? start : Math.max(0, end - 3));
}));
document.querySelectorAll("[data-seek]").forEach((b) => (b.onclick = () => { const t = now(); if (t != null) seek(t + +b.dataset.seek); }));
$("playBtn").onclick = togglePlay;
function togglePlay() { if (!playerReady) return; player.getPlayerState() === 1 ? player.pauseVideo() : player.playVideo(); }

document.addEventListener("keydown", (e) => {
  if (e.target.closest("input, select, textarea") || !info || $("settings").open) return;
  const t = now();
  if (e.key === " ") { e.preventDefault(); togglePlay(); }
  else if (e.key === "ArrowLeft" && t != null) { e.preventDefault(); seek(t - (e.shiftKey ? 10 : 1)); }
  else if (e.key === "ArrowRight" && t != null) { e.preventDefault(); seek(t + (e.shiftKey ? 10 : 1)); }
  else if (e.key.toLowerCase() === "i" && t != null) setStart(t);
  else if (e.key.toLowerCase() === "o" && t != null) setEnd(t);
  else if (e.key.toLowerCase() === "a" && !e.ctrlKey && !e.metaKey) addClip();
  else if (e.key.toLowerCase() === "s" && !e.ctrlKey && !e.metaKey) saveFrame();
});

// segmented controls
function seg(id, key, attr, after) {
  const root = $(id);
  const paint = () => root.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset[attr] === S[key]));
  root.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S[key] = b.dataset[attr]; save(); paint(); after?.(); updatePreview(); });
  paint();
}
const modeChanged = () => { $("videoOpts").classList.toggle("hidden", S.mode === "a"); $("audioOpts").classList.toggle("hidden", S.mode !== "a"); paintConvert(); };
seg("modeSeg", "mode", "mode", modeChanged); modeChanged();
seg("cutSeg", "cut", "cut");
seg("cropSeg", "crop", "crop", paintCrop);
$("addClip").onclick = addClip;

// plain inputs bound to settings
const bind = { codec: "codec", container: "container", afmt: "afmt", preroll: "preroll", folder: "folder", tpl: "tpl",
  subLangs: "subLangs", cookies: "cookies", ytdlpPath: "ytdlpPath", ffmpegPath: "ffmpegPath", extraArgs: "extraArgs",
  encoder: "encoder", convQ: "convQ", post: "post", gifW: "gifW", parallel: "parallel", rate: "rate", lang: "lang" };
for (const [id, key] of Object.entries(bind)) {
  $(id).value = S[key];
  $(id).addEventListener("input", () => { S[key] = $(id).value; save(); updatePreview(); });
}
$("parallel").addEventListener("change", runQueue);
$("lang").addEventListener("change", () => {
  if ([...jobs.values()].some((j) => j.state === "running" || j.state === "queued")) toast("The new language shows next time you open Yoink.");
  else location.reload();
});
for (const key of ["embedMeta", "embedThumb", "embedChapters", "subs", "autoSubs", "keepOrig", "sponsor", "clipWatch", "notify"]) {
  $(key).checked = !!S[key];
  $(key).addEventListener("change", () => { S[key] = $(key).checked; save(); paintConvert(); updatePreview(); if (key === "sponsor") loadSponsor(); });
}
$("post").addEventListener("change", paintConvert);
paintConvert();
$("quality").addEventListener("change", () => { S.height = $("quality").value; save(); updatePreview(); });
$("preroll").addEventListener("change", () => {
  // re-apply to the link time if the start still comes from the link
  const t = info && linkStart(info.url);
  if (t != null) setStart(Math.max(0, t - (+S.preroll || 0)));
});

$("browse").onclick = async () => {
  const dir = await T.dialog.open({ directory: true, defaultPath: S.folder || undefined });
  if (dir) { S.folder = dir; $("folder").value = dir; save(); updatePreview(); }
};
$("downloadBtn").onclick = startDownload;
$("clearDone").onclick = () => {
  for (const [id, j] of jobs) if (j.state !== "running" && j.state !== "queued") { j.el?.remove(); jobs.delete(id); }
  try { localStorage.removeItem(HKEY); } catch {}
  if (!jobs.size) $("jobs").innerHTML = `<p class="muted qempty">${t("Nothing downloaded yet.")}</p>`;
};

// settings dialog
async function showVersions() {
  const v = await invoke("check_tools", { ytdlp: S.ytdlpPath || null, ffmpeg: S.ffmpegPath || null });
  const nf = `<b>${t("not found")}</b>`;
  $("versions").innerHTML = `yt-dlp: ${v.ytdlp || nf}<br>ffmpeg: ${(v.ffmpeg || nf).replace(/ Copyright.*/, "")}`;
  return v;
}
$("settingsBtn").onclick = () => { $("settings").showModal(); showVersions(); };
$("closeSettings").onclick = async () => { $("settings").close(); const v = await showVersions(); paintTools(v); if (v.ffmpeg) loadEncoders(); };
$("updateBtn").onclick = async () => {
  $("updateBtn").disabled = true; $("updateBtn").textContent = t("Updating…");
  const out = $("updateOut"); out.classList.remove("hidden"); out.textContent = t("Running…");
  try { out.textContent = await invoke("update_ytdlp", { ytdlp: S.ytdlpPath || null }); } catch (e) { out.textContent = String(e); }
  $("updateBtn").disabled = false; $("updateBtn").innerHTML = `${icon("sync")}${t("Update yt-dlp")}`;
  showVersions();
};

function paintTools(v) {
  const missing = [!v.ytdlp && "yt-dlp", !v.ffmpeg && "ffmpeg"].filter(Boolean);
  $("toolsMissing").classList.toggle("hidden", !missing.length);
  if (missing.length) $("toolsMsg").textContent = t(`Yoink needs ${missing.join(" and ")} to download and cut videos.`);
}
$("installTools").onclick = async () => {
  const b = $("installTools");
  b.disabled = true; b.textContent = t("Installing… (about a minute)");
  try { await invoke("install_tools"); } catch (e) { toast(String(e), true); }
  const v = await showVersions();
  paintTools(v);
  b.disabled = false; b.innerHTML = `${icon("download")}${t("Install them")}`;
  if (v.ytdlp && v.ffmpeg) { toast("All set. Paste a link to start."); loadEncoders(); }
  else toast("Install didn't finish. Check winget, or set the paths in Settings.", true);
};

/* ---------- app updates (GitHub Releases, signed) ---------- */
let pendingUpdate = null;
async function checkUpdate(manual) {
  if (!T.updater) return;
  try {
    const u = await T.updater.check();
    if (!u) { if (manual) toast("You're on the latest version."); return; }
    pendingUpdate = u;
    $("updVer").textContent = u.version;
    $("updateBar").classList.remove("hidden");
    if (manual) $("settings").close();
  } catch (e) {
    if (!manual) return;
    // No published release yet (or GitHub has none for this platform) looks like a missing file.
    if (/valid release JSON|404|not found/i.test(String(e))) toast("You're on the latest version.");
    else toast("Couldn't reach the update server. Check your connection and try again.", true);
  }
}
$("updLater").onclick = () => $("updateBar").classList.add("hidden");
$("updNow").onclick = async () => {
  if (!pendingUpdate) return;
  if ([...jobs.values()].some((j) => j.state === "running" || j.state === "queued")) { toast("Wait for your downloads to finish first.", true); return; }
  const b = $("updNow"); b.disabled = true; $("updLater").disabled = true;
  let total = 0, got = 0;
  try {
    await pendingUpdate.downloadAndInstall((ev) => {
      if (ev.event === "Started") total = ev.data.contentLength || 0;
      else if (ev.event === "Progress") { got += ev.data.chunkLength; $("updMsg").textContent = t(total ? `Downloading ${Math.round((100 * got) / total)}%` : "Downloading…"); }
      else if (ev.event === "Finished") $("updMsg").textContent = t("Installing…");
    });
    await T.process.relaunch();
  } catch (e) {
    $("updMsg").textContent = t("Update failed. Try again later.");
    b.disabled = false; $("updLater").disabled = false;
    toast(String(e), true);
  }
};
$("checkUpd").onclick = () => checkUpdate(true);
T.app?.getVersion?.().then((v) => ($("appVer").textContent = v));

// startup
(async () => {
  setTimeout(() => checkUpdate(false), 4000);
  restoreHistory();
  try { openDeepLinks(await T.deepLink?.getCurrent?.()); } catch {}
  if (!info) setTimeout(checkClipboard, 600);
  if (!S.folder) { S.folder = await invoke("default_dir"); $("folder").value = S.folder; save(); }
  const v = await showVersions();
  paintTools(v);
  if (v.ffmpeg) loadEncoders();
  $("url").focus();
})();
