import { can } from '../../shared/access';
import React, { useMemo, useState } from 'react';
import { CalendarPlus, Download, FileUp, Pencil, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import { eventDates, isRoutine, readCalendarRows, schoolWeek, type CalendarRow } from '../../shared/calendar';
import { parseCsv } from '../../shared/csv';
import { WordError, cannotRead, isWordFile, readWordFile } from '../../shared/word';
import { readWordCalendar } from '../../shared/wordCalendar';
import { schoolDay } from '../../shared/oversight';
import { SECTIONS } from '../../shared/school';
import type { SchoolEvent } from '../types/pulse';
import { downloadCsv } from '../utils/download';
import { EmptyState } from './ui/AppStates';
import { DateTile, SectionTag } from './WeekCard';
import { Btn, Card, Field, inputCls } from './admin/ui';
import { FormCard } from './ui/Form';

const TEMPLATE = [
  ['Date', 'End date', 'Activity', 'Time', 'Section', 'No school', 'Note'],
  ['25/01/2027', '', 'Open Day', '10 am', '', '', 'Parents of all sections are welcome'],
  ['15/02/2027', '19/02/2027', 'Mid-term break', '', '', 'Yes', ''],
  ['01/03/2027', '05/03/2027', 'Mock examinations', '', 'Secondary School', '', '']
];

const EventForm: React.FC<{ start?: SchoolEvent; mySection?: string; onDone: () => void }> = ({ start, mySection, onDone }) => {
  const { run, busy } = usePulse();
  const [e, setE] = useState({ title: start?.title || '', startsOn: start?.startsOn || '', endsOn: start?.endsOn || '', time: start?.time || '', section: mySection || start?.section || '', noSchool: !!start?.noSchool, quiet: start?.quiet, note: start?.note || '' });
  const set = (patch: Partial<typeof e>) => setE((x) => ({ ...x, ...patch }));
  return (
    <form
      className="grid sm:grid-cols-2 gap-4"
      onSubmit={async (ev) => { ev.preventDefault(); const r = await run('saveEvent', { ...e, id: start?.id, endsOn: e.endsOn || undefined, section: e.section || undefined }); if (r.ok) onDone(); }}
    >
      <div className="sm:col-span-2"><Field label="Activity"><input required maxLength={100} value={e.title} onChange={(x) => set({ title: x.target.value })} placeholder="Open Day" className={inputCls} /></Field></div>
      <Field label="Date"><input required type="date" value={e.startsOn} onChange={(x) => set({ startsOn: x.target.value })} className={inputCls} /></Field>
      <Field label="Last day (if longer than one day)"><input type="date" min={e.startsOn} value={e.endsOn} onChange={(x) => set({ endsOn: x.target.value })} className={inputCls} /></Field>
      <Field label="Time in Nigeria (optional)"><input maxLength={30} value={e.time} onChange={(x) => set({ time: x.target.value })} placeholder="10 am" className={inputCls} /></Field>
      {mySection ? <Field label="For"><input readOnly value={mySection} className={`${inputCls} bg-slate-50`} /></Field> : (
        <Field label="For"><select value={e.section} onChange={(x) => set({ section: x.target.value })} className={inputCls}><option value="">The whole school</option>{SECTIONS.map((s) => <option key={s}>{s}</option>)}</select></Field>
      )}
      <div className="sm:col-span-2"><Field label="Note for families (optional)"><input maxLength={400} value={e.note} onChange={(x) => set({ note: x.target.value })} className={inputCls} /></Field></div>
      <label className="pick sm:col-span-2 flex items-start gap-3 rounded-lg p-3.5 text-xs text-slate-700">
        <input type="checkbox" role="switch" checked={e.noSchool} onChange={(x) => set({ noSchool: x.target.checked })} className="mt-0.5 h-4 w-4 accent-[#0040A0]" />
        <span><span className="font-semibold text-slate-800">There is no school</span><br />For holidays and breaks. Daily summaries and reminders to teachers pause on these days.</span>
      </label>
      <label className="pick sm:col-span-2 flex items-start gap-3 rounded-lg p-3.5 text-xs text-slate-700">
        <input type="checkbox" role="switch" checked={!(e.quiet ?? isRoutine(e.title))} onChange={(x) => set({ quiet: !x.target.checked })} className="mt-0.5 h-4 w-4 accent-[#0040A0]" />
        <span><span className="font-semibold text-slate-800">Send a reminder the day before</span><br />Untick for things that come round every week. They are still in Monday’s message.</span>
      </label>
      <div className="sm:col-span-2 flex justify-end gap-2"><Btn type="button" tone="quiet" onClick={onDone}>Cancel</Btn><Btn type="submit" disabled={busy}>{start ? 'Save changes' : 'Add to calendar'}</Btn></div>
    </form>
  );
};

/** Reads a Word document or a CSV file. Nothing leaves this device until the person has looked it over. */
const readFile = async (f: File): Promise<{ events: CalendarRow[]; problems: string[] }> => {
  const no = cannotRead(f);
  if (no) return { events: [], problems: [no] };
  try {
    return isWordFile(f) ? readWordCalendar(await readWordFile(f)) : readCalendarRows(parseCsv(await f.text()));
  } catch (e) {
    return { events: [], problems: [e instanceof WordError ? e.message : 'This file could not be read. Please check it and try again.'] };
  }
};

const AS_WRITTEN = 'file';
const ImportForm: React.FC<{ mySection?: string; onDone: () => void }> = ({ mySection, onDone }) => {
  const { run, busy } = usePulse();
  const [target, setTarget] = useState(mySection || '');
  const [read, setRead] = useState<{ name: string; events: CalendarRow[]; problems: string[] } | null>(null);
  const [out, setOut] = useState<Set<number>>(new Set());
  const [replace, setReplace] = useState(false);
  const [working, setWorking] = useState(false);
  const take = async (f?: File) => {
    if (!f) return;
    setWorking(true);
    const r = await readFile(f);
    setRead({ ...r, name: f.name });
    setOut(new Set());
    setWorking(false);
  };
  const section = target === 'all' ? undefined : target;
  const events = (read?.events || []).map((e) => (target === AS_WRITTEN ? e : { ...e, section }));
  const chosen = events.filter((_, i) => !out.has(i));
  const unsure = events.filter((e) => e.check).length;
  const add = async () => {
    const r = await run('importEvents', { events: chosen.map(({ check: _c, ...e }) => e), replace: replace && target !== AS_WRITTEN });
    if (r.ok) onDone();
  };
  return (
    <div className="space-y-4 text-xs text-slate-600">
      {mySection ? <p className="leading-relaxed">Everything in the file is added for the <strong className="text-slate-900">{mySection}</strong>. Only its families, students and teachers will see it.</p> : (
        <div className="max-w-sm"><Field label="Who is this calendar for?"><select value={target} onChange={(e) => setTarget(e.target.value)} className={inputCls}>
          <option value="">Choose…</option>{SECTIONS.map((s) => <option key={s} value={s}>{s}</option>)}<option value="all">The whole school</option><option value={AS_WRITTEN}>As written in the file’s Section column</option>
        </select></Field></div>
      )}
      <div className="rounded-lg bg-slate-50 p-3 leading-relaxed space-y-1">
        <p><strong className="text-slate-900">Word document (.docx):</strong> a table with the columns Date and Activity, or lines such as “Open Day: 25 January 2027”. A term calendar with several dates in one week also works.</p>
        <p><strong className="text-slate-900">Excel or Google Sheets:</strong> fill in the sample file and save it as CSV. Dates are read day first.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <label className={`inline-flex items-center gap-1.5 px-5 min-h-[48px] raised rounded-full tone-blue text-white text-sm font-bold focus-within:ring-2 focus-within:ring-offset-2 focus-within:ring-[#0040A0] ${target && !working ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'}`}><FileUp className="w-4 h-4" /> {working ? 'Reading…' : read ? 'Choose another file' : 'Choose file'}<input type="file" disabled={!target || working} accept=".docx,.csv,text/csv" className="sr-only" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ''; }} /></label>
        <Btn tone="quiet" onClick={() => downloadCsv('school-calendar-sample.csv', TEMPLATE)}><Download className="w-4 h-4" /> Sample for Excel</Btn>
      </div>
      {read && (
        <>
          {read.problems.length > 0 && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 text-amber-900 p-3"><div className="font-semibold">{read.events.length ? 'These could not be used:' : 'Nothing could be added:'}</div><ul className="list-disc pl-4 mt-1 space-y-0.5">{read.problems.slice(0, 15).map((p, i) => <li key={i} className="break-words">{p}</li>)}{read.problems.length > 15 && <li>and {read.problems.length - 15} more</li>}</ul></div>}
          {events.length > 0 && (
            <>
              <p className="leading-relaxed"><strong className="text-slate-900">{events.length} {events.length === 1 ? 'activity' : 'activities'} found in {read.name}.</strong> Please look them over and untick any that are wrong.{unsure > 0 ? ` ${unsure} ${unsure === 1 ? 'needs' : 'need'} a second look.` : ''}{events.some((e) => e.noSchool) ? '' : ' No holiday was found: add holidays yourself, so that reminders pause on those days.'}</p>
              <ul className="rounded-lg border border-slate-200 divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {events.map((e, i) => (
                  <li key={i} className={e.check ? 'bg-amber-50' : ''}>
                    <label className="flex items-start gap-2.5 p-2.5 cursor-pointer">
                      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#0040A0]" checked={!out.has(i)} onChange={() => setOut((o) => { const n = new Set(o); if (!n.delete(i)) n.add(i); return n; })} />
                      <span className="min-w-0"><span className="font-semibold text-slate-900 break-words">{e.title}</span><br />{eventDates({ id: '', ...e })} · {e.section || 'Whole school'}{e.noSchool ? ' · No school' : ''}{e.check && <span className="block text-amber-900 mt-0.5">{e.check}</span>}</span>
                    </label>
                  </li>
                ))}
              </ul>
              {target !== AS_WRITTEN && (
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input type="checkbox" checked={replace} onChange={(x) => setReplace(x.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#0040A0]" />
                  <span><span className="font-semibold text-slate-800">This is a corrected list</span><br />Removes the other activities {section ? `of the ${section}` : 'of the whole school'} between the first and the last date in this file.{section ? ' Other sections and whole-school activities stay.' : ' The sections’ own activities stay.'}</span>
                </label>
              )}
              <div className="flex justify-end gap-2"><Btn tone="quiet" onClick={onDone}>Cancel</Btn><Btn disabled={busy || !target || !chosen.length} onClick={() => void add()}>Add {chosen.length} {chosen.length === 1 ? 'activity' : 'activities'}</Btn></div>
            </>
          )}
        </>
      )}
    </div>
  );
};

/** The school calendar. Everyone sees what concerns them; administrators also change it here. */
export const CalendarView: React.FC = () => {
  const { currentUser } = useAuth();
  const { calendar, run, busy } = usePulse();
  const [form, setForm] = useState<'add' | 'import' | string | null>(null);
  const [past, setPast] = useState(false);
  const role = currentUser?.role;
  const mySection = role === 'section_admin' ? currentUser?.linkedEntities.section : undefined;
  const canAdd = role === 'admin' || (!!mySection && can(currentUser, 'editCalendar'));
  const canEdit = (e: SchoolEvent) => role === 'admin' || (canAdd && !!mySection && e.section === mySection);
  const today = schoolDay();
  const week = schoolWeek(today);
  const { months, before } = useMemo(() => {
    const all = [...calendar].sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.title.localeCompare(b.title));
    const old = all.filter((e) => (e.endsOn || e.startsOn) < today);
    const groups = new Map<string, SchoolEvent[]>();
    (past ? all : all.filter((e) => !old.includes(e))).forEach((e) => {
      const m = new Date(`${e.startsOn}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      groups.set(m, [...(groups.get(m) || []), e]);
    });
    return { months: [...groups], before: old.length };
  }, [calendar, past, today]);

  return (
    <div className="space-y-5">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">School calendar</h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">{role === 'parent' ? 'You get the week’s activities every Monday, and a reminder the day before the important ones.' : mySection ? `You look after the calendar of the ${mySection}. Whole-school activities are added by the Super Admin.` : 'Activities, holidays and important dates.'}</p>
        </div>
        {canAdd && !form && <div className="flex flex-wrap gap-2"><Btn onClick={() => setForm('add')}><CalendarPlus className="w-4 h-4" /> Add activity</Btn><Btn tone="quiet" onClick={() => setForm('import')}><FileUp className="w-4 h-4" /> {mySection ? `Upload the ${mySection} calendar` : 'Upload a calendar'}</Btn></div>}
      </header>

      {form === 'add' && <FormCard title="Add an activity" subtitle="Everyone it concerns sees it in PULSE" icon={CalendarPlus} onClose={() => setForm(null)}><EventForm mySection={mySection} onDone={() => setForm(null)} /></FormCard>}
      {form === 'import' && <FormCard title={mySection ? `Upload the ${mySection} calendar` : 'Upload a calendar'} subtitle="From Word, Excel or Google Sheets" icon={FileUp} tone="gold" onClose={() => setForm(null)}><ImportForm mySection={mySection} onDone={() => setForm(null)} /></FormCard>}

      {before > 0 && <button onClick={() => setPast(!past)} className="text-xs font-semibold text-[#0040A0] min-h-[36px]">{past ? 'Hide earlier activities' : `Show ${before} earlier ${before === 1 ? 'activity' : 'activities'}`}</button>}

      {months.length === 0 ? (
        <Card title="Nothing planned yet"><EmptyState icon={<CalendarPlus className="w-6 h-6" />} title="The calendar is empty" description={canAdd ? 'Add activities one by one, or upload the whole term from a Word document.' : 'The school’s activities will appear here.'} /></Card>
      ) : months.map(([month, events]) => (
        <Card key={month} title={month}>
          <ul className="divide-y divide-slate-100">
            {events.map((e) => {
              const over = (e.endsOn || e.startsOn) < today;
              const thisWeek = !over && e.startsOn <= week.to && (e.endsOn || e.startsOn) >= week.from;
              return (
                <li key={e.id} className="py-3">
                  {form === e.id ? <EventForm start={e} mySection={mySection} onDone={() => setForm(null)} /> : (
                    <div className="flex items-start gap-3">
                      <DateTile day={e.startsOn} muted={!!e.noSchool || over} />
                      <div className="flex-1 min-w-0 text-xs text-slate-600">
                        <div className="font-semibold text-slate-900 text-sm break-words">{e.title}</div>
                        <div>{eventDates(e)}</div>
                        {e.note && <p className="mt-1 leading-relaxed break-words">{e.note}</p>}
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          <SectionTag e={e} />
                          {e.noSchool && <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800">No school</span>}
                          {thisWeek && <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800">{today < week.from ? 'Next week' : 'This week'}</span>}
                        </div>
                      </div>
                      {canEdit(e) && (
                        <div className="flex gap-1 shrink-0">
                          <button aria-label={`Change ${e.title}`} onClick={() => setForm(e.id)} className="w-10 h-10 inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"><Pencil className="w-4 h-4" /></button>
                          <button aria-label={`Remove ${e.title}`} disabled={busy} onClick={() => { if (window.confirm(`Remove “${e.title}” from the calendar?`)) void run('deleteEvent', { id: e.id }); }} className="w-10 h-10 inline-flex items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50"><Trash2 className="w-4 h-4" /></button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
    </div>
  );
};
