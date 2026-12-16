# Phase 1 · Illustrated History

Open **Bagaimana kereta uap bergerak?** in Library after starting the local server with `node studio/server.js`. Use Chrome with WebGL2 enabled. The default URL is http://127.0.0.1:7800. Runtime assets are bundled locally. The [360p sample](../../studio/ui/styles/illustrated-history/preview.mp4) is a downscaled copy of the studio render. The player draws every frame from the project data.

![Production workspace](Studio.png)

## Creator walkthrough

1. Click a scene to seek. Select the first scene and click the locomotive. Notes shows train-01 and the frame number. Click the sky for a position-only note. Press Enter to save a note with its screenshot.
2. Change one or more captions. **Simpan revisi** persists edits together and restores the playhead. Unsaved captions are drafts. Reopening the page discards them. **Urungkan** publishes a new revision with the previous edit's content. Older notes keep their original revision reference.
3. Render the active revision with **Render**. Open the result in Renders. The four scenes take 4 seconds each. This fixture has no narration or soundtrack.
4. Phase 1 displayed context only. See the [Phase 2 guide](../phase-2/README.md) for live CLI execution. Imported upstream projects retain their original review workflow.

## Implementation and limits

| Scope | Contract |
|---|---|
| T07 | The sample [project](../../videos/kereta-uap/project.json) uses schema 1. Scene bounds are half-open integer frames, contiguous from 0 through the project length. IDs are unique project-wide. The runtime accepts 3–8 scenes and 450–1800 frames at 30 fps. Only the four built-in actions and their declared components are supported. |
| T08 | The single server serializes writes, checks baseRevision, writes immutable snapshots and atomically renames HEAD.json last in the same directory. Undo keeps the audit parent and advances a separate undo cursor. A stale base yields HTTP 409. Unpublished snapshots are ignored. Keep .studio/revisions and .studio/shots when moving the project. Do not edit snapshots manually. |
| T09 | GET /api/styles returns the healthy built-in manifests and quarantined errors. Packages are scanned at startup. A project requires an exact style version. The registry validates declarations, local preview presence, supported component names, theme colors and asset metadata. Only Illustrated History has a runtime here. |
| T10–11 | Three.js renders a perspective scene into a WebGL canvas composited with seeded scenery and caption lettering. Train, track, platform, trees, boiler and piston are generated in code. The SVG conductor is original artwork under this repository's MIT license. Geometry, camera, rod motion and particle phases use absolute frame time. The preview clip is never used as source footage. |
| T12–13 | The scene rail, timeline, caption editor and notes share one player. Raycasting selects stable component IDs rather than individual triangles. Sky and other unmodeled surfaces get relative coordinates only. Pins persist revision, frame, scene, optional object, coordinates and screenshot. The driver uses a sprite alpha test. |

### API

Obtain the project identifier from GET /api/projects. GET /api/project/{id}/drift returns the current revision and manifest. Supply ?revision=initial or a saved revision ID to read a snapshot. POST to the same route with the following shape for a local edit.

```json
{
  "baseRevision": "initial",
  "operations": [
    {"op":"setCaption","sceneId":"s01","value":"Apa rahasia lokomotif uap?"},
    {"op":"setScale","sceneId":"s01","objectId":"train-01","value":1.05},
    {"op":"setDolly","sceneId":"s01","value":1.2}
  ]
}
```

Send the returned ID as baseRevision with undo set to true to revert. Only captions have a creator-facing editor in this phase. Scaling is component-local. Large changes can require adjustments to adjacent objects. The store assumes one local server per workspace and protects against process interruption, not simultaneous external writers.

## Verification

Run from the checkout root. Browser tests require playwright-core available to Node or its absolute path in PLAYWRIGHT_CORE, and Chrome installed. They use a disposable project copy.

```sh
npm --prefix studio test
node studio/test/production.mjs /tmp/drift-production
```

- Seven tests passed, including a subprocess exit between snapshot and HEAD publication, stale writes, repeated undo, future schemas and a corrupt package alongside a working style.
- [Ten frame hashes](seeks.json) matched in reverse seek order on the same machine. Pixel equality is checked within the run. GPU and system font differences can change hashes across machines.
- Headless Chrome exercised 1440 × 900 and 1280 × 720, object and sky pins, stored screenshots, edit, reload, undo and tabs.
- The local studio render queue produced [480 H.264 frames](render.json) at 1080 × 1920 and 30 fps.

### Dependency

Three.js 0.187.0 is vendored as a browser ESM bundle with its [MIT license](../../studio/ui/vendor/THREE-LICENSE.txt). It was bundled using esbuild 0.28.2 with the following equivalent command from a development checkout containing these versions.

```sh
esbuild node_modules/three/build/three.module.js --bundle --format=esm --minify --outfile=studio/ui/vendor/three.js
```
