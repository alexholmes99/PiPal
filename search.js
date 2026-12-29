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
        if (group(item) === group(items[i - 1])) return [listRow(item)];
        const heading = document.createElement("h2");
        heading.textContent = headings[group(item)];
        return [heading, listRow(item)];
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

// Puts away any page lying over the search screen
function hidePages() {
  for (const id of ["user-page", "queue-page", "artist-page", "album"]) {
    $(id).hidden = true;
  }
}

function closeSearch() {
  navigate("close", () => {
    hidePages();
    $("search").hidden = true;
  });
}

function play(uri, queue) {
  window.spotify.play(uri, queue);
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
  if (error) {
    // Keep the name on screen, as the play button still works
    $("album-tracks").replaceChildren(heading(error));
    return;
  }
  $("album-tracks").replaceChildren(
    ...items.map((item) => listRow({ ...item, context: album.uri })),
  );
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
$("album-play").addEventListener("click", () => {
  window.spotify.shuffle(false);
  play(openUri);
});
$("album-shuffle").addEventListener("click", () => {
  window.spotify.shuffle(true);
  play(openUri);
});

let artistSongs = []; // the songs listed for the artist on screen
let artistSource; // the picture that was tapped to open the artist
let artistFromPlayer = false;

// Colour the page from the artist's picture, whenever it loads
const artistColours = $("artist-backdrop").getContext("2d");
$("artist-image").addEventListener("load", () => {
  artistColours.drawImage($("artist-image"), 0, 0, 8, 8);
  $("artist-backdrop").classList.add("visible");
});

function heading(textContent) {
  return Object.assign(document.createElement("h2"), { textContent });
}

async function openArtist(artist, source) {
  clearTimeout(debounce);
  const id = ++latest;
  artistSongs = [];
  artistSource = source;
  // If opened from the player, Back should return there
  artistFromPlayer = $("search").hidden;

  await navigate(
    "forward",
    async () => {
      $("search").hidden = false;
      showKeyboard(false);
      $("artist-name").textContent = artist.name;
      const picture = $("artist-image");
      // Don't show the previous artist's colours
      artistColours.clearRect(0, 0, 8, 8);
      $("artist-backdrop").classList.remove("visible");
      // The tapped thumbnail is already loaded, so there's no download to wait for
      const url = source?.src || artist.cover;
      picture.hidden = !url;
      if (url) picture.src = url;
      else picture.removeAttribute("src");
      $("artist-list").replaceChildren();
      $("artist-page").hidden = false;
      if (url) await picture.decode().catch(() => {});
    },
    source,
    $("artist-image"),
  );

  const {
    picture,
    songs = [],
    albums = [],
    error,
  } = await window.spotify.artist(artist.uri, artist.name);
  if (id !== latest) return;
  artistSongs = songs.map((song) => song.uri);
  // The player doesn't supply a picture, so use the one just fetched
  if (!artist.cover && picture) {
    $("artist-image").src = picture;
    $("artist-image").hidden = false;
  }
  const section = (title, items) =>
    items.length ? [heading(title), ...items] : [];
  // Albums sit side by side in their own swipeable strip
  const strip = Object.assign(document.createElement("div"), {
    className: "albums",
  });
  // Shown fairly large, so the list thumbnail would look blurry
  strip.append(
    ...albums.map((album) => row({ ...album, image: album.medium })),
  );
  $("artist-list").replaceChildren(
    ...(error
      ? [heading(error)]
      : [
          ...section(
            "Songs",
            // Each song carries the whole list, so Next and Previous move in it
            songs.map((song) => row({ ...song, context: artistSongs })),
          ),
          ...section("Albums", albums.length ? [strip] : []),
        ]),
  );
  $("artist-list").scrollTop = 0;
}

// Plays the first listed song and queues the rest, so Next moves down the list
$("artist-play").addEventListener("click", () => {
  const [first, ...rest] = artistSongs;
  if (first) play(first, rest);
});

$("artist-back").addEventListener("click", () => {
  latest++; // ignore results that are still loading
  const hide = () => {
    $("artist-page").hidden = true;
    if (artistFromPlayer) $("search").hidden = true;
  };
  navigate("back", hide, artistSource && $("artist-image"), artistSource);
});

// A titled row of covers that swipes sideways
function shelf(title, items) {
  if (!items.length) return [];
  const strip = Object.assign(document.createElement("div"), {
    className: "albums",
  });
  strip.append(...items.map(row));
  return [heading(title), strip];
}

async function loadUserPage() {
  const id = ++latest;
  const {
    recent = [],
    playlists = [],
    needsLogin,
    error,
  } = await window.spotify.user();
  if (id !== latest) return;
  if (error) return $("user-list").replaceChildren(heading(error));
  if (needsLogin) {
    const button = Object.assign(document.createElement("button"), {
      className: "wide",
      textContent: "Log in to Spotify",
    });
    button.addEventListener("click", async () => {
      $("user-list").replaceChildren(
        heading("Finish logging in using your browser…"),
      );
      const result = await window.spotify.login();
      if (result.error) $("user-list").replaceChildren(heading(result.error));
      else loadUserPage();
    });
    return $("user-list").replaceChildren(button);
  }
  $("user-list").replaceChildren(
    ...shelf("Recently played", recent),
    ...shelf("Your playlists", playlists),
  );
}

$("open-user").addEventListener("click", async () => {
  clearTimeout(debounce);
  await navigate("forward", () => {
    hidePages();
    $("search").hidden = false;
    showKeyboard(false);
    $("user-page").hidden = false;
  });
  loadUserPage();
});

$("user-back").addEventListener("click", () => {
  latest++; // ignore results that are still loading
  navigate("back", () => {
    $("user-page").hidden = true;
    $("search").hidden = true;
  });
});

const ADD_ICON = "M3 5h13v2H3zM3 10h13v2H3zM3 15h8v2H3zM17 13h2v3h3v2h-3v3h-2v-3h-3v-2h3z";
const TICK_ICON = "M9 16.200 4.800 12l-1.400 1.400L9 19 21 7l-1.400-1.400z";

// A row in a list, where songs also get an add-to-queue button
function listRow(item) {
  if (item.type !== "track") return row(item);
  const add = Object.assign(document.createElement("button"), {
    className: "icon",
    ariaLabel: "Add to queue",
  });
  add.innerHTML = `<svg viewBox="0 0 24 24"><path d="${ADD_ICON}" /></svg>`;
  const path = add.querySelector("path");
  let reset;
  add.addEventListener("click", () => {
    window.spotify.addToQueue(item.uri);
    path.setAttribute("d", TICK_ICON);
    clearTimeout(reset);
    reset = setTimeout(() => path.setAttribute("d", ADD_ICON), 1200);
  });

  const line = document.createElement("div");
  line.className = "track";
  line.append(row(item), add);
  return line;
}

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
    if (item.type === "artist") return openArtist(item, image);
    if (item.type === "album" || item.type === "playlist") {
      return openAlbum(item, image);
    }
    if (item.context) {
      window.spotify.playFrom(item.context, item.uri);
      return closeSearch();
    }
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
    hidePages();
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
