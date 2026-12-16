#!/usr/bin/env node
// MCP server (stdio) so agents can read review notes, answer them, open previews and queue renders.
// Register in a project's .mcp.json: { "mcpServers": { "studio": { "command": "node", "args": ["studio/mcp.js"] } } }
// It talks to the studio over http and starts the studio if it is not running.
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const cfg = (() => { try { return JSON.parse(fs.readFileSync(path.join(HERE, 'config.json'), 'utf8')); } catch { return {}; } })();
const PORT = +process.env.STUDIO_PORT || cfg.port || 7800, BASE = `http://127.0.0.1:${PORT}`;

async function api(url, body, method) {
  const headers={'Content-Type':'application/json'};
  if(process.env.DRIFT_MCP_KEY)headers['x-studio-key']=process.env.DRIFT_MCP_KEY;
  const go=()=>fetch(`${BASE}/api/${url}`,{method:method||(body?'POST':'GET'),headers,body:body?JSON.stringify(body):undefined});
  let r; try { r = await go(); } catch {
    spawn(process.execPath, [path.join(HERE, 'server.js')], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    for (let i = 0; i < 40 && !r; i++) { await new Promise(s => setTimeout(s, 250)); try { r = await go(); } catch { } }
    if (!r) throw new Error('the studio did not start');
  }
  const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j;
}
const findProject = async q => {
  const { projects } = await api('projects');
  return projects.find(p => p.id === q) || projects.find(p => p.name.toLowerCase() === String(q).toLowerCase()) || projects.find(p => path.resolve(p.dir) === path.resolve(String(q)) && !p.loose);
};
const ts = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

const allowed=process.env.DRIFT_MCP_TOOLS?.split(',');
const TOOLS = {
  studio_projects: {
    description: 'List the videos the studio knows (code pages, frame sequences, video files) with id, kind, size, length, status and open note count.',
    schema: { type: 'object', properties: {} },
    run: async () => (await api('projects')).projects.map(p => `${p.id}  ${p.kind.padEnd(6)} ${p.name}  ${p.width || '?'}×${p.height || '?'} ${p.dur ? p.dur.toFixed(1) + ' s' : ''}  status=${p.status}  open notes=${p.openNotes}  ${p.dir}`).join('\n') || 'No projects.',
  },
  studio_notes: {
    description: 'Read review notes. Without "project": every note the user sent to agents, across all projects. Each note has a time, the text, the pinned spot (x,y as fractions of the frame) and the path of a saved frame image you can look at.',
    schema: { type: 'object', properties: { project: { type: 'string', description: 'project id, name or folder (optional)' }, all: { type: 'boolean', description: 'include done/fixed notes' } } },
    run: async ({ project, all }) => {
      const { projects } = await api('projects');
      const list = project ? [await findProject(project)].filter(Boolean) : projects.filter(p => p.openNotes);
      if (project && !list.length) throw new Error('no such project: ' + project);
      const out = [];
      for (const p of list) {
        const d = await api('project/' + p.id);
        const notes = d.notes.filter(n => all || (project ? n.status !== 'done' : n.status === 'sent'));
        if (!notes.length) continue;
        out.push(`## ${p.name} (${p.id}, ${p.kind}) — ${p.dir}`);
        for (const n of notes.sort((a, b) => a.t - b.t)) out.push(`- note ${n.id} [${n.status}] at ${ts(n.t)}${n.t2 != null ? '–' + ts(n.t2) : ''}${n.x != null ? ` · spot ${Math.round(n.x * 100)}%,${Math.round(n.y * 100)}%` : ''}: ${n.text}${n.image ? `\n  frame image: ${n.image}` : ''}${n.replies.map(r => `\n  ${r.by}: ${r.text}`).join('')}`);
      }
      return out.join('\n') || 'No notes waiting.';
    },
  },
  studio_note_reply: {
    description: 'Answer a note after working on it and set its status: "fixed" (you changed the code; the user checks it), "open" (needs the user), or "done".',
    schema: { type: 'object', required: ['project', 'note', 'reply'], properties: { project: { type: 'string' }, note: { type: 'string' }, reply: { type: 'string' }, status: { type: 'string', enum: ['fixed', 'open', 'done'] } } },
    run: async ({ project, note, reply, status = 'fixed' }) => { if(!/^\w+$/.test(note))throw Error('Invalid note ID'); const p = await findProject(project); if (!p) throw new Error('no such project'); await api(`project/${p.id}/notes/${note}`, { reply, status }, 'PATCH'); return `Note ${note} → ${status}.`; },
  },
  studio_open: {
    description: 'Open a project in the studio preview (in the default browser) so the user can watch it before any render. Returns the link.',
    schema: { type: 'object', required: ['project'], properties: { project: { type: 'string' }, at: { type: 'number', description: 'not used yet' } } },
    run: async ({ project }) => {
      await api('projects?rescan=1'); const p = await findProject(project); if (!p) throw new Error('no such project (is its folder watched? see studio Settings)');
      const url = `${BASE}/#/p/${p.id}`;
      const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
      spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      return `Opened ${p.name}: ${url}`;
    },
  },
  studio_render: {
    description: 'Queue a render (only when the user asked for one). Optional from/to in seconds renders just that part. Output goes to <project>/renders/.',
    schema: { type: 'object', required: ['project'], properties: { project: { type: 'string' }, from: { type: 'number' }, to: { type: 'number' } } },
    run: async ({ project, from, to }) => { const p = await findProject(project); if (!p) throw new Error('no such project'); const j = await api('render', { id: p.id, from, to }); return `Queued render ${j.id} for ${p.name}. Check with studio_jobs.`; },
  },
  studio_jobs: {
    description: 'Show the render queue with progress, output files and errors.',
    schema: { type: 'object', properties: {} },
    run: async () => (await api('jobs')).map(j => `${j.id} ${j.name} ${j.state}${j.progress ? ` ${j.progress.phase} ${j.progress.done}/${j.progress.total}` : ''}${j.out ? ' → ' + j.out : ''}${j.error ? ' ERROR ' + j.error : ''}`).join('\n') || 'Queue is empty.',
  },
};

// ---- minimal MCP over stdio (newline-delimited JSON-RPC) ----
const reply = (id, result, error) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...(error ? { error } : { result }) }) + '\n');
let buf = '';
process.stdin.on('data', async d => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
    let m; try { m = JSON.parse(line); } catch { continue; }
    if (m.id === undefined) continue; // notifications
    if (m.method === 'initialize') reply(m.id, { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'written-as-code-studio', version: '0.1.0' },
      instructions: 'Drift Studio: the creator reviews videos here. Respect project permissions and never edit structured projects directly. Open new or changed films with studio_open before any render and wait for their notes. Read notes with studio_notes (look at the frame images), fix the project code, then answer each note with studio_note_reply status "fixed". Render only when asked.' });
    else if (m.method === 'tools/list') reply(m.id, { tools: Object.entries(TOOLS).filter(([name])=>!allowed||allowed.includes(name)).map(([name, t]) => ({ name, description: t.description, inputSchema: t.schema })) });
    else if (m.method === 'tools/call') {
      const t=(!allowed||allowed.includes(m.params?.name)) && Object.hasOwn(TOOLS,m.params?.name) && TOOLS[m.params.name];
      if (!t) { reply(m.id, null, { code: -32602, message: 'unknown tool' }); continue; }
      try { reply(m.id, { content: [{ type: 'text', text: String(await t.run(m.params.arguments || {})) }] }); }
      catch (e) { reply(m.id, { content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true }); }
    } else if (m.method === 'ping') reply(m.id, {});
    else reply(m.id, null, { code: -32601, message: 'method not found' });
  }
});
