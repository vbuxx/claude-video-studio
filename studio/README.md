# Written as Code Studio

A local studio to watch, review and render videos of any kind, with Claude as the editor.
Node 22+ and ffmpeg. No packages, no install step. Rendering code videos needs Chrome or Edge.

```
node studio/server.js        # http://127.0.0.1:7800   (or double-click studio/Studio.cmd)
```

## What it handles
| Kind | What it is | Preview | Render |
|---|---|---|---|
| **code** | a web page that draws the video (HTML/CSS, canvas, WebGL, three.js…) | plays in sync with its sound, frame-exact scrubbing | headless Chrome, parallel chunks, sound muxed |
| **frames** | numbered images (Blender, After Effects, AI runs) | plays with optional sound | ffmpeg |
| **video** | mp4 / mov / webm files | plays | — (review only) |

Every kind gets: waveform, transcript words on the timeline, notes pinned to a time (or range) and a spot in the picture with a saved frame, statuses (draft → review → approved → published), renders list.

## The code-video contract
The page only needs a time hook. The studio owns the clock and calls it every frame:
```js
window.renderOut = t => draw(t);                 // synchronous draw at time t (seconds)
// or: window.__seek = async t => { ... }       // async alternative
window.__config = { width: 1080, height: 1920, fps: 30, duration: 48.8 };   // optional
window.READY = true;
```
Inside the studio the page should not play its own sound (`window.parent !== window`). Render runs the page with `?render=1`.

## studio.json (optional, in a project folder)
`title, page, audio, words, width, height, fps, dur, frames ("frames/%04d.png" folder), video, status`.
Transcripts: `words.json` as `[{w,s,e}]` or Whisper output.

## Claude
`studio/mcp.js` is an MCP server (registered in the workspace `.mcp.json`). Tools: `studio_projects`, `studio_open`, `studio_notes`, `studio_note_reply`, `studio_render`, `studio_jobs`.
Flow: Claude builds or changes a video → `studio_open` → you watch and leave notes → "Send notes to Claude" → Claude reads them (with the frame images), fixes the code, replies "fixed" → you check.

## Data
Per project in `<project>/.studio/`: `notes.json`, `shots/` (note frames), `poster.jpg`, `peaks-*.json`, `detected.json`. Renders go to `<project>/renders/`. Settings in `studio/config.json`.
