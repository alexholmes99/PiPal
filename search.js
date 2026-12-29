// Search screen with an on-screen keyboard. Uses $ from player.js.
const input = $("query");

function message(text) {
  $("results").replaceChildren(
    Object.assign(document.createElement("p"), { textContent: text }),
  );
}

function showKeyboard(visible) {
  $("keyboard").hidden = !visible;
}

let debounce;
let latest = 0; // lets slow, outdated responses be ignored

// Waits for a pause in typing before searching
function searchAsYouType() {
  clearTimeout(debounce);
  latest++;
  if (!input.value.trim()) return $("results").replaceChildren();
  debounce = setTimeout(() => runSearch(input.value.trim(), true), 250);
}

async function runSearch(text = input.value.trim(), typing = false) {
  clearTimeout(debounce);
  if (!text) return;
  const id = ++latest;
  // While typing, keep the keyboard up and the old results on screen
  if (!typing) {
    showKeyboard(false);
    message("Searching…");
  }

  const { items, needsLogin, error } = await window.spotify.search(text);
  if (id !== latest) return;
  if (error) return message(error);
  if (needsLogin) {
    const button = Object.assign(document.createElement("button"), {
      className: "wide",
      textContent: "Log in to Spotify",
    });
    button.addEventListener("click", async () => {
      message("Finish logging in using your browser…");
      const result = await window.spotify.login();
      if (result.error) message(result.error);
      else runSearch(text);
    });
    return $("results").replaceChildren(button);
  }
  if (!items.length) return message("No results");

  // Results arrive grouped, so add a heading where each group starts
  const headings = {
    top: "Top result",
    artist: "Artists",
    track: "Songs",
    album: "Albums",
    playlist: "Playlists",
  };
  $("results").replaceChildren(
    ...items.flatMap((item, i) => {
      const group = (x) => x && (x.top ? "top" : x.type);
      if (group(item) === group(items[i - 1])) return [row(item)];
      const heading = document.createElement("h2");
      heading.textContent = headings[group(item)];
      return [heading, row(item)];
    }),
  );
  $("results").scrollTop = 0;
}

function row(item) {
  const button = document.createElement("button");
  button.className = item.top ? "result top" : "result";

  const image = document.createElement("img");
  image.alt = "";
  if (item.image) image.src = item.image;

  const text = document.createElement("span");
  const name = Object.assign(document.createElement("strong"), {
    textContent: item.name,
  });
  const detail = Object.assign(document.createElement("small"), {
    textContent: item.detail,
  });
  text.append(name, detail);
  button.append(image, text);

  button.addEventListener("click", () => {
    // Soloist doesn't list artists as playable, so show their songs instead
    if (item.type === "artist") {
      input.value = item.name;
      return runSearch(`artist:"${item.name}"`);
    }
    window.spotify.play(item.uri);
    $("search").hidden = true;
  });
  return button;
}

for (const keys of [
  "1234567890",
  "qwertyuiop",
  "asdfghjkl",
  "zxcvbnm'",
  ["space", "⌫"],
]) {
  const line = document.createElement("div");
  for (const key of keys) {
    const button = Object.assign(document.createElement("button"), {
      textContent: key,
    });
    button.addEventListener("click", () => {
      if (key === "⌫") input.value = input.value.slice(0, -1);
      else input.value += key === "space" ? " " : key;
      searchAsYouType();
    });
    line.append(button);
  }
  $("keyboard").append(line);
}

$("open-search").addEventListener("click", () => {
  $("search").hidden = false;
  showKeyboard(true);
  input.focus();
});
$("close-search").addEventListener("click", () => ($("search").hidden = true));
input.addEventListener("click", () => showKeyboard(true));
// Touching anywhere else on the search screen puts the keyboard away
$("search").addEventListener("pointerdown", ({ target }) => {
  if (target !== input && !$("keyboard").contains(target)) showKeyboard(false);
});
input.addEventListener("input", searchAsYouType); // physical keyboards
input.addEventListener("keydown", (event) => {
  if (event.key === "Enter") runSearch();
});
