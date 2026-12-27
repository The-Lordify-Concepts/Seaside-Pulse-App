import fs from 'fs';
import path from 'path';
import { DATA_DIR, STORE_MODE, getPool } from './db.js';

/** Photo bytes: a Postgres table in database mode, a folder in file mode. */
const dir = () => path.join(DATA_DIR, 'avatars');
const safe = (key: string) => key.replace(/[^A-Za-z0-9_-]/g, '_');

export async function putAvatar(key: string, mime: string, data: Buffer): Promise<void> {
  if (STORE_MODE === 'postgres') {
    await getPool().query(
      `INSERT INTO pulse_avatars (key, mime, data, updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (key) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = now()`,
      [key, mime, data]
    );
    return;
  }
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(path.join(dir(), `${safe(key)}.bin`), data);
  fs.writeFileSync(path.join(dir(), `${safe(key)}.mime`), mime);
}

export async function getAvatar(key: string): Promise<{ mime: string; data: Buffer } | null> {
  if (STORE_MODE === 'postgres') {
    const r = await getPool().query('SELECT mime, data FROM pulse_avatars WHERE key = $1', [key]);
    return r.rows[0] ? { mime: r.rows[0].mime, data: r.rows[0].data } : null;
  }
  const f = path.join(dir(), `${safe(key)}.bin`);
  if (!fs.existsSync(f)) return null;
  const m = path.join(dir(), `${safe(key)}.mime`);
  return { mime: fs.existsSync(m) ? fs.readFileSync(m, 'utf-8') : 'image/jpeg', data: fs.readFileSync(f) };
}

export async function deleteAvatar(key: string): Promise<void> {
  if (STORE_MODE === 'postgres') {
    await getPool().query('DELETE FROM pulse_avatars WHERE key = $1', [key]);
    return;
  }
  for (const ext of ['bin', 'mime']) {
    const f = path.join(dir(), `${safe(key)}.${ext}`);
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
}
