import React, { useEffect, useState } from 'react';
import { usePulse } from '../../context/PulseContext';
import type { AppSettings } from '../../types/pulse';
import { Btn, Card, Field, inputCls } from './ui';

const Toggle: React.FC<{ label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }> = ({ label, hint, checked, onChange }) => (
  <label className="flex items-start justify-between gap-4 py-3 cursor-pointer">
    <span className="text-xs"><span className="block font-semibold text-slate-900">{label}</span><span className="block text-slate-500 mt-0.5 leading-relaxed">{hint}</span></span>
    <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-[#0040A0]" />
  </label>
);

export const SettingsTab: React.FC = () => {
  const { settings, run, busy, families, students, parents, teachers } = usePulse();
  const [clearText, setClearText] = useState('');
  const [draft, setDraft] = useState<AppSettings>(settings);
  useEffect(() => setDraft(settings), [settings]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);
  const set = <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const num = (v: string, min: number, max: number, fallback: number) => Math.max(min, Math.min(max, Math.round(Number(v)) || fallback));

  return (
    <div className="space-y-5">
      <Card title="Public leaderboard" subtitle="What every parent and student can see. A family's own rank is always private to that family and the school.">
        <div className="divide-y divide-slate-100">
          <Toggle label="Show the public leaderboard" hint="When off, parents and students see only their own family's private rank." checked={draft.showPublicLeaderboard} onChange={(v) => set('showPublicLeaderboard', v)} />
          <Toggle label="Show scores next to the top families" hint="When off, only the names and positions are shown." checked={draft.showScoresOnPublicLeaderboard} onChange={(v) => set('showScoresOnPublicLeaderboard', v)} />
          <Toggle label="Show children's first names" hint="Off by default. When off, the public list shows only the family name." checked={draft.showChildFirstNamesOnPublicLeaderboard} onChange={(v) => set('showChildFirstNamesOnPublicLeaderboard', v)} />
        </div>
        <div className="mt-3 max-w-xs">
          <Field label="Families shown on the public list" hint="Between 1 and 10."><input type="number" min={1} max={10} value={draft.publicTopCount} onChange={(e) => set('publicTopCount', num(e.target.value, 1, 10, 3))} className={inputCls} /></Field>
        </div>
      </Card>

      <Card title="Fair-play checks" subtitle="Awards that trip these checks are held for your review. They still count while they wait.">
        <div className="grid sm:grid-cols-2 gap-4 max-w-xl">
          <Field label="Review any award of at least" hint="points"><input type="number" min={1} max={500} value={draft.flagThresholdPoints} onChange={(e) => set('flagThresholdPoints', num(e.target.value, 1, 500, 25))} className={inputCls} /></Field>
          <Field label="Review when one teacher gives one student" hint="this many awards within an hour"><input type="number" min={2} max={20} value={draft.flagRapidAwardCount} onChange={(e) => set('flagRapidAwardCount', num(e.target.value, 2, 20, 3))} className={inputCls} /></Field>
        </div>
      </Card>

      <Card title="Clear sample data" subtitle="Removes every family, student, parent, teacher, point and message, and every sign-in except administrators. Use it once, before the real school is imported. It cannot be undone.">
        <div className="text-xs text-slate-600 mb-3">Right now: {families.length} families, {students.length} students, {parents.length} parents, {teachers.length} teachers.</div>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Type CLEAR to confirm"><input value={clearText} onChange={(e) => setClearText(e.target.value)} className={`${inputCls} max-w-[160px]`} autoCapitalize="characters" /></Field>
          <Btn tone="danger" disabled={busy || clearText.trim().toUpperCase() !== 'CLEAR'} onClick={async () => { if (window.confirm('Remove all families, students, parents, teachers and their sign-ins? Administrators are kept. This cannot be undone.')) { const r = await run('clearSampleData', { confirm: clearText }); if (r.ok) setClearText(''); } }}>Clear all school data</Btn>
        </div>
      </Card>

      <div className="flex justify-end gap-2 sticky bottom-16 xl:bottom-4">
        <Btn tone="quiet" disabled={!dirty} onClick={() => setDraft(settings)}>Undo changes</Btn>
        <Btn disabled={!dirty || busy} onClick={() => run('updateSettings', { patch: draft })}>Save settings</Btn>
      </div>
    </div>
  );
};
