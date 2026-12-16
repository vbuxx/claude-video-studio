import fs from 'node:fs';

// Keep explicit rescans available even when OS watcher limits are exhausted.
export function watchProjects(roots, refresh, watch = fs.watch, warn = console.warn) {
  const live = new Set();
  let timer;
  const failed = (root, error) => warn('Watch unavailable for '+root+' ('+error.code+'). Use Rescan.');
  for (const {path} of roots) {
    if (!fs.existsSync(path)) continue;
    try {
      const watcher = watch(path, {recursive:true}, (_, file) => {
        if (!file || /(^|[\\/])(\.studio[\\/]peaks|\.chunks-|chunks[\\/])/.test(file)) return;
        clearTimeout(timer);
        timer = setTimeout(() => Promise.resolve().then(()=>refresh(file)).catch(e=>failed(path,e)), 400);
      });
      live.add(watcher);
      watcher.on('error', e => {
        live.delete(watcher);
        watcher.close();
        failed(path,e);
      });
    } catch (e) { failed(path,e); }
  }
  return () => {
    clearTimeout(timer);
    for (const watcher of live) watcher.close();
    live.clear();
  };
}
