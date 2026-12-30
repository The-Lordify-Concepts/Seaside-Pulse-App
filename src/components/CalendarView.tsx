import React, { useMemo, useState } from 'react';
import { CalendarPlus, Download, FileUp, Pencil, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import { eventDates, readCalendarRows, schoolWeek, type CalendarRow } from '../../shared/calendar';
import { parseCsv } from '../../shared/csv';
import { schoolDay } from '../../shared/oversight';
import { SECTIONS } from '../../shared/school';
import type { SchoolEvent } from '../types/pulse';
import { downloadCsv } from '../utils/download';
import { EmptyState } from './ui/AppStates';
import { DateTile, SectionTag } from './WeekCard';
import { Btn, Card, Field, inputCls } from './admin/ui';

const TEMPLATE = [
  ['Date', 'End date', 'Activity', 'Time', 'Section', 'No school', 'Note'],
  ['25/01/2027', '', 'Open Day', '10 am', '', '', 'Parents of all sections are welcome'],
  ['15/02/2027', '19/02/2027', 'Mid-term break', '', '', 'Yes', ''],
  ['01/03/2027', '05/03/2027', 'Mock examinations', '', 'Secondary School', '', '']
];

const EventForm: React.FC<{ start?: SchoolEvent; mySection?: string; onDone: () => void }> = ({ start, mySection, onDone }) => {
  const { run, busy } = usePulse();
  const [e, setE] = useState({ title: start?.title || '', startsOn: start?.startsOn || '', endsOn: start?.endsOn || '', time: start?.time || '', section: mySection || start?.section || '', noSchool: !!start?.noSchool, note: start?.note || '' });
  const set = (patch: Partial<typeof e>) => setE((x) => ({ ...x, ...patch }));
  return (
    <form
      className="grid sm:grid-cols-2 gap-3"
      onSubmit={async (ev) => { ev.preventDefault(); const r = await run('saveEvent', { ...e, id: start?.id, endsOn: e.endsOn || undefined, section: e.section || undefined }); if (r.ok) onDone(); }}
    >
      <div className="sm:col-span-2"><Field label="Activity"><input required maxLength={100} value={e.title} onChange={(x) => set({ title: x.target.value })} placeholder="Open Day" className={inputCls} /></Field></div>
      <Field label="Date"><input required type="date" value={e.startsOn} onChange={(x) => set({ startsOn: x.target.value })} className={inputCls} /></Field>
      <Field label="Last day (if longer than one day)"><input type="date" min={e.startsOn} value={e.endsOn} onChange={(x) => set({ endsOn: x.target.value })} className={inputCls} /></Field>
      <Field label="Time (optional)"><input maxLength={30} value={e.time} onChange={(x) => set({ time: x.target.value })} placeholder="10 am" className={inputCls} /></Field>
      {mySection ? <Field label="For"><input readOnly value={mySection} className={`${inputCls} bg-slate-50`} /></Field> : (
        <Field label="For"><select value={e.section} onChange={(x) => set({ section: x.target.value })} className={inputCls}><option value="">The whole school</option>{SECTIONS.map((s) => <option key={s}>{s}</option>)}</select></Field>
      )}
      <div className="sm:col-span-2"><Field label="Note for families (optional)"><input maxLength={400} value={e.note} onChange={(x) => set({ note: x.target.value })} className={inputCls} /></Field></div>
      <label className="sm:col-span-2 flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer">
        <input type="checkbox" checked={e.noSchool} onChange={(x) => set({ noSchool: x.target.checked })} className="mt-0.5 h-4 w-4 accent-[#0040A0]" />
        <span><span className="font-semibold text-slate-800">There is no school</span><br />For holidays and breaks. Daily summaries and reminders to teachers pause on these days.</span>
      </label>
      <div className="sm:col-span-2 flex justify-end gap-2"><Btn type="button" tone="quiet" onClick={onDone}>Cancel</Btn><Btn type="submit" disabled={busy}>{start ? 'Save changes' : 'Add to calendar'}</Btn></div>
    </form>
  );
};

const ImportForm: React.FC<{ mySection?: string; onDone: () => void }> = ({ mySection, onDone }) => {
  const { run, busy } = usePulse();
  const [read, setRead] = useState<{ events: CalendarRow[]; problems: string[] } | null>(null);
  const take = async (f?: File) => {
    if (!f) return;
    const r = readCalendarRows(parseCsv(await f.text()));
    setRead({ ...r, events: mySection ? r.events.map((e) => ({ ...e, section: mySection })) : r.events });
  };
  return (
    <div className="space-y-3 text-xs text-slate-600">
      <p className="leading-relaxed">Fill in the sample file with Excel or Google Sheets, save it as CSV and choose it here. Dates are read day first, such as 25/01/2027.{mySection ? ` Everything is added for the ${mySection}.` : ' Leave Section empty for the whole school.'}</p>
      <div className="flex flex-wrap gap-2">
        <Btn tone="quiet" onClick={() => downloadCsv('school-calendar-sample.csv', TEMPLATE)}><Download className="w-4 h-4" /> Sample file</Btn>
        <label className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-lg bg-[#0040A0] text-white font-semibold cursor-pointer focus-within:ring-2 focus-within:ring-offset-2 focus-within:ring-[#0040A0]"><FileUp className="w-4 h-4" /> Choose file<input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ''; }} /></label>
      </div>
      {read && (
        <>
          {read.problems.length > 0 && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 text-amber-900 p-3"><div className="font-semibold">These rows will be left out:</div><ul className="list-disc pl-4 mt-1">{read.problems.slice(0, 10).map((p) => <li key={p}>{p}</li>)}{read.problems.length > 10 && <li>and {read.problems.length - 10} more</li>}</ul></div>}
          {read.events.length > 0 && (
            <>
              <ul className="rounded-lg border border-slate-200 divide-y divide-slate-100 max-h-64 overflow-y-auto">
                {read.events.map((e, i) => <li key={i} className="p-2.5"><span className="font-semibold text-slate-900">{e.title}</span><br />{eventDates({ id: '', ...e })} · {e.section || 'Whole school'}{e.noSchool ? ' · No school' : ''}</li>)}
              </ul>
              <div className="flex justify-end gap-2"><Btn tone="quiet" onClick={onDone}>Cancel</Btn><Btn disabled={busy} onClick={async () => { const r = await run('importEvents', { events: read.events }); if (r.ok) onDone(); }}>Add {read.events.length} {read.events.length === 1 ? 'activity' : 'activities'}</Btn></div>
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
  const { calendar, run, busy, settings } = usePulse();
  const [form, setForm] = useState<'add' | 'import' | string | null>(null);
  const [past, setPast] = useState(false);
  const role = currentUser?.role;
  const mySection = role === 'section_admin' ? currentUser?.linkedEntities.section : undefined;
  const canAdd = role === 'admin' || !!mySection;
  const canEdit = (e: SchoolEvent) => role === 'admin' || (!!mySection && e.section === mySection);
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
          <p className="text-xs sm:text-sm text-slate-600 mt-1">{role === 'parent' ? `You are reminded ${settings.eventNoticeDays > 1 ? `${settings.eventNoticeDays} days before, and again ` : ''}the day before each activity.` : 'Activities, holidays and important dates.'}</p>
        </div>
        {canAdd && !form && <div className="flex flex-wrap gap-2"><Btn onClick={() => setForm('add')}><CalendarPlus className="w-4 h-4" /> Add activity</Btn><Btn tone="quiet" onClick={() => setForm('import')}><FileUp className="w-4 h-4" /> Add from a file</Btn></div>}
      </header>

      {form === 'add' && <Card title="Add an activity"><EventForm mySection={mySection} onDone={() => setForm(null)} /></Card>}
      {form === 'import' && <Card title="Add the term’s activities from a file" right={<Btn tone="quiet" onClick={() => setForm(null)}>Close</Btn>}><ImportForm mySection={mySection} onDone={() => setForm(null)} /></Card>}

      {before > 0 && <button onClick={() => setPast(!past)} className="text-xs font-semibold text-[#0040A0] min-h-[36px]">{past ? 'Hide earlier activities' : `Show ${before} earlier ${before === 1 ? 'activity' : 'activities'}`}</button>}

      {months.length === 0 ? (
        <Card title="Nothing planned yet"><EmptyState icon={<CalendarPlus className="w-6 h-6" />} title="The calendar is empty" description={canAdd ? 'Add activities one by one, or the whole term from a file.' : 'The school’s activities will appear here.'} /></Card>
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
                          {e.noSchool && <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800">No school</span>}
                          {thisWeek && <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800">{today < week.from ? 'Next week' : 'This week'}</span>}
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
