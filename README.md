# PiPal

A touchscreen app for the Raspberry Pi 5, built with Electron. The first feature is a Spotify music player that plays through the Pi's speakers. AI features are planned.

## Features

- Album cover, song title and artist
- Previous, play/pause and next
- Seek bar
- Search for songs, artists and playlists, with an on-screen keyboard
- Background coloured from the album cover, with a glass effect

## Requirements

- Node.js 26 (see `.nvmrc`)
- Spotify Premium and a [Spotify Soloist API key](https://developer.spotify.com/personal/documentation/soloist)
- A Raspberry Pi 5 with a 64-bit OS, or an Apple Silicon Mac for development

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Download [Spotify Soloist](https://developer.spotify.com/personal/documentation/soloist/reference/downloads-and-updates) for your platform (ARM64 Linux for the Pi, Apple Silicon for the Mac). Extract it and put the `soloist` executable in `bin/`.

3. Save your API key, pasting it at the hidden prompt:

   ```bash
   ./bin/soloist setup-api-key
   ```

4. Start the app:

   ```bash
   npm start
   ```

5. In the Spotify app, on the same network, select **PiPal** as the playback device.

## Search

Search uses the Spotify Web API. The app's client ID is in `webapi.js`, and `http://127.0.0.1:8888/callback` must be a redirect URI in the Spotify developer dashboard. The first search asks you to log in using a browser.

## Project structure

| File                                    | Purpose                                           |
| --------------------------------------- | ------------------------------------------------- |
| `main.js`                               | Electron main process and window                  |
| `soloist.js`                            | Runs Soloist and talks to its WebSocket API       |
| `webapi.js`, `search.js`                | Spotify login and search                          |
| `preload.js`                            | Safe bridge between the page and the main process |
| `index.html`, `styles.css`, `player.js` | Player interface                                  |

## Notes

- Soloist builds expire 90 days after their build date. Download a new one when that happens.
- Never commit your API key. Do not commit or share the Soloist binary (`bin/` is ignored by git).
- Soloist's local WebSocket (`127.0.0.1:9090`) has no authentication, so other software on the same machine could control playback.
