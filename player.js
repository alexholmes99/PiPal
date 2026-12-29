const $ = (id) => document.getElementById(id);

let position = { position_ms: 0, timestamp_ms: Date.now(), speed: 0 };
let duration = 0;
let dragging = false;
let loggedIn;
let currentAlbum;

// openAlbum lives in search.js
$("cover").addEventListener("click", () => {
  if (currentAlbum) openAlbum(currentAlbum);
});

const format = (ms) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

function showTrack(item) {
  const info = item?.decorations ?? {};
  $("title").textContent = info.identity?.name ?? "Nothing playing";
  // Each artist is its own link to their page (openArtist lives in search.js)
  const artists = (info.creators ?? [])
    .map(({ entity }) => ({
      uri: entity.uri,
      name: entity.decorations?.identity?.name,
    }))
    .filter((artist) => artist.name);
  $("artist").replaceChildren(
    ...artists.flatMap((artist, i) => {
      const link = Object.assign(document.createElement("a"), {
        href: "#",
        textContent: artist.name,
      });
      link.addEventListener("click", (event) => {
        event.preventDefault();
        openArtist(artist);
      });
      return i ? [", ", link] : [link];
    }),
  );

  const covers = info.visual_identity?.cover ?? [];
  const cover = covers.find((c) => c.size === "large") ?? covers[0];
  $("cover").hidden = !cover;
  if (cover) $("cover").src = cover.url;
  $("backdrop").classList.toggle("visible", Boolean(cover));

  // Remember the song's album so tapping the cover can open it
  const parent = info.parent?.entity;
  currentAlbum = parent?.uri?.startsWith("spotify:album:")
    ? {
        uri: parent.uri,
        name: parent.decorations?.identity?.name,
        cover: cover?.url,
      }
    : null;

  duration = info.playback?.duration_ms ?? 0;
  $("seek").max = duration;
  $("seek").disabled = !duration;
  $("duration").textContent = format(duration);
}

// The playlist being played from, shown under the artist when there is one
let currentPlaylist;

function showContext(context) {
  const name = context?.decorations?.identity?.name;
  const isPlaylist = context?.uri?.startsWith("spotify:playlist:");
  const covers = context?.decorations?.visual_identity?.cover ?? [];
  currentPlaylist =
    isPlaylist && name
      ? {
          uri: context.uri,
          name,
          cover: (covers.find((c) => c.size === "large") ?? covers[0])?.url,
        }
      : null;
  $("context").textContent = currentPlaylist?.name ?? "";
  $("context").hidden = !currentPlaylist;
}

$("context").addEventListener("click", (event) => {
  event.preventDefault();
  // Fall back to the song's picture if the playlist didn't come with one
  const cover = currentPlaylist.cover ?? $("cover").getAttribute("src");
  openAlbum({ ...currentPlaylist, cover }, null);
});

// Shrinking the cover to 8x8 and stretching it leaves just its colours
const backdrop = $("backdrop").getContext("2d");
$("cover").addEventListener("load", () => {
  backdrop.drawImage($("cover"), 0, 0, 8, 8);
  $("backdrop").classList.add("visible");
});

// Picks the play/pause icon. Text is only shown for problems such as being offline.
function showStatus(status) {
  const playing = status === "playing" || status === "buffering";
  const routine = ["playing", "paused", "buffering", "idle"].includes(status);
  $("status").textContent = routine ? "" : status;
  $("toggle").classList.toggle("playing", playing);
  $("toggle").ariaLabel = playing ? "Pause" : "Play";
}

// The shuffle buttons (here and on the album screen) show one shared setting,
// which only changes once Soloist reports it
const shuffleButtons = document.querySelectorAll("#shuffle");

function showShuffle(options) {
  if (!options) return;
  for (const button of shuffleButtons) {
    button.setAttribute("aria-pressed", Boolean(options.shuffle));
  }
}

// The album screen's shuffle button also starts playing (see search.js)
$("shuffle").addEventListener("click", () => {
  window.spotify.shuffle($("shuffle").getAttribute("aria-pressed") !== "true");
});

// Soloist sends position only on changes, so work out the time in between
function tick() {
  if (dragging) return;
  const elapsed = (Date.now() - position.timestamp_ms) * position.speed;
  const now = Math.max(0, Math.min(position.position_ms + elapsed, duration));
  $("seek").value = now;
  $("elapsed").textContent = format(now);
}

window.spotify.onEvent((event) => {
  switch (event.type) {
    case "auth_state":
      // refresh() triggers another auth_state, so only act when login changes
      if (event.logged_in === loggedIn) break;
      loggedIn = event.logged_in;
      $("status").textContent = loggedIn
        ? ""
        : "Select PiPal in your Spotify app";
      if (loggedIn) window.spotify.refresh();
      break;
    case "playback_state":
      showTrack(event.item);
      showContext(event.context);
      showShuffle(event.options);
      position = event.position ?? position;
      showStatus(event.status);
      break;
    case "options_changed":
      showShuffle(event.options);
      break;
    case "context_changed":
      showContext(event.context);
      break;
    case "track_changed":
      showTrack(event.item);
      break;
    case "position_sync":
      position = event.position;
      break;
    case "playback_changed":
      showStatus(event.status);
      break;
    case "disconnected":
      loggedIn = undefined;
      showTrack(null);
      showContext(null);
      position = { position_ms: 0, timestamp_ms: Date.now(), speed: 0 };
      showStatus("Soloist offline");
      break;
  }
  tick();
});

$("seek").addEventListener("input", () => {
  dragging = true;
  $("elapsed").textContent = format($("seek").valueAsNumber);
});

$("seek").addEventListener("change", () => {
  const target = $("seek").valueAsNumber;
  window.spotify.seek(target);
  // Hold the new spot until Soloist confirms with position_sync
  position = { ...position, position_ms: target, timestamp_ms: Date.now() };
  dragging = false;
});

$("prev").addEventListener("click", () => window.spotify.control("skip_prev"));
$("next").addEventListener("click", () => window.spotify.control("skip_next"));
$("toggle").addEventListener("click", () => {
  const playing = $("toggle").classList.contains("playing");
  window.spotify.control(playing ? "pause" : "play");
});

setInterval(tick, 500);
window.spotify.refresh();

// Choosing anything in the taskbar closes it
$("taskbar").addEventListener("click", () => $("taskbar").hidePopover());

// Swiping in from the right edge also opens the taskbar
const edge = document.body.appendChild(document.createElement("div"));
edge.id = "swipe-edge";
let swipeStart = null;

edge.addEventListener("pointerdown", (event) => {
  swipeStart = event.clientX;
  edge.setPointerCapture(event.pointerId); // follow a mouse beyond the strip
});
edge.addEventListener("pointerup", ({ clientX }) => {
  // Opened after this tap has finished, or it would count as a tap outside
  // the menu and close it again
  if (swipeStart - clientX > 40) setTimeout(() => $("taskbar").showPopover());
});
