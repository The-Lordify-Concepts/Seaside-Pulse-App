/**
 * One shared, locked copy of the school's data.
 *
 * Every request reads the same copy, so nothing is duplicated for it. The copy is frozen: code that
 * tries to change it by mistake fails at once instead of quietly changing what others see. A change
 * is made on a private copy, and the next shared copy reuses every record that stayed the same.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

/** A private copy that may be changed freely (much faster than structuredClone for plain data). */
export function copy<T>(value: T): T {
  const v = value as any;
  if (v === null || typeof v !== 'object') return v;
  if (typeof v.toJSON === 'function') return v.toJSON();
  if (Array.isArray(v)) return v.map(copy) as any;
  const out: any = {};
  for (const k in v) out[k] = copy(v[k]);
  return out;
}

/** A private copy for a change that only adds records and edits a few known ones. The lists are new,
 *  the records in them are still the shared, locked ones, except those `mayEdit` picks. */
export function lightCopy<T extends object>(value: T, mayEdit: (list: string, record: any) => boolean): T {
  const out: any = {};
  for (const [k, v] of Object.entries(value)) out[k] = Array.isArray(v) ? v.map((x) => (mayEdit(k, x) ? copy(x) : x)) : copy(v);
  return out;
}

const keyOf = (v: any): string | undefined => (v && typeof v === 'object' ? v.id ?? v.token : undefined);

/** True when `next` would be stored exactly as `prev` already is. */
function equal(prev: any, next: any): boolean {
  if (prev === next) return true;
  if (!prev || !next || typeof prev !== 'object' || typeof next !== 'object' || Array.isArray(prev) !== Array.isArray(next)) return false;
  if (typeof next.toJSON === 'function') return false;
  if (Array.isArray(next)) return prev.length === next.length && next.every((x, i) => equal(prev[i], x));
  let count = 0;
  for (const k in next) {
    if (next[k] === undefined) continue;
    if (!equal(prev[k], next[k])) return false;
    count++;
  }
  for (const _ in prev) count--;
  return count === 0;
}

/** `next` as it will come back from the database (plain JSON), frozen, reusing the unchanged parts of
 *  `prev`. Returns `prev` itself when nothing changed. `prev` must come from this function. */
export function keep<T>(prev: unknown, next: T): T {
  const n = next as any;
  if (n === prev) return n;
  if (typeof n === 'number') return (Number.isFinite(n) ? n : null) as any;
  if (n === null || typeof n !== 'object') return n;
  if (typeof n.toJSON === 'function') return keep(prev, n.toJSON());
  if (Array.isArray(n)) {
    const p: any[] | undefined = Array.isArray(prev) ? prev : undefined;
    let same = !!p && p.length === n.length;
    let byKey: Map<string, number> | undefined;
    let at = 0; // where the next old record is expected
    const out = new Array(n.length);
    for (let i = 0; i < n.length; i++) {
      let before = p?.[at];
      if (p && before !== n[i]) {
        const key = keyOf(n[i]);
        if (key !== undefined && keyOf(before) !== key) {
          if (i + 1 < n.length && keyOf(n[i + 1]) === keyOf(before)) before = undefined; // one new record, e.g. an award at the top
          else {
            byKey ||= new Map(p.map((x, j) => [keyOf(x) as string, j]));
            const found = byKey.get(key);
            before = found === undefined ? undefined : p[found];
            if (found !== undefined) at = found;
          }
        }
      }
      if (before !== undefined) at++;
      out[i] = before !== undefined && equal(before, n[i]) ? before : keep(before, n[i]) ?? null;
      if (same && out[i] !== p![i]) same = false;
    }
    return (same ? p : Object.freeze(out)) as any;
  }
  const p: any = prev && typeof prev === 'object' && !Array.isArray(prev) ? prev : undefined;
  const out: any = {};
  let same = !!p;
  let count = 0;
  for (const k of Object.keys(n)) {
    if (n[k] === undefined || typeof n[k] === 'function') continue;
    out[k] = keep(p?.[k], n[k]);
    count++;
    if (same && out[k] !== p[k]) same = false;
  }
  return (same && count === Object.keys(p).length ? p : Object.freeze(out)) as any;
}

/** How a long list changed: which old entries stay, which of them were edited, what is new. */
export interface ListChange { stay: number; edits: Record<string, unknown>; before: unknown[]; after: unknown[]; length: number }
export interface Change { set: Record<string, unknown>; remove: string[]; lists: Record<string, ListChange> }

const SHORT_LIST = 20;

function listChange(old: any[], next: any[]): ListChange | null {
  if (old.length < SHORT_LIST || !next.length) return null;
  const alike = (a: any, b: any) => a === b || (keyOf(a) !== undefined && keyOf(a) === keyOf(b));
  const added = next.findIndex((x) => alike(old[0], x));
  if (added < 0) return null;
  const stay = Math.min(old.length, next.length - added);
  const edits: Record<string, unknown> = {};
  let count = 0;
  for (let i = 0; i < stay; i++) {
    const now = next[added + i];
    if (old[i] === now) continue;
    if (!alike(old[i], now) || ++count > stay / 2) return null; // entries removed or most of it changed: send the list whole
    edits[i] = now;
  }
  return { stay, edits, before: next.slice(0, added), after: next.slice(added + stay), length: next.length };
}

/** What has to be sent to turn the stored `prev` into `next` (both from `keep`). */
export function changeBetween(prev: object, next: object, ignore: string[] = []): Change {
  const a = prev as any;
  const b = next as any;
  const out: Change = { set: {}, remove: Object.keys(a).filter((k) => b[k] === undefined && !ignore.includes(k)), lists: {} };
  for (const k of Object.keys(b)) {
    if (a[k] === b[k] || ignore.includes(k)) continue;
    const list = Array.isArray(a[k]) && Array.isArray(b[k]) ? listChange(a[k], b[k]) : null;
    if (list) out.lists[k] = list;
    else out.set[k] = b[k];
  }
  return out;
}

/** Does in memory what `changeSql` does in the database: `prev` with the change made to it. */
export function applyChange<T extends object>(prev: T, change: Change): T {
  const out: any = { ...prev };
  for (const k of change.remove) delete out[k];
  Object.assign(out, change.set);
  for (const [name, c] of Object.entries(change.lists)) {
    const stay = ((prev as any)[name] as unknown[]).slice(0, c.stay).map((x, i) => (Object.hasOwn(c.edits, i) ? c.edits[i] : x));
    out[name] = [...c.before, ...stay, ...c.after];
    if (out[name].length !== c.length) throw new Error(`A saved change does not fit the list “${name}”.`);
  }
  return out;
}

/** The change as one SQL expression over the stored `data`, with its parameters ($1, $2, …). */
export function changeSql(change: Change): { expression: string; params: unknown[] } {
  const params: unknown[] = [];
  const add = (v: unknown, type: string) => `$${params.push(type === 'jsonb' ? JSON.stringify(v) : v)}::${type}`;
  let expression = `(data - ${add(change.remove, 'text[]')}) || ${add(change.set, 'jsonb')}`;
  for (const [name, c] of Object.entries(change.lists)) {
    const key = add(name, 'text');
    const edited = Object.keys(c.edits).length > 0;
    // rebuilt in one pass, whatever the number of edits
    const stay = `(SELECT COALESCE(jsonb_agg(${edited ? `COALESCE(${add(c.edits, 'jsonb')} -> (e.i - 1)::text, e.v)` : 'e.v'} ORDER BY e.i), '[]'::jsonb)
      FROM jsonb_array_elements(data -> ${key}) WITH ORDINALITY AS e(v, i) WHERE e.i <= ${add(c.stay, 'int')})`;
    expression += ` || jsonb_build_object(${key}, ${add(c.before, 'jsonb')} || ${stay} || ${add(c.after, 'jsonb')})`;
  }
  return { expression, params };
}
