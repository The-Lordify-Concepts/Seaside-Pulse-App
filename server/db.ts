/**
 * PULSE – data store
 *
 * Two modes, chosen by the environment:
 *  - DATABASE_URL set  -> Postgres (e.g. Supabase). Data survives restarts and redeploys.
 *  - otherwise         -> a JSON file in DATA_DIR (local development; resets on free hosts).
 *
 * The routes use the same synchronous readDb/withDb/updateDb either way. In Postgres mode the
 * whole document is held in memory. Everyone reads the same locked copy (see snapshot.ts), and
 * after a write only the records that changed are sent to the database, in order.
 *
 * Rewriting the whole document for every award gets slower as a term fills up. So a save only adds
 * its small change to a second table (pulse_changes). The saved data is the document with those
 * changes made to it. Now and then, and when the server stops, they are worked into the document.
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
import { applyChange, changeBetween, changeSql, copy, keep, lightCopy, type Change } from './snapshot.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');

export const DB_FILE = path.join(DATA_DIR, 'pulse-db.json');

export type DbShape = DbState & {
  sessions: { token: string; userId: string; expiresAt: string }[];
  /** Profile photo versions by key (the image bytes live in their own table / folder) */
  avatars?: Record<string, number>;
  /** WhatsApp alerts waiting to be sent, and the recent history */
  outbox?: import('./lib/notify.js').OutboxItem[];
  /** Phones and computers that receive notifications, what is waiting to be sent to them, and the server's keys */
  devices?: import('./lib/push.js').Device[];
  pushQueue?: import('./lib/push.js').PushItem[];
  /** Every sign-in and every phone alert, newest first, for the Super Admin (see lib/record) */
  signIns?: import('./lib/record.js').SignIn[];
  pushLog?: import('./lib/record.js').SentAlert[];
  pushKeys?: { publicKey: string; privateKey: string };
  /** The last days on which the daily reminders and summaries were done (see lib/daily) */
  daily?: import('./lib/daily.js').DailyMarks;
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
let saved: DbShape | null = null; // exactly what the database holds (writes replace `cache`, never change it)
let version = ''; // which saved state `saved` is
let unsure = false; // a save failed half-way: reload before trusting the memory copy
let saving: Promise<void> | null = null;

// The changes that are not yet part of the stored document
let pending = 0;
let baseId = ''; // the save the stored document comes from; every change remembers it
let backupDay = ''; // the day whose copy is known to exist
let foldedAt = Date.now();
/** Servers from before pulse_changes know only the document. While one may still be running, just
 *  after the first update, the document itself is changed as before. */
let changesFrom = Infinity;
const OLD_SERVER_MS = Number(process.env.CHANGES_AFTER_MS ?? 5 * 60_000);
const FOLD_EVERY_MS = 30 * 60_000;
const FOLD_AT = Number(process.env.FOLD_AT || 1000);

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
    // The pool only listens while a connection is idle. One that breaks during a save must not stop
    // the server either; the save itself fails and is tried again.
    pool.on('connect', (client) => { client.on('error', () => undefined); });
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
  await p.query(`CREATE TABLE IF NOT EXISTS pulse_changes (
    seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    save_id text NOT NULL UNIQUE,
    base text,
    change jsonb,
    at timestamptz NOT NULL DEFAULT now()
  )`);
  await p.query('ALTER TABLE pulse_changes ENABLE ROW LEVEL SECURITY');
  await p.query(`INSERT INTO pulse_changes (save_id) VALUES ('start') ON CONFLICT (save_id) DO NOTHING`);
  const age = await p.query(`SELECT EXTRACT(EPOCH FROM now() - at) * 1000 AS ms FROM pulse_changes WHERE save_id = 'start'`);
  changesFrom = Date.now() + OLD_SERVER_MS - Number(age.rows[0].ms);
  await load();
}

/** Data saved by older versions is upgraded in memory (terms, settings, defaults). */
function upgraded(stored: DbShape): DbShape {
  const db = copy(stored);
  db.sessions ||= [];
  migrateDb(db as never);
  return keep(stored, db);
}

async function load(): Promise<void> {
  const before = lastWrite;
  // one statement, so the document and its changes belong together
  const r = await getPool().query(`SELECT data, ${VERSION_SQL} AS version,
    (SELECT jsonb_agg(jsonb_build_object('base', base, 'change', change) ORDER BY seq) FROM pulse_changes WHERE change IS NOT NULL) AS changes
    FROM pulse_state WHERE id = 1`);
  if (lastWrite !== before || (lastWrite !== settledUpTo && !unsure)) return; // something was written meanwhile; its save does the version check
  if (r.rows[0]) {
    let data = r.rows[0].data as DbShape & { saveId?: string };
    const id = data.saveId || '';
    const all = (r.rows[0].changes || []) as { base: string; change: Change }[];
    const fit = all.filter((c) => c.base === id);
    if (fit.length !== all.length) console.error(`${all.length - fit.length} saved changes belong to another version of the data and were left out.`);
    for (const c of fit) data = applyChange(data, c.change);
    saved = keep(saved, data);
    pending = all.length;
    baseId = id;
    cache = upgraded(saved);
    version = r.rows[0].version;
  } else {
    cache = saved = null;
    version = '';
    pending = 0;
  }
  unsure = false;
}

/** Picks up changes saved by another running server. Cheap when there are none. */
export async function refreshDb(): Promise<void> {
  if (STORE_MODE === 'file') return;
  if (unsure) {
    while (saving) await saving;
    if (unsure) await load();
    return;
  }
  if (saving) return; // the save under way makes the same check
  await sharedCheck();
}

let checking: Promise<void> | null = null;
let nextCheck: Promise<void> | null = null;

/** Requests that arrive together share one question to the database. A request never relies on a
 *  check that began before it arrived, so it always sees what was saved before it. */
function sharedCheck(): Promise<void> {
  if (!checking) {
    checking = checkVersion().finally(() => { checking = null; });
    return checking;
  }
  nextCheck ||= checking.catch(() => undefined).then(() => { nextCheck = null; return sharedCheck(); });
  return nextCheck;
}

async function checkVersion(): Promise<void> {
  const r = await getPool().query(`SELECT ${VERSION_SQL} AS version FROM pulse_state WHERE id = 1`);
  if (saving || (r.rows[0]?.version ?? '') === version) return;
  await load();
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

const dbDay = () => new Date().toISOString().slice(0, 10);

/** The everyday save: adds only the change, in one step that also checks the version. */
async function saveChange(data: DbShape, saveId: string): Promise<'saved' | 'conflict'> {
  const change = changeBetween(saved!, data, ['saveId']);
  const r = await getPool().query(
    `WITH s AS (
       UPDATE pulse_state SET updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond')
       WHERE id = 1 AND ${VERSION_SQL} = $1 RETURNING ${VERSION_SQL} AS version
     ), c AS (INSERT INTO pulse_changes (save_id, base, change) SELECT $2, $3, $4::jsonb FROM s)
     SELECT version FROM s`,
    [version, saveId, baseId, JSON.stringify(change)]
  );
  if (r.rows[0]) {
    version = r.rows[0].version;
    pending++;
    return 'saved';
  }
  // Perhaps an earlier attempt did arrive and only its answer was lost
  const now = (await getPool().query(`SELECT ${VERSION_SQL} AS version, (SELECT save_id FROM pulse_changes ORDER BY seq DESC LIMIT 1) AS last FROM pulse_state WHERE id = 1`)).rows[0];
  if (now?.last !== saveId) return 'conflict';
  version = now.version;
  pending++;
  return 'saved';
}

/** Works the waiting changes into the document. That makes a new version: another server still
 *  counting on the old document has to look again before it saves. */
async function fold(): Promise<void> {
  if (!pending || !saved) return;
  const client = await getPool().connect();
  let broken: Error | undefined;
  try {
    await client.query('BEGIN');
    const cur = await client.query(`SELECT ${VERSION_SQL} AS version FROM pulse_state WHERE id = 1 FOR UPDATE`);
    if (cur.rows[0]?.version === version) {
      const id = randomUUID();
      const r = await client.query(
        `UPDATE pulse_state SET data = $1::jsonb, updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond') WHERE id = 1 RETURNING ${VERSION_SQL} AS version`,
        [JSON.stringify({ ...saved, saveId: id })]
      );
      await client.query('DELETE FROM pulse_changes WHERE change IS NOT NULL');
      await client.query('COMMIT');
      version = r.rows[0].version;
      baseId = id;
      pending = 0;
    } else await client.query('ROLLBACK'); // another server is ahead and will do it
  } catch (e) {
    broken = e as Error;
    unsure = true; // it may or may not have been done: look again before the next save
    throw e;
  } finally {
    client.release(broken);
    foldedAt = Date.now();
  }
}

/** Saves one state if the database still holds the version it was based on. */
async function saveOnce(data: DbShape, saveId: string): Promise<'saved' | 'conflict'> {
  if (saved && Date.now() >= changesFrom && backupDay === dbDay()) return saveChange(data, saveId);
  const client = await getPool().connect();
  let broken: Error | undefined;
  try {
    await client.query('BEGIN');
    const cur = await client.query(`SELECT ${VERSION_SQL} AS version, data->>'saveId' AS save_id FROM pulse_state WHERE id = 1 FOR UPDATE`);
    const now = cur.rows[0];
    if (now?.save_id === saveId) { // an earlier attempt did arrive, only its answer was lost
      await client.query('COMMIT');
      version = now.version;
      pending = 0;
      baseId = saveId;
      return 'saved';
    }
    if (!now || now.version !== version) {
      await client.query('ROLLBACK');
      return 'conflict';
    }
    const kept = saved && pending
      ? await client.query('INSERT INTO pulse_backups (day, data) VALUES (CURRENT_DATE, $1::jsonb) ON CONFLICT (day) DO NOTHING', [JSON.stringify(saved)])
      : await client.query(`INSERT INTO pulse_backups (day, data) SELECT CURRENT_DATE, data FROM pulse_state WHERE id = 1 ON CONFLICT (day) DO NOTHING`);
    const day = (await client.query('SELECT CURRENT_DATE::text AS day')).rows[0].day as string;
    if (kept.rowCount) await client.query(`DELETE FROM pulse_backups WHERE day < CURRENT_DATE - ${BACKUP_DAYS}`);
    const update = (expression: string, params: unknown[], lengths = 'NULL') => client.query(
      `UPDATE pulse_state SET data = ${expression}, updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond')
       WHERE id = 1 RETURNING ${VERSION_SQL} AS version, ${lengths} AS lengths`,
      params
    );
    const everything = () => update('$1::jsonb', [JSON.stringify({ ...data, saveId })]);
    let r: pg.QueryResult;
    if (!saved || kept.rowCount || pending) {
      r = await everything(); // once a day the whole record is written afresh
    } else {
      // The version matched, so the database holds exactly `saved`: send only the difference
      const change = changeBetween(saved, data, ['saveId']);
      change.set.saveId = saveId;
      const { expression, params } = changeSql(change);
      const lists = Object.keys(change.lists);
      r = await update(expression, params, lists.length ? `ARRAY[${lists.map((k) => `jsonb_array_length(data -> '${k.replace(/'/g, "''")}')`).join(', ')}]` : 'NULL');
      if (lists.some((k, i) => r.rows[0].lengths[i] !== change.lists[k].length)) {
        console.error('A partial save did not add up, so everything was saved instead:', lists.join(', '));
        r = await everything();
      }
    }
    if (pending) await client.query('DELETE FROM pulse_changes WHERE change IS NOT NULL');
    await client.query('COMMIT');
    version = r.rows[0].version;
    pending = 0;
    baseId = saveId;
    backupDay = day;
    foldedAt = Date.now();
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
      announceSettled();
      continue;
    }
    // Nothing since the last good save was stored. Forget it, so what people see is what is saved.
    for (let n = settledUpTo + 1; n <= lastWrite; n++) lost.add(n);
    settledUpTo = lastWrite;
    cache = saved && upgraded(saved);
    unsure = true;
    announceSettled();
    if (result === 'conflict') await load().catch((e) => console.error('Could not reload the data:', (e as Error).message));
    setTimeout(() => lost.clear(), 60_000).unref?.();
  }
  if (!unsure && pending && (pending >= FOLD_AT || Date.now() - foldedAt >= FOLD_EVERY_MS)) await foldNow();
}

const foldNow = () => fold().catch((e) => console.error('The saved changes could not be worked in yet (nothing is lost):', (e as Error).message));

function schedulePersist() {
  if (!saving) saving = persist().finally(() => { saving = null; if (settledUpTo < lastWrite) schedulePersist(); });
}

let waiting: (() => void)[] = [];
const announceSettled = () => { const all = waiting; waiting = []; all.forEach((go) => go()); };

/** Waits until this request's changes are in the database. False = they were not saved. */
export async function settled(): Promise<boolean> {
  const mine = requestWrites.getStore()?.last || 0;
  if (!mine) return true;
  while (settledUpTo < mine) await new Promise<void>((go) => waiting.push(go)); // not for later requests' saves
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

/** Leaves the document complete, for whoever reads it next (another version of the server, a restore). */
export async function foldDb(): Promise<void> {
  await flushDb();
  if (STORE_MODE === 'postgres' && !unsure) await foldNow();
}

export async function closeDb(): Promise<void> {
  await foldDb();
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

let fileCopy: DbShape | null = null;

/** The current data, shared by everyone and locked: change it only through withDb or updateDb. */
export function readDb(): DbShape {
  if (STORE_MODE === 'postgres') {
    if (!cache) throw new Error('Database not seeded. Run: npm run server:seed');
    return cache;
  }
  ensureDir();
  if (!fs.existsSync(DB_FILE)) {
    throw new Error('Database not seeded. Run: npm run server:seed');
  }
  const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8')) as DbShape;
  db.sessions ||= [];
  migrateDb(db as never);
  fileCopy = keep(fileCopy, db);
  return fileCopy;
}

/** File mode writes atomically (temp file + rename). Postgres mode saves in the background, in order. */
function store(before: DbShape, next: DbShape): void {
  if (STORE_MODE === 'postgres') {
    if (next !== before) {
      cache = next;
      lastWrite++;
      schedulePersist();
    }
    // Even when nothing changed, the answer may rest on a change that is still being saved
    const request = requestWrites.getStore();
    if (request && (next !== before || settledUpTo < lastWrite)) request.last = lastWrite;
    return;
  }
  if (next === before) return;
  ensureDir();
  const tmp = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf-8');
  fs.renameSync(tmp, DB_FILE);
}

/** Changes the data. The mutator gets its own copy and may change anything in it. */
export function withDb<T>(mutator: (db: DbShape) => T, privateCopy: (db: DbShape) => DbShape = copy): T {
  const before = readDb();
  const db = privateCopy(before);
  const result = mutator(db);
  migrateDb(db as never);
  store(before, keep(before, db));
  return result;
}

/** The private copy for everyday actions, which add records and edit at most the messages concerned.
 *  Should one of them edit anything else, it fails and changes nothing, because that is locked. */
export const everydayCopy = (messageId?: unknown) => (db: DbShape): DbShape =>
  lightCopy(db, (list, record) => list === 'families' || (list === 'messages' && (messageId === undefined || record.id === messageId)));

/** For small, frequent changes: returns the new data built from the old one, without copying the rest. */
export function updateDb(change: (db: DbShape) => DbShape): void {
  const before = readDb();
  store(before, keep(before, change(before)));
}

export function id(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
