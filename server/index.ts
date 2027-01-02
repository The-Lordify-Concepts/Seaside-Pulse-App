/**
 * PULSE API – Express server
 * Local:  npm run server
 * Seed:   npm run server:seed
 * Prod:   npm start  (auto-seeds if DB missing)
 */
import 'dotenv/config';
import express from 'express';
import { spawnSync } from 'child_process';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import authRoutes from './routes/auth.js';
import pulseRoutes from './routes/pulse.js';
import avatarRoutes from './routes/avatars.js';
import notificationRoutes from './routes/notifications.js';
import recordRoutes from './routes/record.js';
import { applyAdminRecovery } from './lib/adminRecovery.js';
import { savedAnswers } from './middleware/saved.js';
import { startOutboxWorker, stopOutboxWorker } from './lib/notify.js';
import { ensurePushKeys } from './lib/push.js';
import { DATA_DIR, DB_FILE, STORE_MODE, commitDb, dbExists, initDb, closeDb } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);
const app = express();

/** Comma-separated list of allowed browser origins. Empty = reflect request origin (dev-friendly). */
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

async function ensureSeeded() {
  await initDb();
  if (dbExists()) {
    console.log(STORE_MODE === 'postgres' ? 'Database ready: Postgres (persistent)' : `Database ready: ${DB_FILE}`);
    return;
  }
  console.log('No database found — running seed…');
  const seedPath = path.join(__dirname, 'seed.ts');
  // Run tsx through Node itself: Windows cannot start `npx` without a shell.
  const tsxCli = createRequire(import.meta.url).resolve('tsx/cli');
  const result = spawnSync(process.execPath, [tsxCli, seedPath], {
    env: { ...process.env },
    stdio: 'inherit',
    shell: false
  });
  if (result.status !== 0) {
    console.error('Seed failed. API will start but routes may error until seed succeeds.');
  }
  await initDb(); // load what the seed just created
}

await ensureSeeded();

if (process.env.NODE_ENV === 'production' && !process.env.PULSE_SESSION_SECRET) {
  console.warn('WARNING: PULSE_SESSION_SECRET is not set. Set it to a long random text in the host environment settings.');
}

if (dbExists() && process.env.ADMIN_RESET_PASSWORD) {
  const r = await commitDb((db) => applyAdminRecovery((fn) => fn(db)));
  if (r.status === 'applied') console.log(`ADMIN RECOVERY: password reset for ${r.email}. Sign in with ADMIN_RESET_PASSWORD, choose a new password, then delete that variable.`);
  else if (r.status === 'too-short') console.warn('ADMIN RECOVERY skipped: ADMIN_RESET_PASSWORD must be at least 12 characters.');
  else if (r.status === 'no-admin') console.warn('ADMIN RECOVERY skipped: no active administrator matched (check ADMIN_RESET_EMAIL).');
  else if (r.status === 'already-applied') console.log('ADMIN RECOVERY: already applied for this value. You can delete ADMIN_RESET_PASSWORD now.');
}

if (dbExists()) await ensurePushKeys().catch((e) => console.error('Phone notifications are off:', (e as Error).message));

app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

app.use((req, res, next) => {
  const origin = req.headers.origin;

  if (!origin) {
    // Non-browser clients (curl, server-to-server)
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else if (ALLOWED_ORIGINS.length === 0) {
    // Dev / open mode: reflect origin
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  } else if (ALLOWED_ORIGINS.includes(origin) || ALLOWED_ORIGINS.includes('*')) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  } else {
    // Reject unknown origins for credentialed requests
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGINS[0]);
  }

  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Vary', 'Origin');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'pulse-api',
    seeded: dbExists(),
    storage: STORE_MODE,
    dataDir: STORE_MODE === 'file' ? DATA_DIR : undefined,
    time: new Date().toISOString()
  });
});

app.get('/', (_req, res) => {
  res.json({
    service: 'PULSE API',
    health: '/api/health',
    docs: 'See DEPLOY.md'
  });
});

app.use(['/api/auth', '/api/pulse', '/api/avatars', '/api/notifications'], savedAnswers);
app.use('/api/auth', authRoutes);
app.use('/api/pulse', pulseRoutes);
app.use('/api/avatars', avatarRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/record', recordRoutes);

app.use((err: Error & { status?: number; type?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err.type === 'entity.too.large') {
    res.status(413).json({ error: 'That file is too large.' });
    return;
  }
  console.error(err);
  res.status(err.status && err.status >= 400 && err.status < 500 ? err.status : 500).json({ error: err.status && err.status < 500 ? err.message : 'Internal server error' });
});

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`PULSE API listening on 0.0.0.0:${PORT}`);
  console.log(`Health: /api/health`);
  startOutboxWorker();
  console.log(STORE_MODE === 'postgres' ? 'Storage: Postgres' : `Storage: JSON file in ${DATA_DIR} (resets on free hosts; set DATABASE_URL for a persistent database)`);
  if (ALLOWED_ORIGINS.length) {
    console.log(`CORS origins: ${ALLOWED_ORIGINS.join(', ')}`);
  } else {
    console.log('CORS: reflecting request Origin (set ALLOWED_ORIGINS in production)');
  }
});

// Finish the requests in progress and their saves before the host stops or restarts the service.
let stopping = false;
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    if (stopping) return;
    stopping = true;
    stopOutboxWorker();
    const stop = () => { closeDb().finally(() => process.exit(0)); };
    const limit = setTimeout(stop, 10_000);
    server.close(() => { clearTimeout(limit); stop(); });
  });
}
