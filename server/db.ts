/**
 * PULSE – data store
 *
 * Two modes, chosen by the environment:
 *  - DATABASE_URL set  -> Postgres (e.g. Supabase). Data survives restarts and redeploys.
 *  - otherwise         -> a JSON file in DATA_DIR (local development; resets on free hosts).
 *
 * The routes use the same synchronous readDb/writeDb/withDb either way. In Postgres mode the
 * whole document is held in memory and saved to the database after every write, in order.
 *
 * During an update the old and the new server run side by side for a moment. To keep either from
 * overwriting the other's work:
 *  - every API request first checks for changes saved by the other server (refreshDb);
 *  - a save only succeeds if the database still holds the version it was based on. If not, the
 *    change is dropped, the newer data is loaded and the browser is told to send it again;
 *  - an API answer that changed something is only sent once the change is saved (settled).
 *
 * The first save of each day also keeps a copy of the data as it was before (table pulse_backups,
 * 30 days). `npm run server:backups` lists them and puts one back.
 */
import { AsyncLocalStorage } from 'async_hooks';
import { randomUUID } from 'crypto';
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
let saved: DbShape | null = null; // the last state known to be in the database (writes replace `cache`, never change it)
let version = ''; // which saved state `saved` is
let unsure = false; // a save failed half-way: reload before trusting the memory copy
let saving: Promise<void> | null = null;

/** Every write gets a number; a batch of writes succeeds or fails together. */
let lastWrite = 0;
let settledUpTo = 0;
const lost = new Set<number>();
export const BACKUP_DAYS = 30;

/** Remembers the last write made while handling one request. */
const requestWrites = new AsyncLocalStorage<{ last: number }>();
export const trackWrites = <T>(fn: () => T): T => requestWrites.run({ last: 0 }, fn);

// updated_at doubles as the version. Servers from before this check also set it on every save.
const VERSION_SQL = `to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US')`;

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
  await p.query(`CREATE TABLE IF NOT EXISTS pulse_backups (
    day date PRIMARY KEY,
    data jsonb NOT NULL,
    taken_at timestamptz NOT NULL DEFAULT now()
  )`);
  // Supabase serves public tables over the web; with row security and no policy nobody gets in that way
  await p.query('ALTER TABLE pulse_backups ENABLE ROW LEVEL SECURITY');
  await load();
}

async function load(): Promise<void> {
  const before = lastWrite;
  const r = await getPool().query(`SELECT data, ${VERSION_SQL} AS version FROM pulse_state WHERE id = 1`);
  if (lastWrite !== before || (lastWrite !== settledUpTo && !unsure)) return; // something was written meanwhile; its save does the version check
  if (r.rows[0]) {
    const loaded = r.rows[0].data as DbShape;
    loaded.sessions ||= [];
    cache = saved = loaded;
    version = r.rows[0].version;
  } else {
    cache = saved = null;
    version = '';
  }
  unsure = false;
}

/** Picks up changes saved by another running server. Cheap when there are none. */
export async function refreshDb(): Promise<void> {
  if (STORE_MODE === 'file') return;
  while (saving) await saving;
  if (!unsure) {
    const r = await getPool().query(`SELECT ${VERSION_SQL} AS version FROM pulse_state WHERE id = 1`);
    if (saving || (r.rows[0]?.version ?? '') === version) return;
  }
  await load();
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Saves one state if the database still holds the version it was based on. */
async function saveOnce(data: DbShape, saveId: string): Promise<'saved' | 'conflict'> {
  const client = await getPool().connect();
  let broken: Error | undefined;
  try {
    await client.query('BEGIN');
    const cur = await client.query(`SELECT ${VERSION_SQL} AS version, data->>'saveId' AS save_id FROM pulse_state WHERE id = 1 FOR UPDATE`);
    const now = cur.rows[0];
    if (now?.save_id === saveId) { // an earlier attempt did arrive, only its answer was lost
      await client.query('COMMIT');
      version = now.version;
      return 'saved';
    }
    if (!now || now.version !== version) {
      await client.query('ROLLBACK');
      return 'conflict';
    }
    const kept = await client.query(`INSERT INTO pulse_backups (day, data) SELECT CURRENT_DATE, data FROM pulse_state WHERE id = 1 ON CONFLICT (day) DO NOTHING`);
    if (kept.rowCount) await client.query(`DELETE FROM pulse_backups WHERE day < CURRENT_DATE - ${BACKUP_DAYS}`);
    const r = await client.query(
      `UPDATE pulse_state SET data = $1::jsonb, updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond')
       WHERE id = 1 RETURNING ${VERSION_SQL} AS version`,
      [JSON.stringify({ ...data, saveId })]
    );
    await client.query('COMMIT');
    version = r.rows[0].version;
    return 'saved';
  } catch (e) {
    broken = e as Error;
    throw e;
  } finally {
    client.release(broken); // a failed connection is closed, which also undoes its unfinished work
  }
}

async function persist(): Promise<void> {
  while (cache && settledUpTo < lastWrite) {
    const upTo = lastWrite;
    const data = cache;
    const saveId = randomUUID();
    let result: 'saved' | 'conflict' | 'failed' = 'failed';
    for (let attempt = 0; attempt < 3 && result === 'failed'; attempt++) {
      if (attempt) await pause(300 * attempt);
      try {
        result = await saveOnce(data, saveId);
      } catch (e) {
        console.error('Could not save to the database:', (e as Error).message);
      }
    }
    if (result === 'saved') {
      saved = data;
      settledUpTo = upTo;
      continue;
    }
    // Nothing since the last good save was stored. Forget it, so what people see is what is saved.
    for (let n = settledUpTo + 1; n <= lastWrite; n++) lost.add(n);
    settledUpTo = lastWrite;
    cache = saved;
    unsure = true;
    if (result === 'conflict') await load().catch((e) => console.error('Could not reload the data:', (e as Error).message));
    setTimeout(() => lost.clear(), 60_000).unref?.();
  }
}

function schedulePersist() {
  if (!saving) saving = persist().finally(() => { saving = null; if (settledUpTo < lastWrite) schedulePersist(); });
}

/** Waits until this request's changes are in the database. False = they were not saved. */
export async function settled(): Promise<boolean> {
  const mine = requestWrites.getStore()?.last || 0;
  if (!mine) return true;
  while (settledUpTo < mine && saving) await saving;
  return !lost.has(mine);
}

/** For work outside a request: makes a change and repeats it on fresh data until it is saved. */
export async function commitDb<T>(mutator: (db: DbShape) => T): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt++) {
    await refreshDb();
    const out = await trackWrites(async () => {
      const value = withDb(mutator);
      return { value, ok: await settled() };
    });
    if (out.ok) return out.value;
  }
  throw new Error('The change could not be saved.');
}

/** Waits for pending saves (used on shutdown and by the seed script). */
export async function flushDb(): Promise<void> {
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
  else await load();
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
    lastWrite++;
    const request = requestWrites.getStore();
    if (request) request.last = lastWrite;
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
