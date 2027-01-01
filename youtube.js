// Turns a pasted link into a YouTube page, and reads that page to see whether
// it's live. This runs on the server because browsers can't read youtube.com
// pages from another site.

const HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
  "gaming.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"]);
const VIDEO_ID = /^[\w-]{11}$/;

// Returns { page, channel } or { error }. `page` is always built here from
// checked parts, so the server never fetches an address someone typed.
export function parseLink(text) {
  let link = String(text ?? "").trim();
  if (!link) return { error: "Paste a YouTube link first." };
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(link)) link = "https://" + link;

  let url;
  try { url = new URL(link); } catch { return { error: "That isn't a valid link." }; }
  if (!/^https?:$/.test(url.protocol)) return { error: "That isn't a valid link." };

  const parts = url.pathname.split("/").filter(Boolean);
  let id;
  if (url.hostname === "youtu.be") {
    id = parts[0] ?? "";
  } else if (!HOSTS.has(url.hostname)) {
    return { error: "That isn't a YouTube link." };
  } else if (parts[0] === "watch") {
    id = url.searchParams.get("v") ?? "";
  } else if (["live", "embed", "shorts", "v"].includes(parts[0])) {
    id = parts[1] ?? "";
  } else if (/^@[^/]+$/.test(parts[0] ?? "") || /^%40.+/i.test(parts[0] ?? "")) {
    return { page: `https://www.youtube.com/${parts[0]}/live`, channel: true };
  } else if (["channel", "c", "user"].includes(parts[0]) && parts[1]) {
    return { page: `https://www.youtube.com/${parts[0]}/${parts[1]}/live`, channel: true };
  } else {
    return { error: "That YouTube link isn't a video or a channel." };
  }
  if (!VIDEO_ID.test(id)) return { error: "That YouTube link is malformed: its video ID is missing or wrong." };
  return { page: `https://www.youtube.com/watch?v=${id}`, channel: false };
}

// Pulls the player's JSON out of a watch page by matching braces.
export function playerResponse(html) {
  const start = /ytInitialPlayerResponse\s*=\s*(?=\{)/.exec(html);
  if (!start) return null;
  const from = start.index + start[0].length;
  let depth = 0, inString = false;
  for (let i = from; i < html.length; i++) {
    const c = html[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      try { return JSON.parse(html.slice(from, i + 1)); } catch { return null; }
    }
  }
  return null;
}

// status: "live"     playable here
//         "not-live" YouTube says it isn't live, or can't be embedded
//         "unknown"  couldn't tell (network trouble, or YouTube wants a login)
export function readPlayer(player, channel) {
  const video = player?.videoDetails;
  const play = player?.playabilityStatus ?? {};
  if (!video) {
    if (play.status === "LOGIN_REQUIRED") {
      return { status: "unknown", message: `YouTube wouldn't say if it's live: ${play.reason ?? "it wants a login"}.`.replace("..", ".") };
    }
    if (play.status === "ERROR") return { status: "not-live", message: "That video doesn't exist or is private." };
    if (channel) return { status: "not-live", message: "That channel isn't live right now." };
    return { status: "unknown", message: "Couldn't read that page from YouTube. Try again." };
  }

  const micro = player.microformat?.playerMicroformatRenderer;
  const live = micro?.liveBroadcastDetails?.isLiveNow ?? video.isLive ?? false;
  if (!live) {
    const message =
      video.isUpcoming ? "That livestream hasn't started yet." :
      video.isLiveContent ? "That livestream has ended." :
      channel ? "That channel isn't live right now." :
      "That's a regular video, not a livestream.";
    return { status: "not-live", message };
  }
  if (play.status === "LOGIN_REQUIRED") return { status: "not-live", message: "That livestream needs a YouTube login, so it can't play here." };
  if (play.playableInEmbed === false) return { status: "not-live", message: "That livestream's owner doesn't let it play on other sites." };
  return { status: "live", id: video.videoId, title: video.title, channel: video.author };
}

export async function check(text) {
  const link = parseLink(text);
  if (link.error) return { status: "malformed", message: link.error };
  try {
    const res = await fetch(link.page, {
      signal: AbortSignal.timeout(12000),
      headers: {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
        "Accept-Language": "en-US,en",
        Cookie: "SOCS=CAI", // skips the cookie-consent page shown in Europe
      },
    });
    if (res.status === 404) {
      return { status: "not-live", message: `That ${link.channel ? "channel" : "video"} doesn't exist.` };
    }
    if (!res.ok) return { status: "unknown", message: `YouTube answered with an error (${res.status}). Try again in a bit.` };
    return readPlayer(playerResponse(await res.text()), link.channel);
  } catch {
    return { status: "unknown", message: "Couldn't reach YouTube. Check your connection." };
  }
}
