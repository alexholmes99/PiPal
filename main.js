const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const soloist = require("./soloist");
const webapi = require("./webapi");

const attempt = async (task) => {
  try {
    return (await task()) ?? {};
  } catch (error) {
    return { error: error.message };
  }
};

ipcMain.handle("spotify:login", () => attempt(webapi.login));
ipcMain.handle("spotify:search", (_, text) =>
  attempt(() => webapi.search(String(text))),
);

ipcMain.handle("spotify:artist", (_, uri, name) =>
  attempt(() => webapi.artistPage(String(uri), String(name))),
);
ipcMain.handle("spotify:user", () => attempt(() => webapi.userPage()));
ipcMain.handle("spotify:album", (_, uri) =>
  attempt(() => webapi.albumTracks(String(uri))),
);

const TRACK = /^spotify:track:[A-Za-z0-9]+$/;
const LIST = /^spotify:(album|playlist):[A-Za-z0-9]+$/;

// The Web API chooses what plays; Soloist plays it and handles the controls.
// "body" is Spotify's description of what to play.
async function startPlayback(body, fallbackUri) {
  soloist.send({ command: "activate" });
  try {
    await webapi.startPlayback(body);
  } catch (error) {
    // Still play something, just without the rest of the list
    console.warn(error.message);
    soloist.send({ command: "play", uri: fallbackUri });
  }
}

// "queue" holds any songs to play after a single track
ipcMain.on("spotify:play", (_, uri, queue = []) => {
  if (LIST.test(uri)) startPlayback({ context_uri: uri }, uri);
  else if (TRACK.test(uri)) {
    const uris = [uri, ...queue.filter((next) => TRACK.test(next))];
    startPlayback({ uris }, uri);
  }
});

// A song tapped inside a list: play the list from there, so Next carries on.
// "context" is a playlist or album, or an array of songs.
ipcMain.on("spotify:play-from", (_, context, track) => {
  if (!TRACK.test(track)) return;
  let list;
  if (Array.isArray(context)) {
    list = { uris: context.filter((uri) => TRACK.test(uri)) };
  } else if (LIST.test(context)) {
    list = { context_uri: context };
  } else return;
  startPlayback({ ...list, offset: { uri: track } }, track);
});

ipcMain.on("spotify:queue", () => soloist.send({ command: "get_queue" }));

ipcMain.on("spotify:add-to-queue", (_, uri) => {
  if (!TRACK.test(uri)) return;
  soloist.send({ command: "activate" });
  soloist.send({ command: "add_to_queue", uri });
});

ipcMain.on("spotify:refresh", () => {
  soloist.send({ command: "get_auth_state" });
  soloist.send({ command: "get_state" });
});

const CONTROLS = ["play", "pause", "skip_next", "skip_prev"];

ipcMain.on("spotify:control", (_, command) => {
  if (CONTROLS.includes(command)) soloist.send({ command });
});

ipcMain.on("spotify:shuffle", (_, enabled) => {
  // PiPal may not be the active player yet when shuffle-playing a list
  soloist.send({ command: "activate" });
  soloist.send({ command: "set_shuffle", enabled: Boolean(enabled) });
});

ipcMain.on("spotify:seek", (_, ms) => {
  if (Number.isFinite(ms) && ms >= 0) {
    soloist.send({ command: "seek", position_ms: Math.round(ms) });
  }
});

function createWindow() {
  // 800x480 matches the official 7" Raspberry Pi touchscreen
  const win = new BrowserWindow({
    width: 800,
    height: 480,
    useContentSize: true,
    backgroundColor: "#0e0e10",
    webPreferences: { preload: path.join(__dirname, "preload.js") },
  });

  win.loadFile(path.join(__dirname, "index.html"));
}

app.whenReady().then(() => {
  createWindow();

  soloist.start((event) => {
    // Remember playlists as they play, for sorting on the user page
    if (event.type === "context_changed" || event.status === "playing") {
      webapi.notePlayed(event.context?.uri);
    }
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send("spotify:event", event);
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("will-quit", soloist.stop);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
