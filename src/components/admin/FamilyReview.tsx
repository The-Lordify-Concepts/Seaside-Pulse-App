import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { usePulse } from '../../context/PulseContext';
import { needsFamilyReview } from '../../../shared/engine';
import { Btn, Card, inputCls } from './ui';

/** Families that were named after a surname and hold two or more children must be checked before parents are linked. */
export const FamilyReview: React.FC = () => {
  const { families, run, busy } = usePulse();
  const [moving, setMoving] = useState<{ id: string; title: string } | null>(null);
  const list = families.filter(needsFamilyReview);
  if (list.length === 0) return null;

  return (
    <Card
      title={`Review families (${list.length})`}
      subtitle="These families were named after a surname. Two unrelated families can share a surname, and a parent would then see the other family’s children. Check that each group really is one family. Parents cannot be linked to a family until you confirm it."
      right={<Btn disabled={busy} onClick={() => { if (window.confirm(`Confirm all ${list.length} families as correct? Only do this if you have checked them.`)) void run('confirmFamily', { all: true }); }}><ShieldCheck className="w-4 h-4" /> Confirm all {list.length}</Btn>}
    >
      <ul className="divide-y divide-slate-100">
        {list.map((f) => (
          <li key={f.id} className="py-3 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-slate-900">{f.displayTitle} <span className="font-normal text-slate-500">· {f.children.length} children</span></div>
              <Btn tone="quiet" className="min-h-[34px]" disabled={busy} onClick={() => run('confirmFamily', { familyId: f.id })}>These are one family</Btn>
            </div>
            <ul className="space-y-1.5">
              {f.children.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-800">{c.name}</span><span className="text-slate-500">{c.className}</span>
                  {moving?.id === c.id ? (
                    <form className="flex flex-wrap items-center gap-2" onSubmit={async (e) => { e.preventDefault(); const r = await run('moveStudent', { studentId: c.id, newFamilyTitle: moving.title }); if (r.ok) setMoving(null); }}>
                      <input aria-label={`New family for ${c.name}`} value={moving.title} onChange={(e) => setMoving({ id: c.id, title: e.target.value })} className={`${inputCls} max-w-[240px]`} />
                      <Btn type="submit" disabled={busy || !moving.title.trim()}>Move</Btn>
                      <Btn type="button" tone="quiet" onClick={() => setMoving(null)}>Cancel</Btn>
                    </form>
                  ) : (
                    <Btn tone="quiet" className="min-h-[30px] ml-auto" onClick={() => setMoving({ id: c.id, title: `${f.displayTitle.replace(/ Family$/, '')} (${c.name.split(' ')[0]}) Family`.replace('The The', 'The') })}>Not this family</Btn>
                  )}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </Card>
  );
};
