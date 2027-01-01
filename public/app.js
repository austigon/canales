// Canales: keeps a list of livestreams and switches between them on a timer.

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const MIN_SECONDS = 5;
const SKIP_MS = 10 * 60 * 1000; // leave a stream alone this long after the player fails on it

// ---- Saved state -------------------------------------------------------------
// streams: [{ key, url, id, title, channel }]. `url` is what was pasted. A
// channel link gets a new `id` each time the channel starts a new stream.
const state = { streams: [], current: null, mode: "order", every: 10, unit: 60, closed: false };
try { Object.assign(state, JSON.parse(localStorage.getItem("canales"))); } catch {}
function save() {
  try { localStorage.setItem("canales", JSON.stringify(state)); } catch {}
}

// ---- This visit only ---------------------------------------------------------
const notes = new Map();     // key -> why a stream can't play
const skipUntil = new Map(); // key -> time
const shown = new Set();     // what the current shuffle round has shown
let onScreen = null;         // key of the stream in the player
let pending = null;          // key of the stream being checked
let nextAt = null;           // when to switch
let job = 0;                 // a newer switch cancels an older one
let drag = null;

const find = (key) => state.streams.find((s) => s.key === key);
const cycling = () => state.mode !== "stay";

async function check(url) {
  try {
    const res = await fetch("/api/check?url=" + encodeURIComponent(url));
    if (!res.ok) throw new Error(res.status);
    return await res.json();
  } catch {
    return { status: "unknown", message: "The Canales server isn't answering. Is it still running?" };
  }
}

// ---- Player ------------------------------------------------------------------
// YouTube's API calls window.onYouTubeIframeAPIReady when it has loaded.
let player = null;
const playerReady = new Promise((resolve, reject) => {
  window.onYouTubeIframeAPIReady = () => {
    const p = new YT.Player("player", {
      width: "100%", height: "100%",
      // Muted, because browsers block autoplay with sound. fs: 0 hides YouTube's
      // own fullscreen button, which would cover the sidebar.
      playerVars: { autoplay: 1, mute: 1, fs: 0, playsinline: 1, rel: 0, origin: location.origin },
      events: {
        onReady: () => { player = p; resolve(p); },
        onError: () => lost("Won't play here.", true),
        onStateChange: (e) => { if (e.data === YT.PlayerState.ENDED) lost("Ended."); },
      },
    });
  };
  const script = document.createElement("script");
  script.src = "https://www.youtube.com/iframe_api";
  script.onerror = reject;
  document.head.append(script);
});
playerReady.catch(() => {
  $("stage-message").textContent = "Couldn't load YouTube's player. Check your connection or ad blocker, then reload.";
});

// The stream on screen stopped working.
function lost(note, skip) {
  const key = onScreen;
  if (!key) return;
  notes.set(key, note);
  if (skip) skipUntil.set(key, Date.now() + SKIP_MS);
  if (cycling()) advance();
  else render();
}

// ---- Switching ---------------------------------------------------------------
function shuffled(items) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// What to try next, best first. Shuffle shows everything once before repeating.
function upcoming(from) {
  const list = state.streams;
  const turned = [...list.slice(from), ...list.slice(0, from)]
    .filter((s) => s.key !== onScreen && !(skipUntil.get(s.key) > Date.now()));
  if (state.mode !== "shuffle") return turned;
  const fresh = turned.filter((s) => !shown.has(s.key));
  if (!fresh.length) shown.clear();
  return [...shuffled(fresh), ...shuffled(turned.filter((s) => !fresh.includes(s)))];
}

function advance(from = state.streams.findIndex((s) => s.key === state.current) + 1) {
  return switchTo(upcoming(from));
}

// Plays the first of these that's live. The old stream stays up meanwhile.
async function switchTo(candidates) {
  const mine = ++job;
  nextAt = null;
  for (const s of candidates) {
    if (!find(s.key)) continue;
    pending = s.key;
    render();
    const result = await check(s.url);
    if (mine !== job) return;
    if (!find(s.key)) continue;
    if (result.status === "not-live" || result.status === "malformed") {
      notes.set(s.key, result.message);
      continue;
    }
    // "unknown" is played anyway: the player will say if it really can't.
    if (result.status === "live") Object.assign(s, { id: result.id, title: result.title, channel: result.channel });
    let p;
    try { p = await playerReady; } catch { break; }
    if (mine !== job) return;
    if (!find(s.key)) continue;
    notes.delete(s.key);
    skipUntil.delete(s.key);
    shown.add(s.key);
    onScreen = state.current = s.key;
    p.loadVideoById(s.id);
    break;
  }
  pending = null;
  restartTimer();
  save();
  render();
}

function restartTimer() {
  nextAt = cycling() && state.streams.length ? Date.now() + state.every * state.unit * 1000 : null;
}

setInterval(() => {
  if (nextAt && Date.now() >= nextAt && !drag) advance();
  showStatus();
}, 500);

// ---- Drawing -----------------------------------------------------------------
function el(tag, className, text, props = {}) {
  const node = Object.assign(document.createElement(tag), { className, ...props });
  if (text != null) node.textContent = text;
  return node;
}

function clock(ms) {
  const t = Math.max(0, Math.ceil(ms / 1000));
  const two = (n) => String(n).padStart(2, "0");
  const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60;
  return h ? `${h}:${two(m)}:${two(t % 60)}` : `${m}:${two(t % 60)}`;
}

function setText(node, text) { if (node.textContent !== text) node.textContent = text; }

function showStatus() {
  const many = state.streams.length > 1;
  setText($("status"),
    pending ? "checking…" :
    !state.streams.length ? "" :
    !cycling() ? "staying on this one" :
    many && nextAt ? `next in ${clock(nextAt - Date.now())}` : "");
  $("next").hidden = !many;
  // Also catches a mute made with YouTube's own controls.
  if (player) setText($("sound"), player.isMuted() ? "sound on" : "sound off");
}

function render() {
  if (drag) return; // redrawn when the drag ends
  const focused = document.activeElement?.closest?.("#list li")?.dataset.key;
  const focusedClass = document.activeElement?.classList[0];

  $("list").replaceChildren(...state.streams.map((s) => {
    const li = el("li", s.key === onScreen ? "current" : "");
    li.dataset.key = s.key;
    const pick = el("button", "pick link", s.title, { type: "button" });
    if (s.key === onScreen) pick.setAttribute("aria-current", "true");
    const note = notes.get(s.key);
    pick.append(el("span", note ? "small warn" : "small gray", note ?? s.channel));
    li.append(
      el("button", "grip", "⋮⋮", { type: "button", title: "Drag to reorder (or use the up and down keys)", ariaLabel: `Move ${s.title}` }),
      pick,
      el("button", "remove link", "×", { type: "button", title: "Remove", ariaLabel: `Remove ${s.title}` }),
    );
    return li;
  }));
  if (focused) $("list").querySelector(`[data-key="${focused}"] .${focusedClass}`)?.focus();

  for (const radio of $("settings").elements.mode) radio.checked = radio.value === state.mode;
  $("interval").classList.toggle("off", !cycling());
  $("stage").classList.toggle("empty", !onScreen);
  if (!onScreen) {
    $("stage-message").textContent =
      !state.streams.length ? "Paste a YouTube livestream link in the sidebar to start." :
      pending ? "Checking what's live…" : "Nothing in the list to show right now.";
  }
  const s = find(onScreen);
  document.title = s ? `${s.title} · Canales` : "Canales";
  showStatus();
}

// ---- List: pick, remove, reorder ----------------------------------------------
$("list").addEventListener("click", (e) => {
  const key = e.target.closest("li")?.dataset.key;
  if (!key) return;
  if (e.target.closest(".remove")) remove(key);
  else if (e.target.closest(".pick")) {
    if (key === onScreen && !notes.has(key)) { job++; pending = null; restartTimer(); render(); }
    else switchTo([find(key)]);
  }
});

function remove(key) {
  const at = state.streams.findIndex((s) => s.key === key);
  state.streams.splice(at, 1);
  for (const store of [notes, skipUntil, shown]) store.delete(key);
  if (state.current === key) state.current = null;
  if (onScreen === key) {
    onScreen = null;
    player?.stopVideo();
    advance(at); // whatever moved into its place
  }
  save();
  render();
}

function move(key, by) {
  const at = state.streams.findIndex((s) => s.key === key), to = at + by;
  if (to < 0 || to >= state.streams.length) return;
  state.streams.splice(to, 0, ...state.streams.splice(at, 1));
  save();
  render();
}

$("list").addEventListener("keydown", (e) => {
  const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (!by || !e.target.matches(".grip")) return;
  e.preventDefault();
  move(e.target.closest("li").dataset.key, by);
});

// A mouse can drag the whole row; a finger uses the grip, so the list can scroll.
$("list").addEventListener("pointerdown", (e) => {
  const li = e.target.closest("li");
  if (!li || e.button !== 0 || e.target.closest(".remove")) return;
  if (e.pointerType !== "mouse" && !e.target.closest(".grip")) return;
  const list = $("list"), startY = e.clientY;
  let y = startY, scroller = null;

  const place = () => {
    const others = [...list.children].filter((c) => c !== li);
    const before = others.find((c) => {
      const box = c.getBoundingClientRect();
      return y < box.top + box.height / 2;
    }) ?? null;
    if (li.nextElementSibling !== before) list.insertBefore(li, before);
  };
  const onMove = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    y = ev.clientY;
    if (!drag) {
      if (Math.abs(y - startY) < 5 || !li.isConnected) return;
      drag = li;
      // The list holds the pointer, since the row itself moves in the page.
      // This also keeps the drop from counting as a click on the row.
      list.setPointerCapture(e.pointerId);
      li.classList.add("held");
      document.body.classList.add("dragging");
      scroller = setInterval(() => { // scroll a long list near its edges
        const edge = y < 40 ? -8 : y > innerHeight - 40 ? 8 : 0;
        if (edge) { $("side").scrollTop += edge; place(); }
      }, 16);
    }
    place();
  };
  const onEnd = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onEnd);
    window.removeEventListener("pointercancel", onEnd);
    clearInterval(scroller);
    if (!drag) return;
    const order = [...list.children].map((c) => c.dataset.key);
    state.streams.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    drag = null;
    document.body.classList.remove("dragging");
    save();
    render();
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onEnd);
  window.addEventListener("pointercancel", onEnd);
});

// ---- Adding ------------------------------------------------------------------
function say(text, warn) {
  $("add-message").textContent = text;
  $("add-message").classList.toggle("warn", !!warn);
}

let adding = false;
$("add").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (adding) return;
  const url = $("url").value.trim();
  const button = $("add").querySelector("button");
  adding = button.disabled = $("url").readOnly = true;
  say("checking…");
  const result = await check(url);
  adding = button.disabled = $("url").readOnly = false;

  if (result.status !== "live") return say(result.message, true);
  if (state.streams.some((s) => s.id === result.id)) return say("That livestream is already in the list.", true);
  const stream = { key: crypto.randomUUID(), url, id: result.id, title: result.title, channel: result.channel };
  state.streams.push(stream);
  $("url").value = "";
  say("");
  save();
  render();
  $("add").scrollIntoView({ block: "nearest" });
  if (!onScreen && !pending) switchTo([stream]);
});
// Pasting into the empty box adds straight away.
$("url").addEventListener("paste", () => {
  if (!$("url").value) setTimeout(() => $("add").requestSubmit());
});
$("url").addEventListener("input", () => { if (!adding) say(""); });

// ---- Controls ----------------------------------------------------------------
$("settings").addEventListener("submit", (e) => e.preventDefault());
$("settings").addEventListener("change", (e) => {
  if (e.target.name === "mode") {
    state.mode = e.target.value;
    shown.clear();
    if (onScreen) shown.add(onScreen);
  } else {
    const unit = Number($("unit").value);
    const every = Number($("every").value);
    if (every > 0) Object.assign(state, { unit, every: Math.max(every, MIN_SECONDS / unit) });
    showInterval();
  }
  if (!pending) restartTimer();
  save();
  render();
});
function showInterval() {
  $("every").value = Number(state.every.toFixed(4));
  $("unit").value = state.unit;
}

$("next").addEventListener("click", () => advance());

$("sound").addEventListener("click", () => {
  if (!player) return;
  const on = player.isMuted();
  if (on) player.unMute(); else player.mute();
  setText($("sound"), on ? "sound off" : "sound on");
});

function showLight() { $("light").textContent = root.dataset.light === "off" ? "light on" : "light off"; }
$("light").addEventListener("click", () => {
  root.dataset.light = root.dataset.light === "off" ? "" : "off";
  try { localStorage.setItem("canales-light", root.dataset.light); } catch {}
  showLight();
});

function setClosed(closed) {
  state.closed = closed;
  document.body.classList.toggle("closed", closed);
  $("tab").textContent = closed ? "▸" : "◂";
  $("tab").title = closed ? "Show the list (S)" : "Hide the list (S)";
  $("tab").setAttribute("aria-label", $("tab").title);
  $("tab").setAttribute("aria-expanded", String(!closed));
  save();
}
$("tab").addEventListener("click", () => setClosed(!state.closed));

// Going fullscreen tucks the sidebar away; leaving puts it back as it was.
let closedBefore = false;
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else root.requestFullscreen().catch(() => {});
}
$("fullscreen").addEventListener("click", toggleFullscreen);
$("fullscreen").hidden = !document.fullscreenEnabled;
document.addEventListener("fullscreenchange", () => {
  const full = !!document.fullscreenElement;
  if (full) closedBefore = state.closed;
  setClosed(full || closedBefore);
  $("fullscreen").textContent = full ? "exit fullscreen" : "fullscreen";
});

document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.matches("input:not([type=radio]), select")) return;
  const key = e.key.toLowerCase();
  if (key === "s") setClosed(!state.closed);
  else if (key === "f") toggleFullscreen();
  else if (key === "n" && state.streams.length > 1) advance();
});

// ---- Start -------------------------------------------------------------------
showLight();
showInterval();
setClosed(state.closed);
render();
const last = find(state.current);
if (last) switchTo(cycling() ? [last, ...upcoming(state.streams.indexOf(last) + 1).filter((s) => s !== last)] : [last]);
else if (state.streams.length) advance(0);
