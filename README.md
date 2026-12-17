# Dholl

Dholl is a React music player for local audio, YouTube search when a server key is configured, and playable tracks from Audius when YouTube search is unavailable.

## Set up YouTube search

1. In Google Cloud, create a project, enable **YouTube Data API v3**, and create an API key.
2. Copy `.env.example` to `.env.local` and replace `YOUR_GOOGLE_CLOUD_API_KEY` with the key. Restrict that key to YouTube Data API v3. Keep `.env.local` private; it is excluded from Git.
3. Restart Dholl with `npm run dev`.

The key stays in the local server and is not sent to the React page. Search requests return up to 50 embeddable results; use **Load more YouTube results** to request the next page. YouTube playback stays in its standard branded player with its own controls. If the key is missing or YouTube returns no results, Dholl falls back to Audius's open catalog and plays matching tracks with its built-in audio player. Audius does not contain every mainstream song.

## Run locally

Open a terminal in this folder. Run `npm install` once, then `npm run dev`. Open the local address printed by Vite. If the usual ports are busy, the development command selects free ports.

Use **Add songs** to play audio files from your device.

## Deploy on Render

This project includes `render.yaml` for one Render web service. Push this folder to a GitHub repository, then in Render choose **New → Blueprint** and connect that repository. Render reads `render.yaml`, builds the React site, and starts the web server.

During the first Blueprint setup, enter your Google Cloud **YouTube Data API v3** key for `YOUTUBE_API_KEY` if you want YouTube search. Keep the key in Render's environment variables; do not put it in the React app or commit it to GitHub. The deployed app serves the website, `/api/youtube/search`, `/api/audius/search`, and `/healthz` from the same service. Audius fallback works without a YouTube key.

YouTube search returns embeddable video results in pages of up to 50. A valid API key, enabled YouTube Data API v3, available quota, and videos that allow embedding are required for search and playback.

