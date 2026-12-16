# Phase 2 · Using Codex and Claude Code

Start the local server with `node studio/server.js` from the repository root. Open [Library](http://127.0.0.1:7800), select **Bagaimana kereta uap bergerak?** and open Chat. Use Chrome with WebGL2. The CLI executable must be on the server's PATH. Sign in separately with `codex login` or `claude auth login` and press **Cek CLI**. One ready provider is sufficient. The app never switches providers automatically during a request.

## A first episode

1. Select an agent and **Storyboard**. Pick 3–8 shots. Try “Jelaskan cara kerja lokomotif uap. Empat adegan, masing-masing 120 frame. Mulai di stasiun, lalu ketel, piston dan perjalanan.”
2. Review the context notice. Sending uses the selected provider and may incur charges. **Salin** only copies the instruction. **Buat storyboard** sends it.
3. Edit the cards and reorder them with the arrows. Each needs at least 30 frames. The bundled project uses exactly 480 frames. Caption text doubles as on-screen narration. Click **Perbarui preview** after changing a card. Compare the same frame with **Lihat usulan** and **Lihat sebelum**.
4. **Terapkan** commits the full storyboard as a new revision. **Tolak** discards the proposal. **Urungkan** reverts an applied revision via a new snapshot.
5. Click the locomotive, write “Ubah skala lokomotif menjadi 1.10” and save the note. Choose **Buka di Chat**, select the other agent, and press **Kirim revisi**. Only the pinned object may change. Compare, apply and close the note yourself. The notes tab preserves the original revision and frame.
6. **Render** exports the approved revision. The two verification videos have no soundtrack. Audio integration is planned in Phase 4.

![Reviewing a live Claude Code proposal after a Codex storyboard](review.png)

[Storyboard editor screenshot](storyboard.png)

## Limits and implementation

- This release uses Illustrated History and the four train actions station, heat, push and ride. The storyboard can reuse and reorder these actions. Visuals come from the registered Three.js components. The AI does not write scene code. Edit mode supports caption, camera dolly and component scale. Pins on a specific component constrain editing to its scale (0.7–1.3).
- Each request uses a new CLI process and an empty temporary working directory. Codex runs in read-only mode with shell, unified exec, multi-agent and search disabled. Claude Code runs in restricted mode with no built-in tools or connected MCP servers. Only structured results go through the validator. This setup assumes trusted local CLI binaries and projects. It is not designed as a multi-user or untrusted-code sandbox.
- The studio owns project and revision IDs. Edit context includes the accepted brief, selected scene and relevant asset IDs, style and guide, instruction and optional note data. Other scenes, arbitrary files, screenshots and chat transcripts are omitted. The structured revision keeps the creator's accepted brief for the next agent. A new storyboard intentionally replaces the sequence.
- Run and revision history live under .studio in the project folder. Local history includes prompt text. Keep that directory private. The live UI shows CLI event names as progress. Only validated output appears as a proposal. Do not assume stopping the local process cancels provider billing.
- One active run or pending proposal per project. A 120-second gap offers wait/cancel. Retry is explicit with a new ID. The manager ignores late responses. The last published revision is authoritative after restart. In-flight runs and unapproved previews become interrupted. Apply is idempotent for the current proposal. Other edits are blocked during a run.
- Use the server from a trusted machine on loopback. The browser sends its same-origin session with mutations. Only open trusted legacy HTML projects, which share the studio origin. Scoped MCP permissions are for integration clients, not isolation from other users on the same computer. Media must reside within a registered project folder. Keep unrelated files outside project roots.

## MCP configuration

The six legacy tools remain available. For structured projects, unregistered clients cannot reply or enqueue a render. The base local MCP client retains legacy discovery and read access. For project-specific sessions, start the server with DRIFT_MCP_SESSIONS set to a JSON object keyed by secret random session identifiers. Map each identifier to an object of the following form. Keep credentials out of Git and screenshots.

```json
{"project":"project-id-from-studio","actor":"codex","allow":["reply"]}
```

Set DRIFT_MCP_KEY in the corresponding MCP client's environment. Use actor codex, claude, or external. Add render only when needed. Registered keys filter project and job results. Only the creator may close a Drift note. DRIFT_MCP_TOOLS is an optional comma-separated client-side tool filter. The two internal CLI adapters do not use these keys.

## T22 evidence

Both paths used a synthetic Indonesian brief, four 120-frame shots, an actual raycast at frame 42 and a scale change of train-01 from 1.00 to 1.10. Each run compared the entire applied project against the expected single-field change, verified the brief and parent revision, and repeated Apply. The screenshots and API handoff runs are separate tests. Each handoff generated a full MP4 through the local render queue.

| Path | Storyboard | Edit | Render | Evidence |
|---|---:|---:|---:|---|
| Codex to Claude Code | 11.604 s | 3.533 s | 64.499 s | [Events, cards, patch and media](codex-to-claude.json) |
| Claude Code to Codex | 9.574 s | 8.060 s | 66.306 s | [Events, cards, patch and media](claude-to-codex.json) |

Times are wall-clock observations, including status polling. No monetary cost was measured. Both outputs are H.264 at 1080 × 1920, 30 fps, 16 seconds. The tests used codex-cli 0.172.0 and Claude Code 2.1.332. The live browser run also exercised cancel and retry for each agent, editing, order, duration validation, pin selection, comparison, approval and undo. One-ready-provider and rejection were tested with fixtures. Additional style combinations remain for Phase 3 and the full release matrix.

## Reproduction

Set PLAYWRIGHT_CORE to a local playwright-core directory if it is not installed alongside the tests. Browser tests use disposable copies. Run render suites sequentially because Chrome debug ports are shared.

```sh
npm --prefix studio test
node studio/test/permissions.mjs
node studio/test/notes.mjs
node studio/test/chat.mjs /tmp/drift-chat-fixture
node studio/test/production.mjs /tmp/drift-production
node studio/test/baseline.mjs /tmp/drift-baseline
```

The next two commands use live provider quota. The handoff test keeps a separate trial directory under its second argument for inspection. Use an existing private directory, outside the checkout.

```sh
node studio/test/chat.mjs /tmp/drift-chat-live --live
node studio/test/handoff.mjs /tmp/drift-results /tmp --live
```
