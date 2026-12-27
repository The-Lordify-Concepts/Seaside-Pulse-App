import React, { useMemo, useState } from 'react';
import { FileUp, Download } from 'lucide-react';
import { usePulse } from '../../context/PulseContext';
import { parseCsv } from '../../../shared/csv';
import { downloadCsv } from '../../utils/download';
import { Btn, Card, inputCls } from './ui';

const ALIASES: Record<string, string[]> = {
  name: ['name', 'student', 'student name', 'full name'],
  yearGroup: ['year', 'year group', 'yeargroup', 'grade'],
  className: ['class', 'class name', 'classroom'],
  family: ['family', 'family name', 'household']
};

export const ImportTab: React.FC = () => {
  const { run, busy } = usePulse();
  const [text, setText] = useState('');
  const [result, setResult] = useState<{ added: number; errors: string[] } | null>(null);

  const parsed = useMemo(() => {
    const rows = parseCsv(text);
    if (rows.length < 2) return { rows: [] as { name: string; yearGroup: string; className: string; family: string }[], missing: [] as string[], skipped: 0 };
    const head = rows[0].map((h) => h.toLowerCase().trim());
    const idx = Object.fromEntries(Object.entries(ALIASES).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]));
    const missing = ['name', 'className', 'family'].filter((k) => idx[k] < 0);
    const out = rows.slice(1).map((r) => ({ name: r[idx.name] || '', yearGroup: idx.yearGroup >= 0 ? r[idx.yearGroup] || '' : '', className: r[idx.className] || '', family: r[idx.family] || '' }));
    return { rows: out.filter((r) => r.name && r.className && r.family), missing, skipped: out.filter((r) => !(r.name && r.className && r.family)).length };
  }, [text]);

  const onFile = async (f?: File | null) => {
    if (!f) return;
    if (f.size > 1_000_000) { setResult({ added: 0, errors: ['That file is too large. Please split it into files of under 1,000 students.'] }); return; }
    setResult(null);
    setText(await f.text());
  };

  return (
    <div className="space-y-5">
      <Card
        title="Import students from a CSV file"
        subtitle="One student per row. Families that do not exist yet are created for you. Nothing is changed until you press Import."
        right={<Btn tone="quiet" onClick={() => downloadCsv('pulse-student-import-template.csv', [['Name', 'Year group', 'Class', 'Family'], ['Ada Okoro', 'Year 5', '5A', 'The Okoro Family'], ['Tobi Okoro', 'Year 3', '3B', 'The Okoro Family']])}><Download className="w-4 h-4" /> Template</Btn>}
      >
        <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-slate-300 rounded-xl p-6 text-xs text-slate-600 cursor-pointer hover:bg-slate-50">
          <FileUp className="w-6 h-6 text-[#0040A0]" />
          <span className="font-semibold">Choose a CSV file</span>
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
        </label>
        <div className="mt-3">
          <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="csv-paste">Or paste the rows here</label>
          <textarea id="csv-paste" rows={5} value={text} onChange={(e) => { setText(e.target.value); setResult(null); }} className={`${inputCls} font-mono text-xs`} placeholder={'Name,Year group,Class,Family\nAda Okoro,Year 5,5A,The Okoro Family'} />
        </div>

        {text.trim() && (
          <div className="mt-4 text-xs space-y-3">
            {parsed.missing.length > 0 ? (
              <p className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">The first row must have these columns: Name, Class, Family (Year group is optional). Missing: {parsed.missing.join(', ')}.</p>
            ) : (
              <>
                <p className="text-slate-700"><strong>{parsed.rows.length}</strong> students ready to import{parsed.skipped > 0 && <span className="text-amber-700"> · {parsed.skipped} rows skipped because something is blank</span>}.</p>
                <div className="overflow-x-auto border border-slate-200 rounded-lg"><table className="w-full min-w-[420px]"><thead><tr className="text-left text-slate-500 bg-slate-50"><th className="p-2 font-medium">Name</th><th className="p-2 font-medium">Year</th><th className="p-2 font-medium">Class</th><th className="p-2 font-medium">Family</th></tr></thead>
                  <tbody>{parsed.rows.slice(0, 6).map((r, i) => <tr key={i} className="border-t border-slate-100"><td className="p-2">{r.name}</td><td className="p-2">{r.yearGroup}</td><td className="p-2">{r.className}</td><td className="p-2">{r.family}</td></tr>)}</tbody></table></div>
                {parsed.rows.length > 6 && <p className="text-slate-500">…and {parsed.rows.length - 6} more.</p>}
                <Btn disabled={busy || parsed.rows.length === 0} onClick={async () => { const r = await run('importStudents', { rows: parsed.rows }); const d = (r.data || { added: 0, errors: [] }) as { added: number; errors: string[] }; setResult(d); if (r.ok && d.errors.length === 0) setText(''); }}>Import {parsed.rows.length} students</Btn>
              </>
            )}
          </div>
        )}

        {result && (
          <div className={`mt-4 p-3 rounded-lg text-xs border ${result.errors.length ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`} role="status">
            <div className="font-semibold">{result.added} students added.</div>
            {result.errors.length > 0 && <ul className="mt-1 list-disc pl-4">{result.errors.slice(0, 10).map((e) => <li key={e}>{e}</li>)}{result.errors.length > 10 && <li>and {result.errors.length - 10} more</li>}</ul>}
          </div>
        )}
      </Card>
    </div>
  );
};
