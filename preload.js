const { contextBridge, ipcRenderer } = require("electron");

// The only Spotify functions the page can use
contextBridge.exposeInMainWorld("spotify", {
  login: () => ipcRenderer.invoke("spotify:login"),
  search: (text) => ipcRenderer.invoke("spotify:search", text),
  artist: (uri, name) => ipcRenderer.invoke("spotify:artist", uri, name),
  album: (uri) => ipcRenderer.invoke("spotify:album", uri),
  user: () => ipcRenderer.invoke("spotify:user"),
  play: (uri, queue) => ipcRenderer.send("spotify:play", uri, queue),
  playFrom: (context, track) =>
    ipcRenderer.send("spotify:play-from", context, track),
  shuffle: (enabled) => ipcRenderer.send("spotify:shuffle", enabled),
  queue: () => ipcRenderer.send("spotify:queue"),
  addToQueue: (uri) => ipcRenderer.send("spotify:add-to-queue", uri),
  onEvent: (callback) =>
    ipcRenderer.on("spotify:event", (_, event) => callback(event)),
  refresh: () => ipcRenderer.send("spotify:refresh"),
  seek: (positionMs) => ipcRenderer.send("spotify:seek", positionMs),
  control: (command) => ipcRenderer.send("spotify:control", command),
});
