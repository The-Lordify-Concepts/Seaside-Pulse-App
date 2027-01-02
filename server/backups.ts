/**
 * Daily copies of the school data (Postgres only).
 *   npm run server:backups                          list them
 *   npm run server:backups -- restore 2027-01-14    put that copy back
 * The data as it is now is kept first, under tomorrow's date, so a restore can be undone.
 */
import 'dotenv/config';
import { STORE_MODE, closeDb, foldDb, getPool, initDb } from './db.js';

if (STORE_MODE !== 'postgres') {
  console.log('Daily copies are kept only with a Postgres database (DATABASE_URL).');
  process.exit(0);
}
await initDb();
const [command, day] = process.argv.slice(2);
if (command === 'restore' && /^\d{4}-\d{2}-\d{2}$/.test(day || '')) {
  await foldDb();
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const copy = await client.query('SELECT data FROM pulse_backups WHERE day = $1::date', [day]);
    if (!copy.rows[0]) throw new Error(`There is no copy for ${day}.`);
    await client.query('SELECT 1 FROM pulse_state WHERE id = 1 FOR UPDATE');
    if ((await client.query('SELECT 1 FROM pulse_changes WHERE change IS NOT NULL LIMIT 1')).rowCount) throw new Error('Someone is saving in the app right now. Please run this again.');
    await client.query(`INSERT INTO pulse_backups (day, data) SELECT CURRENT_DATE + 1, data FROM pulse_state WHERE id = 1
      ON CONFLICT (day) DO UPDATE SET data = EXCLUDED.data, taken_at = now()`);
    // What was already sent stays known, so no summary or alert goes out a second time
    await client.query(`UPDATE pulse_state SET data = $1::jsonb || jsonb_strip_nulls(jsonb_build_object('daily', data->'daily', 'outbox', data->'outbox', 'signIns', data->'signIns', 'pushLog', data->'pushLog', 'devices', data->'devices', 'pushKeys', data->'pushKeys')) || '{"pushQueue": []}', updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond') WHERE id = 1`, [JSON.stringify(copy.rows[0].data)]);
    await client.query('COMMIT');
    console.log(`Restored the copy of ${day}. The data from before the restore is kept under tomorrow's date.`);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    console.error('Nothing was changed:', (e as Error).message);
    process.exitCode = 1;
  } finally {
    client.release();
  }
} else {
  const r = await getPool().query(`SELECT day::text, to_char(taken_at, 'YYYY-MM-DD HH24:MI') AS taken, jsonb_array_length(data->'families') AS families, jsonb_array_length(data->'students') AS students FROM pulse_backups ORDER BY day DESC`);
  if (!r.rows.length) console.log('No copies yet. The first is made with the next change.');
  r.rows.forEach((b) => console.log(`${b.day}  taken ${b.taken}  ${b.families} families, ${b.students} students`));
}
await closeDb();
