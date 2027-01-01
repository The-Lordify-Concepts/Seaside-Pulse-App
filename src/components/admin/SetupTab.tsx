import React, { useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, FileUp, SearchCheck, TriangleAlert, Users, X } from 'lucide-react';
import { usePulse, type RunResult } from '../../context/PulseContext';
import { parseCsv } from '../../../shared/csv';
import { WordError, cannotRead, isWordFile, readWordFile, wordRows } from '../../../shared/word';
import { IMPORT_BATCH, type ActionName, type SetupCheck } from '../../../shared/engine';
import { SECTION_FILES, SECTION_KEYS, SECTION_NAMES, SETUP_FILES, SETUP_ORDER, blankFile, readSetup, recognise, sharedSurnames, withFamilies, type SetupKind, type SetupRow } from '../../../shared/setup';
import type { CalendarRow } from '../../../shared/calendar';
import type { TempCredential } from '../../lib/api';
import { downloadCsv } from '../../utils/download';
import { Btn, Card, Pill, inputCls } from './ui';

interface Picked { id: number; name: string; table: string[][]; kind?: SetupKind }
const IMPORTS: Record<Exclude<SetupKind, 'calendar'>, ActionName> = { subjects: 'importSubjects', leaders: 'importLeaders', students: 'importStudents', parents: 'importParents', teachers: 'importTeachers', departments: 'importDepartments' };
const count = (kind: SetupKind, n: number) => `${n} ${n === 1 ? SETUP_FILES[kind].one : SETUP_FILES[kind].many}`;
const outcome = (c: SetupCheck) => [c.added > 0 && `${count(c.kind, c.added)} to add`, c.updated > 0 && `${c.updated} already here to update`].filter(Boolean).join(', ') || 'Nothing new to save';

/** Excel often saves in the computer's own alphabet instead of UTF-8. */
const readText = async (f: File) => {
  const data = await f.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { return new TextDecoder('windows-1252').decode(data); }
};
let nextId = 1;

const Problems: React.FC<{ items: string[] }> = ({ items }) => {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  return (
    <div className="mt-2 text-xs text-slate-800">
      <ul className="list-disc space-y-1 pl-4">{items.slice(0, all ? undefined : 5).map((e, i) => <li key={i} className="break-words">{e}</li>)}</ul>
      {items.length > 5 && <button type="button" onClick={() => setAll(!all)} className="min-h-[44px] font-bold text-[#0040A0]">{all ? 'Show fewer' : `Show all ${items.length}`}</button>}
    </div>
  );
};

/** The whole school from a few files: get the blank ones, fill them in, have them checked, save. */
export const SetupTab: React.FC<{ onCredentials?: (r: RunResult) => void }> = ({ onCredentials }) => {
  const { run, busy, settings, students, parents, teachers, families, calendar } = usePulse();
  const [picked, setPicked] = useState<Picked[]>([]);
  const [refused, setRefused] = useState<string[]>([]);
  const [accounts, setAccounts] = useState(true);
  const [siblings, setSiblings] = useState<Set<string>>(new Set());
  const [checked, setChecked] = useState<SetupCheck[] | null>(null);
  const [saved, setSaved] = useState<SetupCheck[] | null>(null);
  const [failed, setFailed] = useState('');
  const [progress, setProgress] = useState('');
  const [pasted, setPasted] = useState('');

  const inPulse: Partial<Record<SetupKind, number>> = { subjects: settings.subjects.length, students: students.length, parents: parents.length, teachers: teachers.filter((t) => t.isActive !== false).length, calendar: calendar.length };
  const files = picked.map((p) => ({ ...p, read: p.kind ? readSetup(p.kind, p.table) : undefined }))
    .sort((a, b) => (a.kind ? SETUP_ORDER.indexOf(a.kind) : -1) - (b.kind ? SETUP_ORDER.indexOf(b.kind) : -1) || a.id - b.id);
  const ready = files.length > 0 && files.every((f) => f.kind && f.read && !f.read.missing.length);
  const shared = sharedSurnames(files.filter((f) => f.kind === 'students').flatMap((f) => (f.read?.rows || []) as SetupRow[]), families.map((f) => f.displayTitle));
  const confirmed = new Set(shared.map((s) => s.title).filter((t) => siblings.has(t)));
  const work = () => files.filter((f) => f.read!.rows.length).map((f) => ({
    kind: f.kind!, problems: f.read!.problems,
    rows: f.kind === 'students' ? withFamilies(f.read!.rows as SetupRow[], confirmed) : f.kind === 'calendar' ? (f.read!.rows as CalendarRow[]).map(({ check: _c, ...e }) => e) : f.read!.rows
  }));
  const changed = () => { setChecked(null); setSaved(null); setFailed(''); };
  const working = busy || !!progress;
  const toSave = (checked || []).reduce((n, c) => n + c.added + c.updated, 0);

  const add = (name: string, table: string[][], kind = recognise(table, name)) => setPicked((p) => [...p, { id: nextId++, name, table, kind }]);
  const take = async (list: FileList | null) => {
    changed();
    const no: string[] = [];
    for (const f of Array.from(list || [])) {
      const why = cannotRead(f) || (f.size > 2_000_000 ? 'This file is too large.' : '');
      if (why) { no.push(`${f.name}: ${why}`); continue; }
      try {
        const table = isWordFile(f) ? wordRows(await readWordFile(f)) : parseCsv(await readText(f));
        if (isWordFile(f) && (!recognise(table, f.name) || recognise(table) === 'calendar')) no.push(`${f.name}: a term calendar in Word is uploaded on the Calendar page, where you can look over each activity. Other lists need one table with the column names in its first row.`);
        else if (table.length < 2) no.push(`${f.name}: there is nothing under the first row.`);
        else add(f.name, table);
      } catch (e) { no.push(`${f.name}: ${e instanceof WordError ? e.message : 'this file could not be read.'}`); }
    }
    setRefused(no);
  };

  const check = async () => {
    changed();
    const w = work();
    const r = await run('checkSetup', { files: w.map(({ kind, rows }) => ({ kind, rows })) }, { quiet: true });
    const found = (r.data as { files?: SetupCheck[] } | undefined)?.files;
    if (!r.ok || !found) { setFailed(r.message || 'The files could not be checked. Please try again.'); return; }
    setChecked(found.map((c, i) => ({ ...c, errors: [...w[i].problems, ...c.errors] })));
  };

  const save = async () => {
    const creds: TempCredential[] = [];
    const done: SetupCheck[] = [];
    let stop = '';
    for (const { kind, rows, problems } of work()) {
      const sum: SetupCheck = { kind, added: 0, updated: 0, errors: [...problems] };
      done.push(sum);
      const size = kind === 'calendar' ? rows.length : IMPORT_BATCH;
      for (let i = 0; i < rows.length && !stop; i += size) {
        setProgress(`${SETUP_FILES[kind].label}: ${Math.min(i + size, rows.length)} of ${rows.length}…`);
        const r = kind === 'calendar' ? await run('importEvents', { events: rows }, { quiet: true })
          : await run(IMPORTS[kind], { rows: rows.slice(i, i + size), offset: i, ...(kind === 'students' ? { createAccounts: accounts } : {}) }, { quiet: true });
        const d = r.data as Partial<SetupCheck> | undefined;
        if (!r.ok && !d?.errors?.length) { stop = r.message || 'Something went wrong.'; break; }
        sum.added += kind === 'calendar' ? checked?.find((c) => c.kind === kind)?.added || 0 : d?.added || 0;
        sum.updated += d?.updated || 0;
        sum.errors.push(...(d?.errors || []));
        if (r.credentials?.length) creds.push(...r.credentials);
      }
      if (stop) break;
    }
    setProgress('');
    setChecked(null);
    setSaved(done);
    setFailed(stop && `It stopped before the end: ${stop} What is listed here was saved. You can set up with the same files again, and nobody will be added twice.`);
    if (!stop) { setPicked([]); setSiblings(new Set()); }
    if (creds.length && onCredentials) onCredentials({ ok: true, message: '', credentials: creds } as RunResult);
  };

  const results = (list: SetupCheck[], title: (c: SetupCheck) => string) => (
    <ul className="space-y-2.5">
      {list.map((c, i) => (
        <li key={i} className="rounded-lg border border-slate-200 p-4">
          <div className="flex items-start gap-3">
            {c.errors.length ? <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" /> : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />}
            <div className="min-w-0 flex-1"><p className="text-sm font-bold text-slate-950">{SETUP_FILES[c.kind].label}</p><p className="text-sm text-slate-800">{title(c)}{c.errors.length > 0 && `. ${c.errors.length} ${c.errors.length === 1 ? 'thing' : 'things'} to look at:`}</p><Problems items={c.errors} /></div>
          </div>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-5">
      <Card title="1. Get the blank files" subtitle="Fill them in with Excel or Google Sheets and save each one as CSV. Use only the ones you need. Example rows are never saved, so you can leave them in.">
        <ul className="divide-y divide-slate-100">
          {SETUP_ORDER.map((k) => (
            <li key={k} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1"><p className="text-sm font-bold text-slate-950">{SETUP_FILES[k].label} {inPulse[k] !== undefined && <Pill tone="blue">{inPulse[k]} in PULSE</Pill>}</p><p className="mt-0.5 text-xs leading-relaxed text-slate-700">{SETUP_FILES[k].about}{SECTION_FILES[k] && ' There is a blank file for each section, because the classes and columns are different. Use the one for the section you are filling in.'}</p></div>
              {SECTION_FILES[k] ? (
                <div className="flex shrink-0 flex-wrap gap-2" role="group" aria-label={`Blank ${SETUP_FILES[k].label} files, one for each section`}>
                  {SECTION_KEYS.map((sk) => (
                    <Btn key={sk} tone="quiet" title={SECTION_FILES[k]![sk].about} aria-label={`Blank ${SETUP_FILES[k].label} file for ${SECTION_NAMES[sk]}`} onClick={() => downloadCsv(`pulse-${k}-${sk}.csv`, SECTION_FILES[k]![sk].blank)}><Download className="h-4 w-4" /> {SECTION_NAMES[sk]}</Btn>
                  ))}
                </div>
              ) : (
                <Btn tone="quiet" className="shrink-0" aria-label={`Blank ${SETUP_FILES[k].label} file`} onClick={() => downloadCsv(`pulse-${k}.csv`, blankFile(k, { subjects: settings.subjects, rules: settings.subjectRules, students }))}><Download className="h-4 w-4" /> Blank file</Btn>
            
              )}
</li>
          ))}
        </ul>
      </Card>

      <Card title="2. Choose your filled files" subtitle="Choose one or several together, in any order. PULSE sees what each file is and uses them in the right order.">
        <label className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 p-6 text-center text-sm text-slate-700 focus-within:ring-2 focus-within:ring-[#0040A0] ${working ? 'opacity-50' : 'cursor-pointer hover:bg-slate-50'}`}>
          <FileUp className="h-7 w-7 text-[#0040A0]" aria-hidden="true" /><span className="font-bold text-slate-950">Choose files</span><span className="text-xs">CSV, or a Word document with one table</span>
          <input type="file" multiple disabled={working} accept=".csv,text/csv,.docx" className="sr-only" onChange={(e) => { void take(e.target.files).finally(() => { e.target.value = ''; }); }} />
        </label>
        <details className="mt-2">
          <summary className="min-h-[44px] cursor-pointer py-3 text-sm font-bold text-[#0040A0]">Or paste rows from a spreadsheet</summary>
          <label className="mb-1 block text-xs text-slate-700" htmlFor="setup-paste">Copy the rows with the column names at the top</label>
          <textarea id="setup-paste" rows={5} value={pasted} onChange={(e) => setPasted(e.target.value)} className={`${inputCls} font-mono`} />
          <Btn tone="quiet" className="mt-2" disabled={working || parseCsv(pasted).length < 2} onClick={() => { changed(); add('Pasted rows', parseCsv(pasted)); setPasted(''); }}>Use these rows</Btn>
        </details>
        {refused.length > 0 && <div role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3"><p className="text-sm font-bold text-amber-900">Not used</p><Problems items={refused} /></div>}

        {files.length > 0 && (
          <ul className="mt-4 space-y-2.5" aria-label="Chosen files">
            {files.map((f) => (
              <li key={f.id} className="rounded-lg border border-slate-200 p-4">
                <div className="flex items-center gap-3">
                  <FileSpreadsheet className="h-5 w-5 shrink-0 text-[#0040A0]" aria-hidden="true" />
                  <p className="min-w-0 flex-1 truncate text-sm font-bold text-slate-950">{f.name}</p>
                  <button type="button" disabled={working} aria-label={`Remove ${f.name}`} onClick={() => { changed(); setPicked((p) => p.filter((x) => x.id !== f.id)); }} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100"><X className="h-5 w-5" aria-hidden="true" /></button>
                </div>
                <div className="mt-2 grid items-center gap-3 sm:grid-cols-[220px_1fr]">
                  <select aria-label={`What is ${f.name}?`} disabled={working} value={f.kind || ''} onChange={(e) => { changed(); const kind = e.target.value as SetupKind; setPicked((p) => p.map((x) => (x.id === f.id ? { ...x, kind } : x))); }} className={inputCls}>{!f.kind && <option value="">What is this file?</option>}{SETUP_ORDER.map((k) => <option key={k} value={k}>{SETUP_FILES[k].label}</option>)}</select>
                  <p className={`text-sm ${!f.read || f.read.missing.length ? 'font-bold text-amber-900' : 'text-slate-800'}`}>
                    {!f.read ? 'Please say what this file holds.' : f.read.missing.length ? `The first row needs these columns: ${f.read.missing.join('; ')}.`
                      : [`${f.read.rows.length} ${f.read.rows.length === 1 ? 'row' : 'rows'}`, f.read.examples && `${f.read.examples} example ${f.read.examples === 1 ? 'row' : 'rows'} left out`, f.read.blanks && `${f.read.blanks} not filled in`].filter(Boolean).join(' · ')}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}

        {files.some((f) => f.kind === 'students') && <label className="mt-4 flex min-h-[44px] items-center gap-3 text-sm text-slate-800"><input type="checkbox" disabled={working} checked={accounts} onChange={(e) => setAccounts(e.target.checked)} className="h-5 w-5 accent-[#0040A0]" /> Also make a sign-in for each student</label>}

        {shared.length > 0 && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4">
            <p className="flex items-center gap-2 text-sm font-bold text-slate-950"><Users className="h-5 w-5" aria-hidden="true" /> Are these children brothers and sisters?</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-800">They share a surname. Tick a family only if all its children belong together, because its parents will see every one of them. Leave unrelated children unticked: PULSE will not link a parent until you have separated them, or you can write a different name for each family in the Family column.</p>
            <ul className="mt-2 max-h-96 space-y-1.5 overflow-y-auto">
              {shared.map((s) => (
                <li key={s.title}><label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg bg-white p-3">
                  <input type="checkbox" disabled={working} checked={siblings.has(s.title)} onChange={() => { changed(); setSiblings((o) => { const n = new Set(o); if (!n.delete(s.title)) n.add(s.title); return n; }); }} className="mt-0.5 h-5 w-5 shrink-0 accent-[#0040A0]" />
                  <span className="min-w-0 text-sm text-slate-800"><b className="text-slate-950">{s.title}</b><br />{s.children.join(', ')}</span>
                </label></li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      {(files.length > 0 || saved || failed) && (
        <Card title={saved ? 'What was saved' : '3. Check, then set up'} subtitle={saved ? undefined : 'Checking tries everything out without saving, and shows what needs correcting.'}>
          <div aria-live="polite" className="space-y-4">
            {failed && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">{failed}</p>}
            {checked && results(checked, outcome)}
            {checked?.some((c) => c.errors.length) && <p className="text-sm text-slate-800">You can correct a file and choose it again, or go on. Read each line: rows that say “not added”, “not found” or “already” are left out, and the rest is saved.</p>}
            {saved && results(saved, (c) => [c.added > 0 && `${count(c.kind, c.added)} added`, c.updated > 0 && `${c.updated} already here updated`].filter(Boolean).join(', ') || 'Nothing new was saved')}
            {files.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {checked && toSave > 0 && <Btn disabled={working} onClick={() => void save()}>{progress || 'Set up PULSE'}</Btn>}
                <Btn tone={checked ? 'quiet' : 'primary'} disabled={working || !ready || !files.some((f) => f.read?.rows.length)} onClick={() => void check()}><SearchCheck className="h-4 w-4" /> {busy && !progress ? 'Checking…' : checked ? 'Check again' : 'Check the files'}</Btn>
              </div>
            )}
            {checked && toSave > 0 && <p className="text-xs text-slate-700">Each new person gets a username and a one-time password. They are shown once, when the setup finishes, so keep this page open and save them.</p>}
          </div>
        </Card>
      )}
    </div>
  );
};
