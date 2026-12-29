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
  const render = () => {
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
  };
  // No animation while typing, as it would briefly block taps on the keys
  if (typing) render();
  else navigate("fade", render);
}

// Runs a screen change as an animated view transition. "type" picks the
// animation in styles.css. A cover glides from "from" to "to" when given.
let transitionCount = 0;

function navigate(type, update, from, to) {
  const count = ++transitionCount;
  const root = document.documentElement;
  root.dataset.nav = type;
  // Only one element at a time can hold the transition name
  if (from) from.style.viewTransitionName = "cover";
  const transition = document.startViewTransition(async () => {
    if (from) from.style.viewTransitionName = "";
    await update();
    if (to) to.style.viewTransitionName = "cover";
  });
  transition.finished.finally(() => {
    if (to) to.style.viewTransitionName = "";
    // A newer transition may have taken over by now
    if (count === transitionCount) delete root.dataset.nav;
  });
  return transition.updateCallbackDone;
}

function closeSearch() {
  navigate("close", () => {
    $("album").hidden = true;
    $("search").hidden = true;
  });
}

function play(uri) {
  window.spotify.play(uri);
  closeSearch();
}

let openUri; // the album currently on screen
let albumFromPlayer = false;
let albumSource; // the picture that was tapped to open the album

const albumColours = $("album-backdrop").getContext("2d");
$("album-cover").addEventListener("load", () => {
  albumColours.drawImage($("album-cover"), 0, 0, 8, 8);
});

async function openAlbum(album, source = $("cover")) {
  clearTimeout(debounce);
  const id = ++latest;
  openUri = album.uri;
  albumSource = source;
  // If opened from the player, Back should return there
  albumFromPlayer = $("search").hidden;

  const show = async () => {
    $("search").hidden = false;
    showKeyboard(false);

    // Clear the previous album before showing this one
    albumColours.clearRect(0, 0, 8, 8);
    $("album-cover").hidden = !album.cover;
    if (album.cover) $("album-cover").src = album.cover;
    else $("album-cover").removeAttribute("src");
    $("album-name").textContent = album.name;
    $("album-tracks").replaceChildren();
    $("album").hidden = false;

    // Have the picture and its colours ready before the animation starts
    if (album.cover) {
      await $("album-cover")
        .decode()
        .then(() => albumColours.drawImage($("album-cover"), 0, 0, 8, 8))
        .catch(() => {});
    }
  };
  await navigate("forward", show, source, $("album-cover"));

  const { items = [], error } = await window.spotify.album(album.uri);
  if (id !== latest) return;
  if (error) $("album-name").textContent = error;
  $("album-tracks").replaceChildren(...items.map(row));
  $("album-tracks").scrollTop = 0;
}

$("album-back").addEventListener("click", () => {
  latest++; // ignore tracks that are still loading
  const hide = () => {
    $("album").hidden = true;
    if (albumFromPlayer) $("search").hidden = true;
  };
  navigate("back", hide, $("album-cover"), albumSource);
});
$("album-play").addEventListener("click", () => play(openUri));

function row(item) {
  const button = document.createElement("button");
  button.className = item.top ? "result top" : "result";

  // Album tracks show their number in place of a picture
  const image = document.createElement(item.number ? "b" : "img");
  if (item.number) image.textContent = item.number;
  else {
    image.alt = "";
    if (item.image) image.src = item.image;
  }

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
    if (item.type === "album") return openAlbum(item, image);
    play(item.uri);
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

$("open-search").addEventListener("click", async () => {
  await navigate("open", () => {
    $("search").hidden = false;
    showKeyboard(true);
  });
  input.focus();
});
$("close-search").addEventListener("click", closeSearch);
input.addEventListener("click", () => showKeyboard(true));
// Touching anywhere else on the search screen puts the keyboard away
$("search").addEventListener("pointerdown", ({ target }) => {
  if (target !== input && !$("keyboard").contains(target)) showKeyboard(false);
});
input.addEventListener("input", searchAsYouType); // physical keyboards
input.addEventListener("keydown", (event) => {
  if (event.key === "Enter") runSearch();
});
