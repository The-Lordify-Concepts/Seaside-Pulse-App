import React, { useMemo, useState } from 'react';
import { FileUp, Download } from 'lucide-react';
import { usePulse, type RunResult } from '../../context/PulseContext';
import { parseCsv } from '../../../shared/csv';
import { WordError, cannotRead, isWordFile, readWordFile, wordRows } from '../../../shared/word';
import { IMPORT_BATCH } from '../../../shared/engine';
import { familyTitleFromSurname, fullName, parseSchoolClass } from '../../../shared/school';
import type { TempCredential } from '../../lib/api';
import { downloadCsv } from '../../utils/download';
import { Btn, Card, inputCls } from './ui';

type Kind = 'students' | 'parents' | 'teachers';
type Field = { key: string; label: string; aliases: string[]; required?: boolean };
type Col = { label: string; get: (r: Record<string, string>) => string };
const classOf = (r: Record<string, string>) => { const c = parseSchoolClass(r.className, r.arm, r.section); return c ? ('error' in c ? `⚠ ${c.error}` : c.name) : r.className; };
const familyOf = (r: Record<string, string>) => r.family || familyTitleFromSurname(r.surname);

const KINDS: Record<Kind, {
  tab: string; title: string; subtitle: string; action: 'importStudents' | 'importParents' | 'importTeachers'; noun: string;
  fields: Field[]; cols?: Col[]; headerOk?: (has: (k: string) => boolean) => string[]; valid: (r: Record<string, string>) => boolean; need: string; template: string[][]; sample: string;
}> = {
  students: {
    tab: 'Students', noun: 'student', action: 'importStudents',
    title: 'Import students from a file',
    subtitle: 'One student per row. Each student is placed in their class (classes that do not exist yet are created), and the family is named after the surname, so brothers and sisters land in the same family.',
    fields: [
      { key: 'firstName', label: 'First name', aliases: ['first name', 'firstname', 'first', 'given name'] },
      { key: 'otherNames', label: 'Other names', aliases: ['other names', 'other name', 'othernames', 'middle name', 'middle names'] },
      { key: 'surname', label: 'Surname', aliases: ['surname', 'last name', 'lastname'] },
      { key: 'name', label: 'Name', aliases: ['name', 'student', 'student name', 'full name'] },
      { key: 'section', label: 'Section', aliases: ['section', 'school section'] },
      { key: 'className', label: 'Class', aliases: ['class', 'class name', 'classroom', 'level'], required: true },
      { key: 'arm', label: 'Arm', aliases: ['arm', 'stream', 'division'] },
      { key: 'family', label: 'Family', aliases: ['family', 'household'] }
    ],
    cols: [
      { label: 'Name', get: (r) => fullName(r) },
      { label: 'Section', get: (r) => { const c = parseSchoolClass(r.className, r.arm, r.section); return c && !('error' in c) ? c.section : r.section; } },
      { label: 'Class', get: classOf },
      { label: 'Family', get: familyOf }
    ],
    headerOk: (has) => [...(has('className') ? [] : ['Class']), ...((has('firstName') && has('surname')) || (has('name') && has('family')) ? [] : ['First name and Surname'])],
    valid: (r) => !!(fullName(r) && r.className && familyOf(r)),
    need: 'First name, Surname and Class (Other names, Section and Arm are optional)',
    template: [['First name', 'Other names', 'Surname', 'Section', 'Class', 'Arm'], ['Ada', 'Chioma', 'Okoro', 'Secondary School', 'Year 7', 'Alpha'], ['Tobi', '', 'Okoro', 'Grade School', 'Grade 3', ''], ['Zainab', 'Aisha', 'Bello', 'Nursery Section', 'Nursery 2', '']],
    sample: 'First name,Other names,Surname,Section,Class,Arm\nAda,Chioma,Okoro,Secondary School,Year 7,Alpha'
  },
  parents: {
    tab: 'Parents', noun: 'parent', action: 'importParents',
    title: 'Import parents from a file',
    subtitle: 'Each parent is linked to their family, so they see only their own children. Import the students first. Name the family, give the surname, or give one child (and the class if two children share a name).',
    fields: [
      { key: 'name', label: 'Name', aliases: ['name', 'parent', 'parent name', 'guardian', 'full name'], required: true },
      { key: 'family', label: 'Family', aliases: ['family', 'family name', 'household'] },
      { key: 'surname', label: 'Surname', aliases: ['surname', 'last name', 'lastname'] },
      { key: 'child', label: 'Child', aliases: ['child', 'student', 'child name', 'student name', 'ward'] },
      { key: 'className', label: 'Class', aliases: ['class', 'class name', 'classroom'] },
      { key: 'email', label: 'Email', aliases: ['email', 'email address', 'e-mail'] },
      { key: 'phone', label: 'Phone', aliases: ['phone', 'phone number', 'mobile', 'whatsapp', 'telephone'] }
    ],
    valid: (r) => !!(r.name && (r.family || r.child || r.surname)),
    headerOk: (has) => [...(has('name') ? [] : ['Name']), ...(has('family') || has('child') || has('surname') ? [] : ['Family, Child or Surname'])],
    need: 'Name, and one of Family, Child or Surname (Class, Email and Phone are optional)',
    template: [['Name', 'Family', 'Child', 'Class', 'Email', 'Phone'], ['Ngozi Okoro', 'The Okoro Family', '', '', 'ngozi@example.com', '0803 123 4567'], ['Emeka Okoro', '', 'Ada Okoro', '5A', '', '']],
    sample: 'Name,Family,Child,Class,Email,Phone\nNgozi Okoro,The Okoro Family,,,ngozi@example.com,0803 123 4567'
  },
  teachers: {
    tab: 'Teachers', noun: 'teacher', action: 'importTeachers',
    title: 'Import teachers from a file',
    subtitle: 'Give each subject its own row: the teacher, the subject and the classes, for example “Physics” and “Year 7 to 12”. The same teacher can have many rows. Put the class they look after under Class teacher of. “Year 8” on its own means both Alpha and Beta. A school leader who also teaches keeps their login: write their name exactly as it is in PULSE.',
    fields: [
      { key: 'name', label: 'Name', aliases: ['name', 'teacher', 'teacher name', 'full name'], required: true },
      { key: 'email', label: 'Email', aliases: ['email', 'email address', 'e-mail'] },
      { key: 'classTeacher', label: 'Class teacher of', aliases: ['class teacher of', 'class teacher', 'form teacher', 'form teacher of', 'form class'] },
      { key: 'subject', label: 'Subject', aliases: ['subject', 'subjects', 'subject taught', 'subjects taught'] },
      { key: 'classes', label: 'Classes', aliases: ['classes', 'class', 'assigned classes', 'class names', 'classes taught'] }
    ],
    valid: (r) => !!r.name,
    need: 'Name (Email, Class teacher of, Subject and Classes are optional)',
    template: [['Name', 'Email', 'Class teacher of', 'Subject', 'Classes'], ['Marcus Reed', 'marcus.reed@example.com', 'Year 12 Alpha', 'Physics', 'Year 7 to 12'], ['Marcus Reed', '', '', 'Mathematics', 'Year 9 Alpha; Year 10'], ['Funke Adeyemi', '', 'Nursery 2', '', ''], ['Bayo Lawal', 'bayo.lawal@example.com', '', 'French', 'Grade 1 to 5']],
    sample: 'Name,Email,Class teacher of,Subject,Classes\nMarcus Reed,marcus.reed@example.com,Year 12 Alpha,Physics,Year 7 to 12'
  }
};

export const ImportTab: React.FC<{ onCredentials?: (r: RunResult) => void }> = ({ onCredentials }) => {
  const { run, busy } = usePulse();
  const [kind, setKind] = useState<Kind>('students');
  const [text, setText] = useState('');
  const [accounts, setAccounts] = useState(true);
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<{ added: number; updated?: number; errors: string[]; logins: number } | null>(null);
  const cfg = KINDS[kind];

  const parsed = useMemo(() => {
    const rows = parseCsv(text);
    if (rows.length < 2) return { rows: [] as Record<string, string>[], missing: [] as string[], skipped: 0 };
    const head = rows[0].map((h) => h.toLowerCase().trim());
    const idx: Record<string, number> = Object.fromEntries(cfg.fields.map((f) => [f.key, head.findIndex((h) => f.aliases.includes(h))]));
    const has = (k: string) => idx[k] >= 0;
    const missing = cfg.headerOk ? cfg.headerOk(has) : cfg.fields.filter((f) => f.required && idx[f.key] < 0).map((f) => f.label);
    const all = rows.slice(1).map((r) => Object.fromEntries(cfg.fields.map((f) => [f.key, idx[f.key] >= 0 ? r[idx[f.key]] || '' : ''])));
    const good = all.filter(cfg.valid);
    return { rows: good, missing, skipped: all.length - good.length };
  }, [text, cfg]);

  const { families } = usePulse();
  const familyNotes = useMemo(() => {
    if (kind !== 'students') return { joins: [] as string[], big: [] as string[] };
    const count = new Map<string, number>();
    parsed.rows.forEach((r) => { const f = familyOf(r).toLowerCase(); if (f) count.set(f, (count.get(f) || 0) + 1); });
    const existing = new Set(families.map((f) => f.displayTitle.toLowerCase()));
    const title = (k: string) => parsed.rows.map(familyOf).find((f) => f.toLowerCase() === k) || k;
    return {
      joins: [...count.keys()].filter((k) => existing.has(k)).map(title),
      big: [...count.entries()].filter(([, n]) => n >= 4).map(([k, n]) => `${title(k)} (${n} children)`)
    };
  }, [kind, parsed.rows, families]);

  const switchKind = (k: Kind) => { setKind(k); setText(''); setResult(null); };

  const onFile = async (f?: File | null) => {
    if (!f) return;
    const refuse = (message: string) => setResult({ added: 0, errors: [message], logins: 0 });
    const no = cannotRead(f);
    if (no) { refuse(no); return; }
    if (isWordFile(f)) {
      try {
        const rows = wordRows(await readWordFile(f));
        if (rows.length < 2) { refuse('There is no table in this Word document. Put the list in a table with one person in each row.'); return; }
        setResult(null);
        setText(rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n'));
      } catch (e) { refuse(e instanceof WordError ? e.message : 'This document could not be read.'); }
      return;
    }
    if (f.size > 1_000_000) { setResult({ added: 0, errors: ['That file is too large. Please split it into smaller files.'], logins: 0 }); return; }
    setResult(null);
    setText(await f.text());
  };

  const start = async () => {
    const total = parsed.rows.length;
    const creds: TempCredential[] = [];
    const errors: string[] = [];
    let added = 0;
    let updated = 0;
    setResult(null);
    for (let i = 0; i < total; i += IMPORT_BATCH) {
      setProgress(`Importing ${Math.min(i + IMPORT_BATCH, total)} of ${total}…`);
      const args = { rows: parsed.rows.slice(i, i + IMPORT_BATCH), offset: i, ...(kind === 'students' ? { createAccounts: accounts } : {}) };
      const r = await run(cfg.action, args, { quiet: true });
      const d = (r.data || { added: 0, errors: [] }) as { added: number; updated?: number; errors: string[] };
      if (!r.ok && !d.errors?.length) { errors.push(r.message || 'Something went wrong. Please try again.'); break; }
      added += d.added || 0;
      updated += d.updated || 0;
      errors.push(...(d.errors || []));
      if (r.credentials?.length) creds.push(...r.credentials);
    }
    setProgress(null);
    setResult({ added, updated, errors, logins: creds.length });
    if (added + updated > 0 && errors.length === 0) setText('');
    if (creds.length && onCredentials) onCredentials({ ok: true, message: '', credentials: creds } as RunResult);
  };

  const cols: Col[] = cfg.cols || cfg.fields.map((f) => ({ label: f.label, get: (r: Record<string, string>) => r[f.key] }));
  return (
    <div className="space-y-5">
      <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="What to import">
        {(Object.keys(KINDS) as Kind[]).map((k) => (
          <button key={k} role="tab" aria-selected={kind === k} onClick={() => switchKind(k)} className={`shrink-0 px-3.5 min-h-[40px] rounded-lg text-xs font-semibold ${kind === k ? 'bg-[#0040A0] text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>{KINDS[k].tab}</button>
        ))}
      </div>
      <Card
        title={cfg.title}
        subtitle={`${cfg.subtitle} Nothing is changed until you press Import.`}
        right={<Btn tone="quiet" onClick={() => downloadCsv(`pulse-${kind}-import-template.csv`, cfg.template)}><Download className="w-4 h-4" /> Template</Btn>}
      >
        <p className="text-xs text-slate-600 mb-3">Everyone imported gets an automatic username and a one-time password, shown to you once when the import finishes. {kind === 'students' ? 'Order: set up the classes (Classes and terms), import students, then parents, then teachers.' : ''}</p>
        <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-slate-300 rounded-xl p-6 text-xs text-slate-600 cursor-pointer hover:bg-slate-50">
          <FileUp className="w-6 h-6 text-[#0040A0]" />
          <span className="font-semibold">Choose a Word document or a CSV file</span>
          <span className="text-center">In Word: one table, the column names in its first row, one person in each row after it.</span>
          <input type="file" accept=".csv,text/csv,.docx" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
        </label>
        <div className="mt-3">
          <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="csv-paste">Or paste the rows here</label>
          <textarea id="csv-paste" rows={5} value={text} onChange={(e) => { setText(e.target.value); setResult(null); }} className={`${inputCls} font-mono text-xs`} placeholder={cfg.sample} />
        </div>
        {kind === 'students' && (
          <label className="mt-3 flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={accounts} onChange={(e) => setAccounts(e.target.checked)} /> Also create a sign-in for each student</label>
        )}

        {text.trim() && (
          <div className="mt-4 text-xs space-y-3">
            {parsed.missing.length > 0 ? (
              <p className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">The first row must have these columns: {cfg.need}. Missing: {parsed.missing.join(', ')}.</p>
            ) : (
              <>
                <p className="text-slate-700"><strong>{parsed.rows.length}</strong> {cfg.noun}{parsed.rows.length === 1 ? '' : 's'} ready to import{parsed.skipped > 0 && <span className="text-amber-700"> · {parsed.skipped} rows skipped because something needed is blank</span>}.</p>
                <div className="overflow-x-auto border border-slate-200 rounded-lg"><table className="w-full min-w-[420px]"><thead><tr className="text-left text-slate-500 bg-slate-50">{cols.map((c) => <th key={c.label} className="p-2 font-medium">{c.label}</th>)}</tr></thead>
                  <tbody>{parsed.rows.slice(0, 6).map((r, i) => <tr key={i} className="border-t border-slate-100">{cols.map((c) => <td key={c.label} className="p-2">{c.get(r)}</td>)}</tr>)}</tbody></table></div>
                {parsed.rows.length > 6 && <p className="text-slate-500">…and {parsed.rows.length - 6} more.</p>}
                {(familyNotes.joins.length > 0 || familyNotes.big.length > 0) && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
                    <p className="font-semibold">Families to watch</p>
                    <p>Families are named after the surname, so two unrelated families with the same surname can end up together. After the import you will check each such family (People, Families, Review families) before any parent is linked to it. To keep two families apart from the start, add a Family column, for example “The Okoro Family (Lagos)”.</p>
                    {familyNotes.joins.length > 0 && <p><strong>Already exist and may already have parents signed in. Rows for these are skipped unless the Family column names the family exactly:</strong> {familyNotes.joins.slice(0, 6).join('; ')}{familyNotes.joins.length > 6 ? ` and ${familyNotes.joins.length - 6} more` : ''}</p>}
                    {familyNotes.big.length > 0 && <p><strong>Four or more children in one family:</strong> {familyNotes.big.slice(0, 6).join('; ')}{familyNotes.big.length > 6 ? ` and ${familyNotes.big.length - 6} more` : ''}</p>}
                  </div>
                )}
                <Btn disabled={busy || !!progress || parsed.rows.length === 0} onClick={() => void start()}>{progress || `Import ${parsed.rows.length} ${cfg.noun}${parsed.rows.length === 1 ? '' : 's'}`}</Btn>
              </>
            )}
          </div>
        )}

        {result && (
          <div className={`mt-4 p-3 rounded-lg text-xs border ${result.errors.length ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`} role="status">
            <div className="font-semibold">{result.added} {cfg.noun}{result.added === 1 ? '' : 's'} added{result.updated ? `, more subjects or classes given to teachers already here` : ''}{result.logins ? `, ${result.logins} sign-in${result.logins === 1 ? '' : 's'} created` : ''}.</div>
            {result.errors.length > 0 && <ul className="mt-1 list-disc pl-4">{result.errors.slice(0, 12).map((e) => <li key={e}>{e}</li>)}{result.errors.length > 12 && <li>and {result.errors.length - 12} more</li>}</ul>}
          </div>
        )}
      </Card>
    </div>
  );
};
