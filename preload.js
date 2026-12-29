const { contextBridge, ipcRenderer } = require("electron");

// The only Spotify functions the page can use
contextBridge.exposeInMainWorld("spotify", {
  login: () => ipcRenderer.invoke("spotify:login"),
  search: (text) => ipcRenderer.invoke("spotify:search", text),
  album: (uri) => ipcRenderer.invoke("spotify:album", uri),
  play: (uri) => ipcRenderer.send("spotify:play", uri),
  onEvent: (callback) =>
    ipcRenderer.on("spotify:event", (_, event) => callback(event)),
  refresh: () => ipcRenderer.send("spotify:refresh"),
  seek: (positionMs) => ipcRenderer.send("spotify:seek", positionMs),
  control: (command) => ipcRenderer.send("spotify:control", command),
});
