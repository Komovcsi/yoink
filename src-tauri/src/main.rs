#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use serde_json::{json, Value};
use std::{collections::HashMap, process::Stdio, sync::Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Folders holding the tools bundled with the macOS app (see prepare_bundled_tools).
#[cfg(target_os = "macos")]
static BUNDLED_DIRS: std::sync::OnceLock<Vec<std::path::PathBuf>> = std::sync::OnceLock::new();

/// Running downloads: job id -> OS process id (used to cancel).
#[derive(Default)]
struct Jobs(Mutex<HashMap<u32, u32>>);

#[derive(Clone, Serialize)]
struct LogEvent {
    id: u32,
    line: String,
    err: bool,
}

#[derive(Clone, Serialize)]
struct DoneEvent {
    id: u32,
    code: Option<i32>,
}

fn bin(path: &Option<String>, default: &str) -> String {
    match path {
        Some(p) if !p.trim().is_empty() => p.trim().to_string(),
        _ => {
            // winget puts portable tools here. A fresh install isn't on this process's PATH yet.
            #[cfg(windows)]
            if let Ok(local) = std::env::var("LOCALAPPDATA") {
                let link = std::path::Path::new(&local).join("Microsoft").join("WinGet").join("Links").join(format!("{default}.exe"));
                if link.exists() {
                    return link.to_string_lossy().to_string();
                }
            }
            // Apps started from Finder get a minimal PATH without Homebrew.
            // A tool the user installed wins; otherwise use the copy bundled with the app.
            #[cfg(target_os = "macos")]
            {
                for dir in ["/opt/homebrew/bin", "/usr/local/bin"] {
                    let p = std::path::Path::new(dir).join(default);
                    if p.exists() {
                        return p.to_string_lossy().to_string();
                    }
                }
                for dir in BUNDLED_DIRS.get().into_iter().flatten() {
                    let p = dir.join(default);
                    if p.exists() {
                        return p.to_string_lossy().to_string();
                    }
                }
            }
            default.to_string()
        }
    }
}

fn cmd(program: &str) -> Command {
    let mut c = Command::new(program);
    #[cfg(windows)]
    c.creation_flags(CREATE_NO_WINDOW);
    c.stdin(Stdio::null());
    c
}

/// Read video info with `yt-dlp -J` and return only what the UI needs.
#[tauri::command]
async fn probe(url: String, ytdlp: Option<String>, extra: Vec<String>) -> Result<Value, String> {
    let out = cmd(&bin(&ytdlp, "yt-dlp"))
        // --flat-playlist keeps a playlist link fast: just the list, not every video's details.
        .args(["-J", "--no-playlist", "--flat-playlist", "--no-warnings"])
        .args(&extra)
        .arg(&url)
        .output()
        .await
        .map_err(|e| format!("Could not start yt-dlp ({e}). Is it installed and on PATH?"))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    let v: Value = serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())?;
    if v["_type"] == "playlist" {
        let entries: Vec<Value> = v["entries"]
            .as_array()
            .map(|a| {
                a.iter()
                    .filter(|e| e["url"].is_string() || e["webpage_url"].is_string())
                    .map(|e| {
                        let thumb = e["thumbnails"].as_array().and_then(|t| t.last()).map(|t| t["url"].clone()).unwrap_or(Value::Null);
                        json!({
                            "id": e["id"], "title": e["title"], "duration": e["duration"],
                            "url": if e["webpage_url"].is_string() { e["webpage_url"].clone() } else { e["url"].clone() },
                            "thumbnail": if e["thumbnail"].is_string() { e["thumbnail"].clone() } else { thumb },
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        return Ok(json!({
            "playlist": true, "title": v["title"], "uploader": v["uploader"].as_str().or(v["channel"].as_str()),
            "extractor": v["extractor_key"], "entries": entries
        }));
    }
    let formats: Vec<Value> = v["formats"]
        .as_array()
        .map(|a| {
            a.iter()
                .map(|f| json!({ "height": f["height"], "fps": f["fps"], "vcodec": f["vcodec"], "acodec": f["acodec"], "ext": f["ext"] }))
                .collect()
        })
        .unwrap_or_default();
    let preview = v["formats"].as_array().map(|a| pick_preview(a)).unwrap_or(Value::Null);
    // Remember the headers yt-dlp would send (user agent, referer) for the preview proxy.
    if let Some(h) = v["formats"].as_array().and_then(|a| a.iter().find(|f| f["url"] == preview["url"])).and_then(|f| f["http_headers"].as_object()) {
        *PREVIEW_HEADERS.lock().unwrap() = h.iter().filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_string()))).collect();
    }
    Ok(json!({
        "id": v["id"], "title": v["title"], "duration": v["duration"], "thumbnail": v["thumbnail"],
        "uploader": v["uploader"], "live_status": v["live_status"], "extractor": v["extractor_key"],
        "webpage_url": v["webpage_url"], "chapters": v["chapters"], "formats": formats, "preview": preview
    }))
}

static PREVIEW_HEADERS: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

/// `yproxy://localhost/<encoded url>`: fetch an HLS playlist or segment for the preview player.
/// Many video CDNs send no CORS headers, so the webview can't fetch them itself.
async fn proxy_fetch(path: &str) -> tauri::http::Response<Vec<u8>> {
    use tauri::http::Response;
    let fail = |code: u16, msg: String| Response::builder().status(code).header("Access-Control-Allow-Origin", "*").body(msg.into_bytes()).unwrap();
    let target = percent_decode(path.trim_start_matches('/'));
    if !(target.starts_with("https://") || target.starts_with("http://")) {
        return fail(400, "only http(s)".into());
    }
    #[allow(deprecated)] // same call the updater plugin makes
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    let client = CLIENT.get_or_init(|| reqwest::Client::builder().build().unwrap_or_default());
    let mut req = client.get(&target);
    for (k, v) in PREVIEW_HEADERS.lock().unwrap().iter() {
        req = req.header(k.as_str(), v.as_str());
    }
    match req.send().await {
        Ok(r) => {
            let status = r.status().as_u16();
            let ctype = r.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("application/octet-stream").to_string();
            match r.bytes().await {
                Ok(b) => Response::builder()
                    .status(status)
                    .header("Content-Type", ctype)
                    .header("Access-Control-Allow-Origin", "*")
                    .body(b.to_vec())
                    .unwrap(),
                Err(e) => fail(502, e.to_string()),
            }
        }
        Err(e) => fail(502, e.to_string()),
    }
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Some(v) = std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Pick a stream the webview can play for picking times on sites without an embeddable player:
/// a plain file with sound first, then HLS (played with hls.js), then a silent file. Around 720p.
fn pick_preview(fmts: &[Value]) -> Value {
    let mut best: Option<(i64, i64, Value)> = None;
    for f in fmts {
        let Some(url) = f["url"].as_str() else { continue };
        let proto = f["protocol"].as_str().unwrap_or("");
        let vc = f["vcodec"].as_str();
        let ac = f["acodec"].as_str();
        if vc == Some("none") { continue }
        let audio = ac.map_or(true, |a| a != "none");
        let ext = f["ext"].as_str().unwrap_or("");
        let (kind, score) = if proto.contains("m3u8") {
            ("hls", if audio { 2 } else { 0 })
        } else if proto.starts_with("http") && matches!(ext, "mp4" | "webm" | "m4v" | "mov") {
            ("file", if audio { 3 } else { 1 })
        } else {
            continue;
        };
        if score == 0 { continue }
        let h = f["height"].as_i64().unwrap_or(480);
        // closest to 720p, preferring smaller over bigger
        let fit = if h <= 720 { h } else { 720 - (h - 720) };
        if best.as_ref().map_or(true, |(s, b, _)| score > *s || (score == *s && fit > *b)) {
            best = Some((score, fit, json!({ "url": url, "kind": kind, "audio": audio })));
        }
    }
    best.map(|b| b.2).unwrap_or(Value::Null)
}

/// Stream a pipe line by line (splitting on \r too, for ffmpeg/yt-dlp progress).
async fn pump<R: AsyncRead + Unpin>(app: AppHandle, id: u32, mut r: R, err: bool) {
    let mut buf = [0u8; 8192];
    let mut line: Vec<u8> = Vec::new();
    let send = |line: &[u8]| {
        let _ = app.emit("job-log", LogEvent { id, line: String::from_utf8_lossy(line).to_string(), err });
    };
    loop {
        let n = match r.read(&mut buf).await {
            Ok(0) | Err(_) => break,
            Ok(n) => n,
        };
        for &b in &buf[..n] {
            if b == b'\n' || b == b'\r' {
                if !line.is_empty() {
                    send(&line);
                    line.clear();
                }
            } else {
                line.push(b);
            }
        }
    }
    if !line.is_empty() {
        send(&line);
    }
}

/// Run a tool as a job: stream its output as `job-log` events and send `job-done` at the end.
fn spawn_job(app: AppHandle, jobs: &Jobs, id: u32, program: &str, args: &[String]) -> Result<(), String> {
    let name = std::path::Path::new(program).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let mut child = cmd(program)
        .args(args)
        .env("PYTHONIOENCODING", "utf-8")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Could not start {name} ({e})"))?;
    if let Some(pid) = child.id() {
        jobs.0.lock().unwrap().insert(id, pid);
    }
    let out = child.stdout.take().unwrap();
    let err = child.stderr.take().unwrap();
    let t1 = tauri::async_runtime::spawn(pump(app.clone(), id, out, false));
    let t2 = tauri::async_runtime::spawn(pump(app.clone(), id, err, true));
    tauri::async_runtime::spawn(async move {
        let status = child.wait().await;
        let _ = t1.await;
        let _ = t2.await;
        app.state::<Jobs>().0.lock().unwrap().remove(&id);
        let _ = app.emit("job-done", DoneEvent { id, code: status.ok().and_then(|s| s.code()) });
    });
    Ok(())
}

#[tauri::command]
async fn start_download(app: AppHandle, jobs: State<'_, Jobs>, id: u32, ytdlp: Option<String>, args: Vec<String>) -> Result<(), String> {
    spawn_job(app, &jobs, id, &bin(&ytdlp, "yt-dlp"), &args)
}

/// Second phase of a job: convert the downloaded file with ffmpeg (e.g. to H.264 for editing).
#[tauri::command]
async fn start_convert(app: AppHandle, jobs: State<'_, Jobs>, id: u32, ffmpeg: Option<String>, args: Vec<String>) -> Result<(), String> {
    spawn_job(app, &jobs, id, &bin(&ffmpeg, "ffmpeg"), &args)
}

/// Save the frame at `at` seconds as a picture, at the video's full size.
/// yt-dlp finds the best video stream and the headers it needs; ffmpeg reads just that one frame.
#[tauri::command]
async fn grab_frame(
    app: AppHandle, jobs: State<'_, Jobs>, id: u32, url: String, at: f64, out: String,
    ytdlp: Option<String>, ffmpeg: Option<String>, extra: Vec<String>,
) -> Result<(), String> {
    let o = cmd(&bin(&ytdlp, "yt-dlp"))
        .args(["-j", "--no-playlist", "--no-warnings", "-f", "bv*/b", "-S", "res,proto"])
        .args(&extra)
        .arg("--")
        .arg(&url)
        .output()
        .await
        .map_err(|e| format!("Could not start yt-dlp ({e})"))?;
    if !o.status.success() {
        let err = String::from_utf8_lossy(&o.stderr);
        return Err(err.lines().last().unwrap_or("yt-dlp failed").trim().to_string());
    }
    let v: Value = serde_json::from_slice(&o.stdout).map_err(|e| e.to_string())?;
    let src = v["url"].as_str().ok_or("This site doesn't give a direct video stream.")?;
    let headers: String = v["http_headers"]
        .as_object()
        .map(|h| h.iter().filter_map(|(k, v)| Some(format!("{k}: {}\r\n", v.as_str()?))).collect())
        .unwrap_or_default();
    let mut args: Vec<String> = vec!["-hide_banner".into(), "-y".into(), "-loglevel".into(), "error".into()];
    if !headers.is_empty() {
        args.extend(["-headers".into(), headers]);
    }
    args.extend(["-ss".into(), format!("{at:.3}"), "-i".into(), src.into(), "-frames:v".into(), "1".into(), "-update".into(), "1".into(), out]);
    spawn_job(app, &jobs, id, &bin(&ffmpeg, "ffmpeg"), &args)
}

/// H.264 encoders that actually work on this machine. Hardware ones are listed by ffmpeg
/// even without the GPU, so each one encodes a tiny test clip first.
#[tauri::command]
async fn list_encoders(ffmpeg: Option<String>) -> Vec<String> {
    let ff = bin(&ffmpeg, "ffmpeg");
    let mut ok = vec!["libx264".to_string()];
    let tests = ["h264_nvenc", "h264_amf", "h264_qsv", "h264_videotoolbox"].map(|enc| {
        let ff = ff.clone();
        async move {
            let st = cmd(&ff)
                .args(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=black:s=256x256:d=0.2", "-c:v", enc, "-f", "null", "-"])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .await;
            (enc, matches!(st, Ok(s) if s.success()))
        }
    });
    for (enc, works) in futures_join(tests).await {
        if works {
            ok.push(enc.to_string());
        }
    }
    ok
}

async fn futures_join<F: std::future::Future>(fs: [F; 4]) -> [F::Output; 4] {
    let [a, b, c, d] = fs;
    let (a, b, c, d) = tokio::join!(a, b, c, d);
    [a, b, c, d]
}

/// Delete a file Yoink made itself (the original after converting it).
#[tauri::command]
fn delete_file(path: String) -> Result<(), String> {
    std::fs::remove_file(&path).map_err(|e| e.to_string())
}

/// Open a file with its default app.
#[tauri::command]
fn open_file(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let mut c = std::process::Command::new("explorer");
        c.creation_flags(CREATE_NO_WINDOW).raw_arg(format!("\"{}\"", path));
        c.spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    std::process::Command::new("open").arg(&path).spawn().map_err(|e| e.to_string())?;
    #[cfg(all(unix, not(target_os = "macos")))]
    std::process::Command::new("xdg-open").arg(&path).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Install yt-dlp and ffmpeg with Homebrew.
#[cfg(target_os = "macos")]
#[tauri::command]
async fn install_tools() -> Result<String, String> {
    let brew = ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"]
        .into_iter()
        .find(|p| std::path::Path::new(p).exists())
        .ok_or("Homebrew is not installed. Get it from https://brew.sh, then try again.")?;
    let o = cmd(brew).args(["install", "yt-dlp", "ffmpeg"]).output().await.map_err(|e| e.to_string())?;
    if !o.status.success() {
        return Err(String::from_utf8_lossy(&o.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&o.stdout).trim().to_string())
}

/// Linux: every distro packages these differently, so point to the package manager.
#[cfg(all(unix, not(target_os = "macos")))]
#[tauri::command]
async fn install_tools() -> Result<String, String> {
    Err("Install them with your package manager, for example: sudo apt install ffmpeg yt-dlp (or pipx install yt-dlp for the newest version).".into())
}

/// Install yt-dlp and ffmpeg with winget.
#[cfg(windows)]
#[tauri::command]
async fn install_tools() -> Result<String, String> {
    let o = cmd("winget")
        .args(["install", "-e", "--id", "yt-dlp.yt-dlp", "--accept-source-agreements", "--accept-package-agreements", "--disable-interactivity"])
        .output()
        .await
        .map_err(|e| format!("Could not start winget ({e})"))?;
    let f = cmd("winget")
        .args(["install", "-e", "--id", "Gyan.FFmpeg", "--accept-source-agreements", "--accept-package-agreements", "--disable-interactivity"])
        .output()
        .await
        .map_err(|e| format!("Could not start winget ({e})"))?;
    Ok(format!("{}\n{}", String::from_utf8_lossy(&o.stdout).trim(), String::from_utf8_lossy(&f.stdout).trim()))
}

#[tauri::command]
fn cancel_download(jobs: State<'_, Jobs>, id: u32) -> Result<(), String> {
    let pid = jobs.0.lock().unwrap().get(&id).copied();
    if let Some(pid) = pid {
        let pid = pid.to_string();
        #[cfg(windows)]
        {
            // /T also kills the ffmpeg child process yt-dlp started.
            use std::os::windows::process::CommandExt;
            let mut c = std::process::Command::new("taskkill");
            c.args(["/PID", &pid, "/T", "/F"]).creation_flags(CREATE_NO_WINDOW);
            c.status().map_err(|e| e.to_string())?;
        }
        #[cfg(not(windows))]
        {
            // Kill yt-dlp's children (the ffmpeg it spawned) first, then yt-dlp itself.
            let _ = std::process::Command::new("pkill").args(["-TERM", "-P", &pid]).status();
            let _ = std::process::Command::new("kill").args(["-TERM", &pid]).status();
        }
    }
    Ok(())
}

/// Reveal a file in the OS file manager, selected when possible (else open the folder).
#[tauri::command]
fn reveal(path: String) -> Result<(), String> {
    let is_file = std::path::Path::new(&path).is_file();
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let mut c = std::process::Command::new("explorer");
        c.creation_flags(CREATE_NO_WINDOW);
        if is_file {
            c.raw_arg(format!("/select,\"{}\"", path));
        } else {
            c.raw_arg(format!("\"{}\"", path));
        }
        c.spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        let mut c = std::process::Command::new("open");
        if is_file {
            c.arg("-R");
        }
        c.arg(&path).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        // xdg-open can't select a file, so open its parent folder.
        let target = if is_file {
            std::path::Path::new(&path).parent().map(|p| p.to_string_lossy().to_string()).unwrap_or(path.clone())
        } else {
            path.clone()
        };
        std::process::Command::new("xdg-open").arg(&target).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

async fn version_of(program: String, arg: &str) -> String {
    match cmd(&program).arg(arg).output().await {
        Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).lines().next().unwrap_or("").trim().to_string(),
        _ => String::new(),
    }
}

#[tauri::command]
async fn check_tools(ytdlp: Option<String>, ffmpeg: Option<String>) -> Value {
    let y = version_of(bin(&ytdlp, "yt-dlp"), "--version").await;
    let f = version_of(bin(&ffmpeg, "ffmpeg"), "-version").await;
    json!({ "ytdlp": y, "ffmpeg": f })
}

/// Update yt-dlp. On Windows a winget install can't self-update, so fall back to winget.
#[tauri::command]
async fn update_ytdlp(ytdlp: Option<String>) -> Result<String, String> {
    let o = cmd(&bin(&ytdlp, "yt-dlp")).arg("-U").output().await.map_err(|e| e.to_string())?;
    #[allow(unused_mut)]
    let mut text = format!("{}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr));
    #[cfg(windows)]
    {
        let lower = text.to_lowercase();
        if lower.contains("winget") || lower.contains("package manager") || !o.status.success() {
            if let Ok(w) = cmd("winget")
                .args(["upgrade", "--id", "yt-dlp.yt-dlp", "-e", "--accept-source-agreements", "--accept-package-agreements"])
                .output()
                .await
            {
                text.push_str("\n--- winget ---\n");
                text.push_str(&String::from_utf8_lossy(&w.stdout));
            }
        }
    }
    #[cfg(target_os = "macos")]
    if !o.status.success() {
        if let Some(brew) = ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"].into_iter().find(|p| std::path::Path::new(p).exists()) {
            if let Ok(b) = cmd(brew).args(["upgrade", "yt-dlp"]).output().await {
                text.push_str("\n--- brew ---\n");
                text.push_str(&String::from_utf8_lossy(&b.stdout));
            }
        }
    }
    let v = version_of(bin(&ytdlp, "yt-dlp"), "--version").await;
    Ok(format!("{}\nNow on yt-dlp {}", text.trim(), v))
}

#[tauri::command]
fn default_dir(app: AppHandle) -> String {
    app.path()
        .download_dir()
        .or_else(|_| app.path().video_dir())
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default()
}

/// The macOS app ships yt-dlp, ffmpeg and ffprobe in Resources/resources/mac.
/// ffmpeg and ffprobe run from there. yt-dlp is copied to the app's data folder so
/// `yt-dlp -U` can update it without touching the signed app bundle.
#[cfg(target_os = "macos")]
fn prepare_bundled_tools(app: &AppHandle) {
    use std::os::unix::fs::PermissionsExt;
    let Ok(res) = app.path().resource_dir() else { return };
    let src = res.join("resources").join("mac");
    if !src.exists() {
        return;
    }
    // Files copied out of a downloaded .dmg carry the quarantine flag, which can block them from running.
    let _ = std::process::Command::new("xattr").args(["-dr", "com.apple.quarantine"]).arg(&src).status();
    let mut dirs = Vec::new();
    if let Ok(data) = app.path().app_data_dir() {
        let bin = data.join("bin");
        let from = src.join("yt-dlp");
        let to = bin.join("yt-dlp");
        if from.exists() && !to.exists() && std::fs::create_dir_all(&bin).is_ok() && std::fs::copy(&from, &to).is_ok() {
            let _ = std::fs::set_permissions(&to, std::fs::Permissions::from_mode(0o755));
            let _ = std::process::Command::new("xattr").args(["-d", "com.apple.quarantine"]).arg(&to).status();
        }
        dirs.push(bin);
    }
    dirs.push(src);
    let _ = BUNDLED_DIRS.set(dirs);
}

fn main() {
    tauri::Builder::default()
        // A second launch (for example a yoink:// link) hands its link to the running window instead.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .setup(|_app| {
            #[cfg(target_os = "macos")]
            prepare_bundled_tools(_app.handle());
            // The installer registers yoink:// too; this covers portable copies and AppImages.
            #[cfg(any(windows, target_os = "linux"))]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let _ = _app.deep_link().register_all();
            }
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("yproxy", |_ctx, request, responder| {
            let path = request.uri().path().to_string();
            tauri::async_runtime::spawn(async move { responder.respond(proxy_fetch(&path).await) });
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_notification::init())
        .manage(Jobs::default())
        .invoke_handler(tauri::generate_handler![
            probe, grab_frame,
            start_download,
            cancel_download,
            reveal,
            check_tools,
            update_ytdlp,
            default_dir,
            start_convert,
            list_encoders,
            delete_file,
            open_file,
            install_tools
        ])
        .run(tauri::generate_context!())
        .expect("error while running Yoink");
}

