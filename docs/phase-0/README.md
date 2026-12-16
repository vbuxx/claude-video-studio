# Drift · Phase 0 verification

Baseline [erimburak/claude-video-studio at e0e98db](https://github.com/erimburak/claude-video-studio/tree/e0e98db4ecc145cc0c3970899939065708437cf3). [Original MIT notice](../../LICENSE) retained. The fork lives at [vbuxx/claude-video-studio](https://github.com/vbuxx/claude-video-studio). Work on a branch in the fork. Local remote settings do not follow a new clone.

## T01 · Upstream sync

For a fresh clone of the fork, configure a fetch-only upstream once.

```sh
git remote add upstream https://github.com/erimburak/claude-video-studio.git
git remote set-url --push upstream DISABLED
git fetch upstream
git log --oneline HEAD..upstream/main
```

Review incoming changes on a separate integration branch. Run the checks below before merging. Push only to origin. Keep the upstream copyright notice with redistributed copies.

## T02–T05 · Reproduction

Run from the repository root on macOS. Runtime requires Node 22+, Chrome, FFmpeg and ffprobe. Only the browser test requires playwright-core and the Arial font. Use a separately installed playwright-core with an absolute path in PLAYWRIGHT_CORE, or install it as a local test dependency. No npm package is needed for the app itself.

```sh
npm --prefix studio run doctor
node studio/doctor.js videos/hello-studio
npm --prefix studio test
node studio/test/notes.mjs
node studio/test/baseline.mjs /tmp/drift-evidence
```

The doctor checks the workspace and configured roots by default. Pass explicit project paths for targeted write checks. It returns a nonzero status on failure. Tested with Node 24.14.0, Chrome 159.0.8154.107 and FFmpeg/ffprobe 9.1.

To reproduce the upstream run, extract the baseline commit into a temporary folder with git archive. Copy only studio/test/baseline.mjs into the equivalent directory in that tree, leaving out overlay.html. Run the script against that copy with a different output folder. Run browser suites sequentially as the renderer uses fixed debugging ports.

| Check | Observed result |
|---|---|
| T03 original and fork | [Upstream responses](upstream.json) and [fork responses](fork.json) contain all six MCP tool results, pin at 0.25 s (30%,60%) and ffprobe metadata. studio_open used a test launcher to verify the destination URL. |
| T03 media | 1080 × 1920, 30 fps, 240 frames, 8 s H.264. Identical upstream and fork MP4 SHA-256 b4c83cd130e73b98a8c032bf804f94fb86f27794e06e9aec64047d669eafe094. Snapshots at 0, 1 and 0.25 s matched byte for byte. Binary evidence stays outside Git. |
| T04 notes | Synchronous and asynchronous watch errors handled. With injected EMFILE, project and global MCP queries saw the sent pin immediately. Closing the note changed the count to zero. Manual Rescan still worked. |
| T05 fixture | Two competing hooks, 350 ms delayed font load, moving subject and separate caption canvas. At frames 0, 8 and 2, JPEG snapshot vs decoded MP4 SSIM was 0.998205, 0.998289 and 0.998254. This is a compressed-media smoke test. The full multi-style pre-encode matrix belongs to Phase 4. |

### Time and snapshot contract

A page is eligible after document load when a supported hook is available and READY is not false. Set READY=false during initialization. Hook priority is __seek, renderOut, studioSeek. Hooks can return promises. Expose asynchronous asset loading as window.studioAssetsReady. The player waits for the latest scrub request before saving a pin. The renderer also allows two paints before capture.

For overlay captions, use transparent canvas layers marked data-studio-overlay above the main canvas. Keep them axis-aligned, in DOM paint order and inside the frame. Snapshots composite these layers over the largest unmarked canvas. Arbitrary HTML overlays, CSS effects and cross-origin tainted images are outside this snapshot contract. Legacy single-canvas pages remain supported.

## T06 · CLI decision record

Run node studio/test/cli-probe.mjs for local status. Add --live to send a fixed synthetic prompt and test cancellation, using each logged-in provider's quota. Use --claude-only to limit the check to Claude. Login is handled by the user's CLI. Record only provider status, versions, event types and process exit information.

| Capability | Codex | Claude Code |
|---|---|---|
| Tested versions | codex-cli 0.172.0 | 2.1.332 |
| Detection | codex --version, codex login status | claude --version, claude auth status --json, loggedIn field |
| Authentication | Signed in | Initially signed out, signed in after interactive login by user |
| Runtime flags | exec --ignore-user-config --skip-git-repo-check --ephemeral --sandbox read-only --json - | -p --tools "" --strict-mcp-config --no-session-persistence --output-format stream-json --verbose |
| Successful stream | thread.started, turn.started, item.completed, turn.completed | system, assistant, rate_limit_event, result |
| Result | item.text contained the requested JSON, exit 0 | result contained the requested JSON, exit 0 |
| Cancellation after first event | SIGTERM reported, no result | exit 143, no result |

Use a separate process adapter for each provider. Normalize lifecycle events, parse the final structured result and validate it server-side. Track cancellation intent independently of exit status. Do not treat every rate_limit_event as failure. Test runs used stdin and disposable directories. These probes validate basic operation, not complete isolation, token-level streaming, or cancellation of billing. In Phase 2 add per-run authorization, atomic patch handling, timeout recovery and provider-specific errors. Keep metadata provided by the server authoritative.
