// Translations. English is written in the HTML and the code; t() swaps in another language.
// Static text is translated in place when the page loads (tDom), dynamic text goes through t().
const LANG = (() => {
  let pick = "auto";
  try { pick = JSON.parse(localStorage.getItem("yoink.settings.v1") || "{}").lang || "auto"; } catch {}
  if (pick === "auto") pick = /^sl\b/i.test(navigator.language || "") ? "sl" : "en";
  return pick;
})();
document.documentElement.lang = LANG;

// Slovenian plural: 1 izsek, 2 izseka, 3/4 izseke, 5 izsekov (also 101, 102, …)
const plSl = (n, one, two, few, many) => {
  const m = n % 100;
  return m === 1 ? one : m === 2 ? two : m === 3 || m === 4 ? few : many;
};

const SL = {
  // --- page ---
  "Load": "Naloži",
  "Paste a link to get started": "Prilepi povezavo in začni",
  "Press": "Pritisni",
  "anywhere or drop a link on the window. If the link has a timestamp, the start time is filled in for you.": "kjerkoli ali povleci povezavo v okno. Če ima povezava čas, se začetek nastavi sam.",
  "Yoink needs yt-dlp and ffmpeg to download and cut videos.": "Yoink za prenos in rezanje potrebuje yt-dlp in ffmpeg.",
  "Install them": "Namesti ju",
  "Select all": "Izberi vse",
  "Open the whole playlist": "Odpri cel seznam",
  "Show every video in this playlist": "Pokaži vse videe s tega seznama",
  "Start": "Začetek",
  "Set": "Nastavi",
  "End": "Konec",
  "· empty means the end": "· prazno pomeni do konca",
  "Clip length": "Dolžina",
  "whole video": "cel video",
  "end is before start": "konec je pred začetkom",
  "Only this part": "Samo ta del",
  "Clear": "Počisti",
  "Add clip": "Dodaj izsek",
  "Skip sponsor parts": "Preskoči sponzorje",
  "Space": "Preslednica",
  "play ·": "predvajaj ·",
  "+ arrows 10 s ·": "+ puščice 10 s ·",
  "set start ·": "začetek ·",
  "set end ·": "konec ·",
  "add clip": "dodaj izsek",
  "add clip ·": "dodaj izsek ·",
  "save frame": "shrani kader",
  "Save frame": "Shrani kader",
  "Save the frame you see as a full-size PNG  [S]": "Shrani kader, ki ga vidiš, kot PNG v polni velikosti  [S]",
  "Saving frame…": "Shranjujem kader…",
  "This preview can't show frames. Play the video first, or use a site with a preview.": "Ta predogled ne kaže kadrov. Najprej predvajaj video ali uporabi stran s predogledom.",
  "Audio": "Zvok",
  "No sound": "Brez zvoka",
  "Quality": "Kakovost",
  "Best available": "Najboljša",
  "Codec": "Kodek",
  "Best quality": "Najboljša kakovost",
  "Native H.264 (max 1080p)": "Izvorni H.264 (do 1080p)",
  "Container": "Vsebnik",
  "Editing": "Urejanje",
  "Output": "Izhod",
  "As downloaded": "Brez pretvorbe",
  "H.264 MP4 for editing": "H.264 MP4 za montažo",
  "Vertical 9:16 MP4": "Pokončen 9:16 MP4",
  "Crop": "Obreži",
  "Left": "Levo",
  "Center": "Sredina",
  "Right": "Desno",
  "Size": "Velikost",
  "320 px wide": "320 px široko",
  "480 px wide": "480 px široko",
  "720 px wide": "720 px široko",
  "Encoder": "Kodirnik",
  "Near lossless": "Skoraj brez izgub",
  "High": "Visoka",
  "Smaller file": "Manjša datoteka",
  "Keep the original file": "Obdrži izvirno datoteko",
  "Cutting": "Rezanje",
  "Precision": "Natančnost",
  "Fast": "Hitro",
  "Exact": "Natančno",
  "Start before link time": "Začni pred časom v povezavi",
  "Save": "Shrani",
  "Folder": "Mapa",
  "File name": "Ime datoteke",
  "· yt-dlp template": "· predloga yt-dlp",
  "More options": "Več možnosti",
  "Skip sponsor segments": "Preskoči sponzorske dele",
  "YouTube only, from SponsorBlock: sponsors, self-promo and \"subscribe\" reminders. Cut from whole videos; shown in green on the timeline for clips.":
    "Samo YouTube, podatki iz SponsorBlocka: sponzorji, samopromocija in pozivi k naročnini. Pri celih videih se izrežejo, pri izsekih so zeleni na časovnici.",
  "Embed title and metadata": "Vdelaj naslov in metapodatke",
  "Embed thumbnail": "Vdelaj sličico",
  "Embed chapters": "Vdelaj poglavja",
  "Subtitles": "Podnapisi",
  "Subtitle languages": "Jeziki podnapisov",
  "Include auto-generated subtitles": "Tudi samodejni podnapisi",
  "Cookies from browser": "Piškotki iz brskalnika",
  "None": "Brez",
  "Command": "Ukaz",
  "Download": "Prenesi",
  "Downloads": "Prenosi",
  "Clear finished": "Počisti končane",
  "Nothing downloaded yet.": "Še nič prenesenega.",
  "Settings": "Nastavitve",
  "yt-dlp path": "Pot do yt-dlp",
  "· empty uses PATH": "· prazno uporabi PATH",
  "ffmpeg path": "Pot do ffmpeg",
  "Extra yt-dlp arguments": "Dodatni argumenti za yt-dlp",
  "Downloads at the same time": "Hkratni prenosi",
  "Speed limit per download": "Omejitev hitrosti na prenos",
  "Offer links I copy": "Ponudi kopirane povezave",
  "When Yoink comes to the front, it offers the video link on your clipboard.": "Ko Yoink pride v ospredje, ponudi povezavo iz odložišča.",
  "Notify me when downloads finish": "Obvesti me, ko so prenosi končani",
  "Only when Yoink isn't in front.": "Samo kadar Yoink ni v ospredju.",
  "Language": "Jezik",
  "Same as system": "Kot sistem",
  "Check for updates": "Preveri posodobitve",
  "Update yt-dlp": "Posodobi yt-dlp",
  "Done": "Zapri",
  "is available": "je na voljo",
  "Update now, it only takes a moment.": "Posodobi zdaj, traja le trenutek.",
  "Update": "Posodobi",
  "Load the link you copied?": "Naložim kopirano povezavo?",
  "Paste a link from YouTube or any other site": "Prilepi povezavo z YouTuba ali katerekoli druge strani",
  "Click to seek. Drag the handles to change start and end.": "Klikni za premik. Povleci ročici za začetek in konec.",
  "Back 10 s": "Nazaj 10 s",
  "Back 1 s": "Nazaj 1 s",
  "Play / pause (Space)": "Predvajaj / premor (preslednica)",
  "Forward 1 s": "Naprej 1 s",
  "Forward 10 s": "Naprej 10 s",
  "Use the player's current time  [I]": "Uporabi trenutni čas predvajalnika  [I]",
  "Use the player's current time  [O]": "Uporabi trenutni čas predvajalnika  [O]",
  "Jump to start": "Skoči na začetek",
  "Jump to end": "Skoči na konec",
  "end": "konec",
  "Add the selected part to the list, then pick the next one  [A]": "Dodaj izbrani del na seznam in izberi naslednjega  [A]",
  "Use a chapter as the selection": "Uporabi poglavje kot izbor",
  "Turn the selection into clips that leave out the sponsor parts": "Razdeli izbor na izseke brez sponzorskih delov",
  "No re-encode. The start snaps to the nearest keyframe, which can be a few seconds early.": "Brez ponovnega kodiranja. Začetek skoči na najbližji ključni okvir, lahko nekaj sekund prej.",
  "Re-encodes so the cut lands on the exact second. Slower.": "Ponovno kodira, da je rez točno na sekundo. Počasneje.",
  "Browse": "Prebrskaj",
  "The yt-dlp command that will run": "Ukaz yt-dlp, ki se bo zagnal",
  "e.g. --no-check-certificates": "npr. --no-check-certificates",
  "none": "brez",
  "Later": "Kasneje",
  "Not now": "Ne zdaj",
  // --- dynamic ---
  "Loading…": "Nalagam…",
  "Downloading…": "Prenašam…",
  "Playlist": "Seznam predvajanja",
  "Could not load this link.": "Te povezave ni bilo mogoče naložiti.",
  "This site's video can't be previewed here. You can still type the times by hand.": "Videa s te strani tu ni mogoče predvajati. Čase lahko še vedno vpišeš ročno.",
  "This stream is still live. Cutting parts works best after it ends.": "Prenos še poteka v živo. Rezanje deluje najbolje, ko se konča.",
  "YouTube is still processing this stream; only recent parts may be available.": "YouTube ta prenos še obdeluje, na voljo so morda le zadnji deli.",
  "LIVE NOW": "V ŽIVO",
  "Past livestream": "Pretekli prenos v živo",
  "Stream just ended (processing)": "Prenos se je pravkar končal (obdelava)",
  "End is before start.": "Konec je pred začetkom.",
  "That part is all sponsor.": "Ta del je ves sponzorski.",
  "Making GIF…": "Delam GIF…",
  "Cropping to 9:16…": "Obrezujem na 9:16…",
  "Converting for editing…": "Pretvarjam za montažo…",
  "Every chapter as its own clip": "Vsako poglavje kot svoj izsek",
  "Set a start or an end first.": "Najprej nastavi začetek ali konec.",
  "That part is already in the list.": "Ta del je že na seznamu.",
  "Download 1 video": "Prenesi 1 video",
  "End must be after start.": "Konec mora biti za začetkom.",
  "Pick a folder to save to.": "Izberi mapo za shranjevanje.",
  "Waiting for a free slot…": "Čaka v vrsti…",
  "Starting…": "Začenjam…",
  "Cancelled": "Preklicano",
  "Preparing…": "Pripravljam…",
  "Player not ready.": "Predvajalnik še ni pripravljen.",
  "Use seconds (27472) or h:mm:ss (7:37:52).": "Vpiši sekunde (27472) ali h:mm:ss (7:37:52).",
  "The new language shows next time you open Yoink.": "Nov jezik bo viden, ko naslednjič odpreš Yoink.",
  "Updating…": "Posodabljam…",
  "Running…": "Teče…",
  "Installing… (about a minute)": "Nameščam… (približno minuta)",
  "All set. Paste a link to start.": "Vse je pripravljeno. Prilepi povezavo.",
  "Install didn't finish. Check winget, or set the paths in Settings.": "Namestitev se ni končala. Preveri winget ali nastavi poti v Nastavitvah.",
  "You're on the latest version.": "Imaš najnovejšo različico.",
  "Couldn't reach the update server. Check your connection and try again.": "Strežnika za posodobitve ni bilo mogoče doseči. Preveri povezavo in poskusi znova.",
  "Wait for your downloads to finish first.": "Najprej počakaj, da se prenosi končajo.",
  "Installing…": "Nameščam…",
  "Update failed. Try again later.": "Posodobitev ni uspela. Poskusi kasneje.",
  "not found": "ni najden",
  "Download finished": "Prenos končan",
  "Opens in DaVinci and Premiere": "Odpre se v DaVinci in Premiere",
  "For Shorts, Reels, TikTok": "Za Shorts, Reels, TikTok",
  "15 fps, no sound": "15 fps, brez zvoka",
  "Cancel": "Prekliči",
  "Open": "Odpri",
  "Show in folder": "Pokaži v mapi",
  "Retry": "Poskusi znova",
  "Log": "Dnevnik",
  "Play from here": "Predvajaj od tu",
  "Edit: put it back on the timeline": "Uredi: vrni na časovnico",
  "Remove": "Odstrani",
  "Cut": "Izreži",
  "Open this video to cut a part of it": "Odpri video in izreži del",
  "see log": "glej dnevnik",
};

// Strings with numbers or names in them.
const SL_PATTERNS = [
  [/^Download (\d+) clips$/, (m, n) => `Prenesi ${n} ${plSl(+n, "izsek", "izseka", "izseke", "izsekov")}`],
  [/^Download (\d+) videos$/, (m, n) => `Prenesi ${n} ${plSl(+n, "video", "videa", "videe", "videov")}`],
  [/^(\d+) of (\d+) selected$/, (m, a, b) => `Izbranih ${a} od ${b}`],
  [/^(\d+) clips? · (.+) in total$/, (m, n, d) => `${n} ${plSl(+n, "izsek", "izseka", "izseki", "izsekov")} · skupaj ${d}`],
  [/^Chapters \((\d+)\)…$/, (m, n) => `Poglavja (${n})…`],
  [/^(.*)Chapter (\d+)$/, (m, a, n) => `${a}Poglavje ${n}`],
  [/^Added (\d+) chapters as clips\.$/, (m, n) => `Dodanih izsekov iz poglavij: ${n}.`],
  [/^Split into (\d+) clips? without the sponsor parts\.$/, (m, n) => `Razdeljeno na ${n} ${plSl(+n, "izsek", "izseka", "izseke", "izsekov")} brez sponzorjev.`],
  [/^(\d+) (?:videos|clips) added to Downloads\.$/, (m, n) => `Dodano med prenose: ${n}.`],
  [/^Finished: (.+)$/s, (m, x) => `Končano: ${x}`],
  [/^Download failed: (.+)$/s, (m, x) => `Prenos ni uspel: ${x}`],
  [/^Done · (.*)$/s, (m, x) => `Končano · ${x}`],
  [/^Failed · (.*)$/s, (m, x) => `Ni uspelo · ${t(x)}`],
  [/^Converting (\d+)%(.*)$/, (m, n, x) => `Pretvarjam ${n} %${x}`],
  [/^Downloading ([\d.]+)%(.*)$/, (m, n, x) => `Prenašam ${n} %${x.replace(" · ETA ", " · še ")}`],
  [/^Cutting (.+)$/, (m, x) => `Režem ${x}`],
  [/^Processing \((\w+)\)…$/, (m, x) => `Obdelujem (${x})…`],
  [/^now (.+)$/, (m, x) => `zdaj ${x}`],
  [/^Best \((\d+)p\)$/, (m, n) => `Najboljša (${n}p)`],
  [/^H\.264 only goes up to (\d+)p for this video, so you'll get \d+p\. Pick "Best quality" codec for (\d+)p\.$/,
    (m, a, b) => `H.264 gre pri tem videu le do ${a}p, zato dobiš ${a}p. Za ${b}p izberi kodek »Najboljša kakovost«.`],
  [/^Yoink needs (.+) to download and cut videos\.$/, (m, x) => `Yoink za prenos in rezanje potrebuje ${x.replace(" and ", " in ")}.`],
  [/^YouTube player error (\d+)\. .*$/, (m, n) => `Napaka predvajalnika YouTube ${n}. Čase lahko še vedno vpišeš ročno.`],
  [/^(\d+) downloads finished$/, (m, n) => `Končanih prenosov: ${n}`],
  [/^(\d+) downloaded, (\d+) failed$/, (m, a, b) => `Prenesenih ${a}, neuspelih ${b}`],
  [/^(\d+) downloads? failed$/, (m, n) => `Neuspelih prenosov: ${n}`],
  [/^(\d+) videos$/, (m, n) => `${n} ${plSl(+n, "video", "videa", "videi", "videov")}`],
];

// Pieces inside composed lines like "1080p · 0:12 → end (fast) · → GIF".
const SL_PARTS = [["whole video", "cel video"], ["video only", "samo video"], ["(fast)", "(hitro)"], ["(exact)", "(natančno)"], ["→ end", "→ konec"], ["Best ", "Najboljša "], ["Frame at ", "Kader pri "]];

function t(s) {
  if (LANG !== "sl" || s == null) return s;
  s = String(s);
  if (SL[s] != null) return SL[s];
  for (const [re, fn] of SL_PATTERNS) { const m = s.match(re); if (m) return fn(...m); }
  return s;
}
function tParts(s) {
  if (LANG !== "sl" || !s) return s;
  for (const [a, b] of SL_PARTS) s = s.split(a).join(b);
  return s;
}
// Translate text and tooltips under a node, keeping the spacing around each piece of text.
function tDom(root) {
  if (LANG === "en" || !root) return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const raw = n.nodeValue, key = raw.replace(/\s+/g, " ").trim();
    if (!key) continue;
    const out = t(key);
    if (out !== key) n.nodeValue = raw.slice(0, raw.length - raw.trimStart().length) + out + raw.slice(raw.trimEnd().length);
  }
  for (const el of root.querySelectorAll?.("[title], [placeholder]") || []) {
    for (const a of ["title", "placeholder"]) if (el.hasAttribute(a)) el.setAttribute(a, t(el.getAttribute(a)));
  }
}
tDom(document.body);
