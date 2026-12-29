// Queue screen. Uses $ from player.js, and navigate, showKeyboard and heading
// from search.js.
const QUEUE_HEADINGS = {
  queue: "Added to queue",
  context: "Next up",
  autoplay: "Autoplay",
};

function queueRow({ item, position }) {
  const info = item.decorations;
  const covers = info.visual_identity?.cover ?? [];
  const cover = covers.find((c) => c.size === "small") ?? covers[0];

  const image = Object.assign(document.createElement("img"), { alt: "" });
  if (cover) image.src = cover.url;
  const name = Object.assign(document.createElement("strong"), {
    textContent: info.identity.name,
  });
  const artists = Object.assign(document.createElement("small"), {
    textContent: (info.creators ?? [])
      .map(({ entity }) => entity.decorations?.identity?.name)
      .filter(Boolean)
      .join(", "),
  });

  const text = document.createElement("span");
  text.append(name, artists);
  const line = document.createElement("button");
  line.className = "result queued";
  line.append(image, text);
  line.addEventListener("click", () => skipTo(position));
  return line;
}

// The player can't jump straight to a song, so skip forward until it's reached.
// "position" is its place in the upcoming list, where 0 is the next song.
function skipTo(position) {
  for (let i = 0; i <= position; i++) window.spotify.control("skip_next");
  navigate("close", () => {
    $("queue-page").hidden = true;
    $("search").hidden = true;
  });
}

function showQueue(upcoming) {
  // Note each place in the queue before leaving out any unnamed entries
  const entries = upcoming
    .map((entry, position) => ({ ...entry, position }))
    .filter((e) => e.item?.decorations?.identity?.name);
  // Add a heading wherever the songs start coming from somewhere else
  const rows = entries.flatMap((entry, i) => {
    if (entry.source === entries[i - 1]?.source) return [queueRow(entry)];
    const title = QUEUE_HEADINGS[entry.source] ?? "Next up";
    return [heading(title), queueRow(entry)];
  });
  $("queue-list").replaceChildren(
    ...(rows.length ? rows : [heading("Nothing queued")]),
  );
}

window.spotify.onEvent((event) => {
  if (event.type === "queue_changed") showQueue(event.upcoming ?? []);
});

$("open-queue").addEventListener("click", async () => {
  await navigate("forward", () => {
    hidePages();
    $("search").hidden = false;
    showKeyboard(false);
    $("queue-page").hidden = false;
  });
  window.spotify.queue();
});

$("queue-back").addEventListener("click", () => {
  navigate("back", () => {
    $("queue-page").hidden = true;
    $("search").hidden = true;
  });
});
