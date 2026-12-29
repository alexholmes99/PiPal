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
ipcMain.handle("spotify:album", (_, uri) =>
  attempt(() => webapi.albumTracks(String(uri))),
);

// "queue" holds any tracks to line up after the one being played
ipcMain.on("spotify:play", (_, uri, queue = []) => {
  if (/^spotify:(track|album|playlist):[A-Za-z0-9]+$/.test(uri)) {
    soloist.send({ command: "activate" });
    soloist.send({ command: "play", uri });
    for (const next of queue) {
      if (/^spotify:track:[A-Za-z0-9]+$/.test(next)) {
        soloist.send({ command: "add_to_queue", uri: next });
      }
    }
  }
});

ipcMain.on("spotify:refresh", () => {
  soloist.send({ command: "get_auth_state" });
  soloist.send({ command: "get_state" });
});

const CONTROLS = ["play", "pause", "skip_next", "skip_prev"];

ipcMain.on("spotify:control", (_, command) => {
  if (CONTROLS.includes(command)) soloist.send({ command });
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
