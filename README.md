# Drift Studio

Run `node studio/server.js`, then open [Library](http://127.0.0.1:7800) in Chrome. Choose **Bagaimana kereta uap bergerak?** to create a storyboard, switch between Codex and Claude Code, and review object-level revisions in Three.js.

[Phase 2 agent guide](docs/phase-2/README.md) · [Phase 1 guide](docs/phase-1/README.md) · [Illustrated History sample](studio/ui/styles/illustrated-history/preview.mp4) · [Phase 0 checks](docs/phase-0/README.md)

![Drift Studio](docs/phase-2/review.png)

## Upstream Claude Video Studio documentation

**Watch your Claude-made videos, click on what looks wrong, and let Claude fix it.**

A free local studio from the [Written as Code](https://www.youtube.com/@WrittenasCode) YouTube channel. You review a video, pin a note on the exact frame and spot, press *Send notes to Claude*, and Claude Code reads the notes (with the frame pictures), fixes the code and marks them fixed. When it looks right, you render.

![Review screen: a pinned note on a frame, waveform and words on the timeline](docs/review.png)

## What it opens
| Kind | What it is | Preview | Render |
|---|---|---|---|
| **Code videos** | a web page that draws the video: HTML/CSS, canvas, WebGL, three.js… | in sync with its sound, frame-exact scrubbing | headless Chrome, parallel chunks, sound added |
| **Frame sequences** | numbered images from Blender, After Effects, AI runs | with optional sound | ffmpeg |
| **Video files** | mp4, mov, webm | yes | (review only) |

Every video gets a waveform, the voiceover words on the timeline, notes pinned to a time or range and a spot in the picture, a saved frame per note, a status (draft → review → approved → published) and its renders.

![Library with code videos, Blender frames and video files](docs/library.png)

## You need
- **Node.js 22+**: https://nodejs.org
- **ffmpeg** for sound waves and renders: https://ffmpeg.org/download.html (Windows: `winget install Gyan.FFmpeg`, Mac: `brew install ffmpeg`)
- **Chrome or Edge**, only for rendering code videos
- **Claude Code** for the Claude part (it needs a paid Claude plan). The studio itself works without it.

No `npm install`. There are no packages.

## Start
- **Windows:** double-click `studio/Studio.cmd`
- **Mac / Linux:** `node studio/server.js`, then open http://127.0.0.1:7800

The example video `videos/hello-studio` is already there. Open it, press Space, click on the picture and leave a note.

## Your own videos
Put each video in its own folder inside `videos/`, or add any folder in **Settings**.

A code video is an `index.html` with one hook. The studio owns the clock and calls it for every frame:
```js
window.renderOut = t => draw(t);   // draw the video at second t
window.__config = { width: 1080, height: 1920, fps: 30, duration: 15 };
window.READY = true;
```
That's the whole contract. See [`videos/hello-studio/index.html`](videos/hello-studio/index.html).

Optional `studio.json` in a video folder overrides anything the studio guesses: `title, page, audio, words, width, height, fps, dur, frames, video, status`. A transcript (`words.json`, or Whisper output) shows up as words on the timeline.

## Connect Claude
Open Claude Code **in this folder**. It finds `.mcp.json` and asks to turn on the `studio` tools: say yes.

1. *"Make a 15 second vertical video in videos/my-first-video as an index.html that follows the contract in videos/hello-studio, then open it in the studio."*
2. Watch it, click on problems, write notes, press **Send notes to Claude**.
3. *"Fix my studio notes."* Claude reads them, fixes the code and marks them fixed. Press **Still wrong** if it isn't.
4. Press **Render**. The mp4 lands in the video's `renders/` folder. Select a range on the timeline (Shift-drag) to render only that part.

Claude's tools: `studio_projects`, `studio_open`, `studio_notes`, `studio_note_reply`, `studio_render`, `studio_jobs`.

## Keys
`Space` play · `← →` frame · `Shift ← →` 1 s · `J K L` · `I O` range · `Esc` clear · `N` note · Shift-drag the timeline for a range · Ctrl-wheel to zoom

## Privacy
Everything stays on your computer. The server only listens on 127.0.0.1. Notes, frame pictures and settings live in each video's `.studio/` folder.

More details: [`studio/README.md`](studio/README.md). License: [MIT](LICENSE).

## Drift fork

See [Phase 0 verification](docs/phase-0/README.md) for setup checks, the frame contract and CLI probes.
