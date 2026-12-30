/** Starts and stops a throwaway API for the end-to-end scripts. Works on Windows, macOS and Linux. */
import { spawn, spawnSync } from 'child_process';
import { createRequire } from 'module';

const tsxCli = createRequire(import.meta.url).resolve('tsx/cli');

/** Resolves once the API is up and its sample data is loaded; throws (after cleaning up) if that never happens. */
export async function startServer(env, timeoutMs = 45000) {
  const child = spawn(process.execPath, [tsxCli, 'server/index.ts'], {
    cwd: process.cwd(),
    env,
    stdio: ['ignore', 'ignore', 'inherit'],
    detached: process.platform !== 'win32', // own process group, so stop() ends tsx's child too
    windowsHide: true
  });
  let ended = false;
  child.on('exit', () => { ended = true; });
  child.on('error', () => { ended = true; });

  const stop = () => {
    if (ended || !child.pid) return;
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else try { process.kill(-child.pid); } catch {}
  };

  const deadline = Date.now() + timeoutMs;
  while (!ended && Date.now() < deadline) {
    try {
      const r = await fetch(`http://localhost:${env.PORT}/api/health`, { signal: AbortSignal.timeout(2000) });
      const health = await r.json();
      if (!ended && health.seeded) return { stop };
      if (!health.seeded) break; // the API only listens after seeding, so this will not change
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  stop();
  throw new Error('The test API did not start with its sample data.');
}
