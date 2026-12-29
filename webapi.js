// Spotify Web API login (PKCE) and search (main process only).
const { app, safeStorage, shell } = require("electron");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const path = require("path");

const CLIENT_ID = "0d031cc853c44fc1ab1e79a8c950846b"; // public, safe to commit
const REDIRECT_URI = "http://127.0.0.1:8888/callback";

let access; // { token, expires }
let server;

// Renamed when new permissions are needed, so that you're asked to log in again
const tokenFile = () => path.join(app.getPath("userData"), "spotify-token-2");

function saveRefreshToken(token) {
  const data = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(token)
    : Buffer.from(token);
  fs.writeFileSync(tokenFile(), data, { mode: 0o600 });
}

function loadRefreshToken() {
  try {
    const data = fs.readFileSync(tokenFile());
    return safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(data)
      : data.toString();
  } catch {
    return null;
  }
}

async function requestToken(params) {
  const response = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: CLIENT_ID, ...params }),
  });
  const json = await response.json();
  if (!response.ok) {
    // The saved login is no longer valid, so ask the user to log in again
    if (json.error === "invalid_grant") fs.rmSync(tokenFile(), { force: true });
    throw new Error(json.error_description ?? json.error);
  }
  access = {
    token: json.access_token,
    expires: Date.now() + (json.expires_in - 60) * 1000,
  };
  if (json.refresh_token) saveRefreshToken(json.refresh_token);
}

// Opens the browser and waits for Spotify to redirect back to this machine
function login() {
  server?.close();
  const verifier = crypto.randomBytes(64).toString("base64url");
  const state = crypto.randomBytes(16).toString("base64url");

  return new Promise((resolve, reject) => {
    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, REDIRECT_URI);
      if (
        url.pathname !== "/callback" ||
        url.searchParams.get("state") !== state
      ) {
        res.writeHead(404).end();
        return;
      }
      try {
        const code = url.searchParams.get("code");
        if (!code) throw new Error("Login was declined");
        await requestToken({
          grant_type: "authorization_code",
          code,
          redirect_uri: REDIRECT_URI,
          code_verifier: verifier,
        });
        res.end("Logged in. You can close this tab and return to PiPal.");
        resolve();
      } catch (error) {
        res.end("Login failed. Return to PiPal and try again.");
        reject(error);
      }
      clearTimeout(timeout);
      server.close();
    });

    const timeout = setTimeout(
      () => {
        server.close();
        reject(new Error("Login timed out"));
      },
      5 * 60 * 1000,
    );

    server.on("error", reject);
    server.listen(8888, "127.0.0.1", () => {
      const query = new URLSearchParams({
        client_id: CLIENT_ID,
        response_type: "code",
        redirect_uri: REDIRECT_URI,
        scope:
          "user-read-recently-played playlist-read-private user-read-playback-state user-modify-playback-state",
        state,
        code_challenge_method: "S256",
        code_challenge: crypto
          .createHash("sha256")
          .update(verifier)
          .digest("base64url"),
      });
      shell.openExternal(`https://accounts.spotify.com/authorize?${query}`);
    });
  });
}

// Returns false if the user needs to log in
async function ensureToken() {
  if (access && Date.now() <= access.expires) return true;
  const refreshToken = loadRefreshToken();
  if (!refreshToken) return false;
  await requestToken({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  return true;
}

// Numbered by position in the playlist. Very long ones stop at 200 songs, to
// keep the screen quick.
async function playlistTracks(id) {
  if (!(await ensureToken())) throw new Error("Log in by searching again");
  const items = [];
  for (let offset = 0; offset < 200; offset += 50) {
    const page = await apiGet(
      `playlists/${id}/items?limit=50&offset=${offset}`,
    );
    page.items.forEach((entry, i) => {
      const t = entry.item ?? entry.track;
      // Skips podcast episodes, local files and removed songs
      if (!t?.uri?.startsWith("spotify:track:")) return;
      items.push({
        type: "track",
        uri: t.uri,
        name: t.name,
        detail: t.artists.map((a) => a.name).join(", "),
        number: offset + i + 1,
      });
    });
    if (!page.next) break;
  }
  return { items };
}

// Tracks for the album screen, which also shows playlists
async function albumTracks(uri) {
  const playlist = /^spotify:playlist:([A-Za-z0-9]+)$/.exec(uri)?.[1];
  if (playlist) return playlistTracks(playlist);

  const id = /^spotify:album:([A-Za-z0-9]+)$/.exec(uri)?.[1];
  if (!id) throw new Error("Not an album");
  if (!(await ensureToken())) throw new Error("Log in by searching again");

  // Long albums arrive in pages, each linking to the next
  let url = `https://api.spotify.com/v1/albums/${id}/tracks?limit=50`;
  const items = [];
  while (url) {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${access.token}` },
    });
    if (!response.ok) {
      throw new Error(`Couldn't load the album (${response.status})`);
    }
    const json = await response.json();
    items.push(
      ...json.items.map((t) => ({
        type: "track",
        uri: t.uri,
        name: t.name,
        detail: t.artists.map((a) => a.name).join(", "),
        number: t.track_number,
      })),
    );
    url = json.next;
  }
  return { items };
}

async function search(text) {
  if (!(await ensureToken())) return { needsLogin: true };

  const query = new URLSearchParams({
    q: text,
    type: "artist,track,album,playlist",
    limit: "5",
    best_match: "true",
  });
  const response = await fetch(`https://api.spotify.com/v1/search?${query}`, {
    headers: { Authorization: `Bearer ${access.token}` },
  });
  if (!response.ok) throw new Error(`Search failed (${response.status})`);
  const json = await response.json();

  // Spotify can return null entries, particularly for playlists
  const list = (group) => (group?.items ?? []).filter(Boolean);
  const result = (item, detail, images) => ({
    type: item.type,
    uri: item.uri,
    name: item.name,
    detail,
    image: images?.at(-1)?.url,
    cover: images?.[0]?.url, // largest size, for the album screen
  });

  // Turns any kind of search result into a row for the screen
  const toRow = (item) => {
    const artists = item.artists?.map((a) => a.name).join(", ");
    const detail = { artist: "Artist", playlist: "Playlist" }[item.type];
    return result(item, detail ?? artists, item.album?.images ?? item.images);
  };

  // Spotify's single best result across all types goes first
  const best = list(json.best_match)[0];
  const rest = [json.tracks, json.artists, json.albums, json.playlists]
    .flatMap(list)
    .filter((item) => item.uri !== best?.uri);

  return {
    items: [
      ...(best ? [{ ...toRow(best), top: true }] : []),
      ...rest.map(toRow),
    ],
  };
}

async function apiGet(path) {
  const response = await fetch(`https://api.spotify.com/v1/${path}`, {
    headers: { Authorization: `Bearer ${access.token}` },
  });
  if (!response.ok) {
    const error = new Error(`Couldn't load from Spotify (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

const card = (type, item, detail, images) => ({
  type,
  uri: item.uri,
  name: item.name,
  detail,
  image: (images?.[1] ?? images?.[0])?.url, // medium size where there is one
  cover: images?.[0]?.url,
});

// Turns the play history into the albums, playlists and songs listened to
async function recentCards(history) {
  const seen = new Set();
  const entries = [];
  for (const { track, context } of history) {
    const playlist = context?.type === "playlist" ? context.uri : null;
    const album = context?.type === "album" ? track.album : null;
    const uri = playlist ?? album?.uri ?? track.uri;
    if (seen.has(uri)) continue;
    seen.add(uri);
    entries.push({ track, album, playlist });
  }

  return Promise.all(
    entries.slice(0, 12).map(async ({ track, album, playlist }) => {
      const artists = track.artists.map((a) => a.name).join(", ");
      if (album) return card("album", album, artists, album.images);
      if (playlist) {
        // The history only gives a playlist's address, so look up the rest.
        // Spotify's own playlists can't be read, so show the song instead.
        try {
          const found = await apiGet(`playlists/${playlist.split(":").pop()}`);
          return card("playlist", found, "Playlist", found.images);
        } catch {}
      }
      return card("track", track, artists, track.album.images);
    }),
  );
}

// PiPal's own record of when each playlist was played, as { id: time }
const playsFile = () =>
  path.join(app.getPath("userData"), "playlist-plays.json");

function loadPlays() {
  try {
    return JSON.parse(fs.readFileSync(playsFile()));
  } catch {
    return {};
  }
}

function notePlayed(uri) {
  const id = /^spotify:playlist:([A-Za-z0-9]+)$/.exec(uri)?.[1];
  if (!id) return;
  fs.writeFileSync(
    playsFile(),
    JSON.stringify({ ...loadPlays(), [id]: Date.now() }),
  );
}

async function userPage() {
  if (!(await ensureToken())) return { needsLogin: true };
  try {
    const [history, playlists] = await Promise.all([
      apiGet("me/player/recently-played?limit=50"),
      apiGet("me/playlists?limit=50"),
    ]);
    // When each playlist was last played, going by PiPal and Spotify's history
    const played = loadPlays();
    for (const { context, played_at } of history.items) {
      if (context?.type !== "playlist") continue;
      const id = context.uri.split(":").pop();
      played[id] = Math.max(played[id] ?? 0, Date.parse(played_at));
    }
    // Playlists never seen go last, keeping Spotify's order
    const when = ({ id }) => played[id] ?? 0;
    return {
      recent: await recentCards(history.items),
      playlists: playlists.items
        .filter(Boolean)
        .sort((a, b) => when(b) - when(a))
        .map((p) => card("playlist", p, p.owner?.display_name, p.images)),
    };
  } catch (error) {
    // A login from before these permissions were added is refused
    if (error.status === 401 || error.status === 403) {
      return { needsLogin: true };
    }
    throw error;
  }
}

// Spotify offers no top tracks here, so songs come from a filtered search
async function artistPage(uri, name) {
  const id = /^spotify:artist:([A-Za-z0-9]+)$/.exec(uri)?.[1];
  if (!id) throw new Error("Not an artist");
  if (!(await ensureToken())) throw new Error("Log in by searching again");

  const query = new URLSearchParams({
    q: `artist:"${name}"`,
    type: "track",
    limit: "10",
  });
  const [artist, found, released] = await Promise.all([
    apiGet(`artists/${id}`),
    apiGet(`search?${query}`),
    apiGet(`artists/${id}/albums?include_groups=album&limit=10`),
  ]);

  const songs = found.tracks.items
    .filter((t) => t?.artists.some((a) => a.id === id))
    .slice(0, 5)
    .map((t) => ({
      type: "track",
      uri: t.uri,
      name: t.name,
      detail: t.album.name,
      image: t.album.images.at(-1)?.url,
    }));

  // The same album is often listed once per edition, so keep one of each name
  const unique = new Map(released.items.map((a) => [a.name.toLowerCase(), a]));
  const albums = [...unique.values()].map((a) => ({
    type: "album",
    uri: a.uri,
    name: a.name,
    detail: a.release_date.slice(0, 4),
    image: a.images.at(-1)?.url,
    medium: a.images[1]?.url ?? a.images[0]?.url, // for the artist page row
    cover: a.images[0]?.url,
  }));

  return { picture: artist.images[0]?.url, songs, albums };
}

// Starts playback on PiPal's own player
async function startPlayback(body) {
  if (!(await ensureToken())) throw new Error("Not logged in");
  const { devices } = await apiGet("me/player/devices");
  const device = devices.find((d) => d.name === "PiPal");
  if (!device) throw new Error("PiPal isn't listed as a Spotify device");
  const response = await fetch(
    `https://api.spotify.com/v1/me/player/play?device_id=${device.id}`,
    {
      method: "PUT",
      headers: { Authorization: `Bearer ${access.token}` },
      body: JSON.stringify(body),
    },
  );
  if (!response.ok) throw new Error(`Couldn't play (${response.status})`);
}

module.exports = {
  startPlayback,
  login,
  search,
  albumTracks,
  artistPage,
  userPage,
  notePlayed,
};
