import React, { useMemo, useState } from 'react';
import { FileUp, Download } from 'lucide-react';
import { usePulse, type RunResult } from '../../context/PulseContext';
import { parseCsv } from '../../../shared/csv';
import { IMPORT_BATCH } from '../../../shared/engine';
import type { TempCredential } from '../../lib/api';
import { downloadCsv } from '../../utils/download';
import { Btn, Card, inputCls } from './ui';

type Kind = 'students' | 'parents' | 'teachers';
type Field = { key: string; label: string; aliases: string[]; required?: boolean };

const KINDS: Record<Kind, {
  tab: string; title: string; subtitle: string; action: 'importStudents' | 'importParents' | 'importTeachers'; noun: string;
  fields: Field[]; valid: (r: Record<string, string>) => boolean; need: string; template: string[][]; sample: string;
}> = {
  students: {
    tab: 'Students', noun: 'student', action: 'importStudents',
    title: 'Import students from a CSV file',
    subtitle: 'One student per row. Families that do not exist yet are created for you, and each student is placed in their class.',
    fields: [
      { key: 'name', label: 'Name', aliases: ['name', 'student', 'student name', 'full name'], required: true },
      { key: 'yearGroup', label: 'Year group', aliases: ['year', 'year group', 'yeargroup', 'grade'] },
      { key: 'className', label: 'Class', aliases: ['class', 'class name', 'classroom'], required: true },
      { key: 'family', label: 'Family', aliases: ['family', 'family name', 'household'], required: true }
    ],
    valid: (r) => !!(r.name && r.className && r.family),
    need: 'Name, Class and Family (Year group is optional)',
    template: [['Name', 'Year group', 'Class', 'Family'], ['Ada Okoro', 'Year 5', '5A', 'The Okoro Family'], ['Tobi Okoro', 'Year 3', '3B', 'The Okoro Family']],
    sample: 'Name,Year group,Class,Family\nAda Okoro,Year 5,5A,The Okoro Family'
  },
  parents: {
    tab: 'Parents', noun: 'parent', action: 'importParents',
    title: 'Import parents from a CSV file',
    subtitle: 'Each parent is linked to their family, so they see only their own children. Import the students first. Name the family, or give one child (and the class if two children share a name).',
    fields: [
      { key: 'name', label: 'Name', aliases: ['name', 'parent', 'parent name', 'guardian', 'full name'], required: true },
      { key: 'family', label: 'Family', aliases: ['family', 'family name', 'household'] },
      { key: 'child', label: 'Child', aliases: ['child', 'student', 'child name', 'student name', 'ward'] },
      { key: 'className', label: 'Class', aliases: ['class', 'class name', 'classroom'] },
      { key: 'email', label: 'Email', aliases: ['email', 'email address', 'e-mail'] },
      { key: 'phone', label: 'Phone', aliases: ['phone', 'phone number', 'mobile', 'whatsapp', 'telephone'] }
    ],
    valid: (r) => !!(r.name && (r.family || r.child)),
    need: 'Name, and either Family or Child (Class, Email and Phone are optional)',
    template: [['Name', 'Family', 'Child', 'Class', 'Email', 'Phone'], ['Ngozi Okoro', 'The Okoro Family', '', '', 'ngozi@example.com', '0803 123 4567'], ['Emeka Okoro', '', 'Ada Okoro', '5A', '', '']],
    sample: 'Name,Family,Child,Class,Email,Phone\nNgozi Okoro,The Okoro Family,,,ngozi@example.com,0803 123 4567'
  },
  teachers: {
    tab: 'Teachers', noun: 'teacher', action: 'importTeachers',
    title: 'Import teachers from a CSV file',
    subtitle: 'Each teacher is given their classes, and can award points only to students in those classes. Several classes can be separated with a semicolon, for example 5A; 5B.',
    fields: [
      { key: 'name', label: 'Name', aliases: ['name', 'teacher', 'teacher name', 'full name'], required: true },
      { key: 'email', label: 'Email', aliases: ['email', 'email address', 'e-mail'] },
      { key: 'classes', label: 'Classes', aliases: ['classes', 'class', 'assigned classes', 'class names'] }
    ],
    valid: (r) => !!r.name,
    need: 'Name (Email and Classes are optional)',
    template: [['Name', 'Email', 'Classes'], ['Marcus Reed', 'marcus.reed@example.com', '5A; 5B'], ['Funke Adeyemi', '', '3B']],
    sample: 'Name,Email,Classes\nMarcus Reed,marcus.reed@example.com,5A; 5B'
  }
};

export const ImportTab: React.FC<{ onCredentials?: (r: RunResult) => void }> = ({ onCredentials }) => {
  const { run, busy } = usePulse();
  const [kind, setKind] = useState<Kind>('students');
  const [text, setText] = useState('');
  const [accounts, setAccounts] = useState(true);
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<{ added: number; errors: string[]; logins: number } | null>(null);
  const cfg = KINDS[kind];

  const parsed = useMemo(() => {
    const rows = parseCsv(text);
    if (rows.length < 2) return { rows: [] as Record<string, string>[], missing: [] as string[], skipped: 0 };
    const head = rows[0].map((h) => h.toLowerCase().trim());
    const idx: Record<string, number> = Object.fromEntries(cfg.fields.map((f) => [f.key, head.findIndex((h) => f.aliases.includes(h))]));
    const missing = cfg.fields.filter((f) => f.required && idx[f.key] < 0).map((f) => f.label);
    const all = rows.slice(1).map((r) => Object.fromEntries(cfg.fields.map((f) => [f.key, idx[f.key] >= 0 ? r[idx[f.key]] || '' : ''])));
    const good = all.filter(cfg.valid);
    return { rows: good, missing, skipped: all.length - good.length };
  }, [text, cfg]);

  const switchKind = (k: Kind) => { setKind(k); setText(''); setResult(null); };

  const onFile = async (f?: File | null) => {
    if (!f) return;
    if (f.size > 1_000_000) { setResult({ added: 0, errors: ['That file is too large. Please split it into smaller files.'], logins: 0 }); return; }
    setResult(null);
    setText(await f.text());
  };

  const start = async () => {
    const total = parsed.rows.length;
    const creds: TempCredential[] = [];
    const errors: string[] = [];
    let added = 0;
    setResult(null);
    for (let i = 0; i < total; i += IMPORT_BATCH) {
      setProgress(`Importing ${Math.min(i + IMPORT_BATCH, total)} of ${total}…`);
      const args = { rows: parsed.rows.slice(i, i + IMPORT_BATCH), offset: i, ...(kind === 'students' ? { createAccounts: accounts } : {}) };
      const r = await run(cfg.action, args, { quiet: true });
      const d = (r.data || { added: 0, errors: [] }) as { added: number; errors: string[] };
      if (!r.ok && !d.errors?.length) { errors.push(r.message || 'Something went wrong. Please try again.'); break; }
      added += d.added || 0;
      errors.push(...(d.errors || []));
      if (r.credentials?.length) creds.push(...r.credentials);
    }
    setProgress(null);
    setResult({ added, errors, logins: creds.length });
    if (added > 0 && errors.length === 0) setText('');
    if (creds.length && onCredentials) onCredentials({ ok: true, message: '', credentials: creds } as RunResult);
  };

  const cols = cfg.fields;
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
        <p className="text-xs text-slate-600 mb-3">Everyone imported gets an automatic username and a one-time password, shown to you once when the import finishes. {kind === 'students' ? 'Order: import students, then parents, then teachers.' : ''}</p>
        <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-slate-300 rounded-xl p-6 text-xs text-slate-600 cursor-pointer hover:bg-slate-50">
          <FileUp className="w-6 h-6 text-[#0040A0]" />
          <span className="font-semibold">Choose a CSV file</span>
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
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
                <div className="overflow-x-auto border border-slate-200 rounded-lg"><table className="w-full min-w-[420px]"><thead><tr className="text-left text-slate-500 bg-slate-50">{cols.map((c) => <th key={c.key} className="p-2 font-medium">{c.label}</th>)}</tr></thead>
                  <tbody>{parsed.rows.slice(0, 6).map((r, i) => <tr key={i} className="border-t border-slate-100">{cols.map((c) => <td key={c.key} className="p-2">{r[c.key]}</td>)}</tr>)}</tbody></table></div>
                {parsed.rows.length > 6 && <p className="text-slate-500">…and {parsed.rows.length - 6} more.</p>}
                <Btn disabled={busy || !!progress || parsed.rows.length === 0} onClick={() => void start()}>{progress || `Import ${parsed.rows.length} ${cfg.noun}${parsed.rows.length === 1 ? '' : 's'}`}</Btn>
              </>
            )}
          </div>
        )}

        {result && (
          <div className={`mt-4 p-3 rounded-lg text-xs border ${result.errors.length ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`} role="status">
            <div className="font-semibold">{result.added} {cfg.noun}{result.added === 1 ? '' : 's'} added{result.logins ? `, ${result.logins} sign-in${result.logins === 1 ? '' : 's'} created` : ''}.</div>
            {result.errors.length > 0 && <ul className="mt-1 list-disc pl-4">{result.errors.slice(0, 12).map((e) => <li key={e}>{e}</li>)}{result.errors.length > 12 && <li>and {result.errors.length - 12} more</li>}</ul>}
          </div>
        )}
      </Card>
    </div>
  );
};
