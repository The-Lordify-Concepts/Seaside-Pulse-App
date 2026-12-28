/**
 * PULSE – data store
 *
 * Two modes, chosen by the environment:
 *  - DATABASE_URL set  -> Postgres (e.g. Supabase). Data survives restarts and redeploys.
 *  - otherwise         -> a JSON file in DATA_DIR (local development; resets on free hosts).
 *
 * The routes use the same synchronous readDb/writeDb/withDb either way. In Postgres mode the
 * whole document is held in memory (one API process) and saved to the database after every
 * write, in order, so a restart loses nothing that was acknowledged more than a moment ago.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import { migrateDb, type DbState } from '../shared/engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');

export const DB_FILE = path.join(DATA_DIR, 'pulse-db.json');

export type DbShape = DbState & {
  sessions: { token: string; userId: string; expiresAt: string }[];
  /** Profile photo versions by key (the image bytes live in their own table / folder) */
  avatars?: Record<string, number>;
  /** WhatsApp alerts waiting to be sent, and the recent history */
  outbox?: import('./lib/notify.js').OutboxItem[];
  /** Sign-in codes (stored only as keyed hashes, expire after 10 minutes) */
  /** Fingerprints of admin recovery passwords already applied (see lib/adminRecovery) */
  adminResets?: Record<string, string>;
  otps?: { id: string; userId: string; codeHash: string; expiresAt: string; attempts: number; createdAt: string }[];
};

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DATABASE_URL = process.env.DATABASE_URL || '';
export const STORE_MODE: 'postgres' | 'file' = DATABASE_URL ? 'postgres' : 'file';

let pool: pg.Pool | null = null;
let cache: DbShape | null = null; // Postgres mode only
let dirty = false;
let saving: Promise<void> | null = null;

/** Accepts a certificate pasted with real line breaks, literal "\\n", or all on one line (some
 *  hosts collapse line breaks into spaces) and rebuilds standard PEM text. */
export function normalizePem(input: string): string {
  const text = input.trim().replace(/^["']|["']$/g, '').replace(/\\n/g, '\n');
  const blocks = [...text.matchAll(/-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/g)];
  if (blocks.length === 0) return text;
  return blocks
    .map(([, label, body]) => {
      const b64 = body.replace(/\s+/g, '');
      return `-----BEGIN ${label}-----\n${(b64.match(/.{1,64}/g) || []).join('\n')}\n-----END ${label}-----`;
    })
    .join('\n') + '\n';
}

function sslConfig(): pg.PoolConfig['ssl'] {
  const mode = (process.env.DATABASE_SSL || 'verify').toLowerCase();
  if (mode === 'disable') return false; // only for a local test database
  // Certificates are always verified. If the provider uses its own certificate authority
  // (Supabase does), paste that CA certificate into DATABASE_CA_CERT.
  const ca = process.env.DATABASE_CA_CERT;
  return ca ? { ca: normalizePem(ca), rejectUnauthorized: true } : { rejectUnauthorized: true };
}

/** Builds the connection settings from DATABASE_URL without ever printing it (it holds the password).
 *  Passwords that contain @ # / ? : and similar characters are accepted as pasted. */
function connectionConfig(raw: string): pg.PoolConfig {
  const text = raw.trim().replace(/^["']|["']$/g, '');
  // The tolerant parser comes first: it splits at the LAST "@", so a password containing @ # / ? :
  // works exactly as pasted (a standard URL parser would cut the password short at the first # / ?).
  const m = text.match(/^postgres(?:ql)?:\/\/([^:/?#]+):(.*)@([^@/?#]+?)(?::(\d+))?\/([^?]*)(?:\?.*)?$/);
  if (!m) {
    try {
      const u = new URL(text);
      u.searchParams.delete('sslmode'); // TLS comes from DATABASE_SSL / DATABASE_CA_CERT below
      u.searchParams.delete('sslrootcert');
      return { connectionString: u.toString() };
    } catch {
      throw new Error(
        'DATABASE_URL is not a valid Postgres address. It should look like ' +
        'postgresql://USER:PASSWORD@HOST:5432/postgres . Check for leftover [ ] brackets, spaces, ' +
        'or a missing part, then save it again in the host environment settings.'
      );
    }
  }
  const [, user, password, host, port, database] = m;
  return { user: decodeURIComponentSafe(user), password: decodeURIComponentSafe(password), host, port: port ? Number(port) : 5432, database: database || 'postgres' };
}

function decodeURIComponentSafe(v: string): string {
  try { return decodeURIComponent(v); } catch { return v; }
}

export function getPool(): pg.Pool {
  if (!pool) {
    // Connection details are parsed from DATABASE_URL; never log it (it contains the password).
    pool = new pg.Pool({ ...connectionConfig(DATABASE_URL), ssl: sslConfig(), max: 3, connectionTimeoutMillis: 15000 });
    pool.on('error', (e) => console.error('Database connection error:', e.message));
  }
  return pool;
}

/** Call once at startup (and in the seed script). Loads the saved data in Postgres mode. */
export async function initDb(): Promise<void> {
  if (STORE_MODE === 'file') return;
  const p = getPool();
  try {
    await p.query('SELECT 1');
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (/SELF_SIGNED|UNABLE_TO_VERIFY|CERT_/.test(String(err.code))) {
      throw new Error(
        `The database's security certificate is not trusted (${err.code}). Download the CA certificate from ` +
        'your database provider (Supabase: Database settings, SSL configuration) and paste its full text into the ' +
        'host environment variable DATABASE_CA_CERT. Certificates are always verified.'
      );
    }
    if (err.code === '28P01') throw new Error('The database rejected the username or password in DATABASE_URL (check the password).');
    throw e;
  }
  await p.query(`CREATE TABLE IF NOT EXISTS pulse_state (
    id integer PRIMARY KEY,
    data jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`);
  await p.query(`CREATE TABLE IF NOT EXISTS pulse_avatars (
    key text PRIMARY KEY,
    mime text NOT NULL,
    data bytea NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`);
  const r = await p.query('SELECT data FROM pulse_state WHERE id = 1');
  if (r.rows[0]) {
    const loaded = r.rows[0].data as DbShape;
    loaded.sessions ||= [];
    cache = loaded;
  } else {
    cache = null;
  }
}

async function persist(): Promise<void> {
  while (dirty && cache) {
    dirty = false;
    const snapshot = JSON.stringify(cache);
    try {
      await getPool().query(
        `INSERT INTO pulse_state (id, data, updated_at) VALUES (1, $1::jsonb, now())
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [snapshot]
      );
    } catch (e) {
      dirty = true; // try again on the next write or flush
      console.error('Could not save to the database:', (e as Error).message);
      return;
    }
  }
}

function schedulePersist() {
  dirty = true;
  if (!saving) {
    saving = persist().finally(() => { saving = null; if (dirty) schedulePersist(); });
  }
}

/** Waits for pending saves (used on shutdown and by the seed script). */
export async function flushDb(): Promise<void> {
  if (STORE_MODE === 'file') return;
  if (dirty && !saving) schedulePersist();
  while (saving) await saving;
}

export async function closeDb(): Promise<void> {
  await flushDb();
  if (pool) { await pool.end(); pool = null; }
}

/** Creates the very first database (seed). Never overwrites existing data in Postgres mode. */
export async function saveNewDb(db: DbShape): Promise<void> {
  if (STORE_MODE === 'file') {
    ensureDir();
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
    return;
  }
  const r = await getPool().query(
    `INSERT INTO pulse_state (id, data) VALUES (1, $1::jsonb) ON CONFLICT (id) DO NOTHING`,
    [JSON.stringify(db)]
  );
  if (r.rowCount === 0) console.log('A database already exists, so the seed did nothing (your data is untouched).');
  else cache = db;
}

export function dbExists(): boolean {
  return STORE_MODE === 'postgres' ? cache !== null : fs.existsSync(DB_FILE);
}

export function readDb(): DbShape {
  if (STORE_MODE === 'postgres') {
    if (!cache) throw new Error('Database not seeded. Run: npm run server:seed');
    const db = structuredClone(cache);
    db.sessions ||= [];
    migrateDb(db as never);
    return db;
  }
  ensureDir();
  if (!fs.existsSync(DB_FILE)) {
    throw new Error('Database not seeded. Run: npm run server:seed');
  }
  const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8')) as DbShape;
  db.sessions ||= [];
  // Databases created by older versions are upgraded in memory (terms, settings, defaults)
  migrateDb(db as never);
  return db;
}

/** File mode writes atomically (temp file + rename). Postgres mode saves in the background, in order. */
export function writeDb(db: DbShape): void {
  if (STORE_MODE === 'postgres') {
    cache = structuredClone(db);
    schedulePersist();
    return;
  }
  ensureDir();
  const tmp = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tmp, DB_FILE);
}

export function withDb<T>(mutator: (db: DbShape) => T): T {
  const db = readDb();
  const result = mutator(db);
  writeDb(db);
  return result;
}

export function id(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
