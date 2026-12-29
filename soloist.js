// Runs Spotify Soloist and talks to its local WebSocket API (main process only).
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const ADDRESS = "127.0.0.1:9090";
const BINARY = path.join(__dirname, "bin", "soloist");

let socket;
let child;
let retryTimer;
let stopped = false;

function send(command) {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type: "command", ...command }));
  }
}

function connect(onEvent) {
  socket = new WebSocket(`ws://${ADDRESS}`);

  socket.addEventListener("message", ({ data }) => {
    onEvent(JSON.parse(data));
  });

  // A failed connection also emits "close", which handles the retry
  socket.addEventListener("error", () => {});

  socket.addEventListener("close", () => {
    if (stopped) return;
    onEvent({ type: "disconnected" });
    retryTimer = setTimeout(() => connect(onEvent), 2000);
  });
}

function start(onEvent) {
  if (fs.existsSync(BINARY)) {
    child = spawn(BINARY, ["--device-name", "PiPal", "--ws", ADDRESS], {
      stdio: "inherit",
    });
    child.on("error", (err) => console.error("Soloist failed:", err.message));
    child.on("exit", (code) => console.log(`Soloist exited with code ${code}`));
  } else {
    console.warn(`Soloist not found at ${BINARY}`);
  }
  connect(onEvent);
}

function stop() {
  stopped = true;
  clearTimeout(retryTimer);
  socket?.close();
  child?.kill();
}

module.exports = { start, stop, send };
