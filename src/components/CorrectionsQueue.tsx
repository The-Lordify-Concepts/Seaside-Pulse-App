import React, { useState } from 'react';
import { shortClasses } from '../../shared/teaching';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import { Btn, Field, inputCls } from './admin/ui';
import { FormDialog, PointsPicker } from './ui/Form';
import { CheckCircle2, XCircle, Clock, AlertCircle, ShieldAlert, Lock, UserCheck } from 'lucide-react';
import { EmptyStateCard } from './ui/Visuals';
import { CorrectionRequest } from '../types/pulse';
import { canResolveCorrection } from '../utils/permissions';

export const CorrectionsQueue: React.FC = () => {
  const { currentUser } = useAuth();
  const { corrections, resolveCorrection, families, activities } = usePulse();
  const [selectedCorrection, setSelectedCorrection] = useState<CorrectionRequest | null>(null);
  const [decision, setDecision] = useState<'resolved' | 'declined'>('resolved');
  const [resolutionNote, setResolutionNote] = useState('');
  const [pointsDelta, setPointsDelta] = useState<number>(5);

  const role = currentUser?.role || 'parent';
  const assignedClasses = currentUser?.linkedEntities.assignedClasses || [];
  const parentFamilyId = currentUser?.linkedEntities.familyId;

  // Student Access Denied Guard
  if (role === 'student') {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-lg mx-auto my-12 space-y-4">
        <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">Right of Correction Portal</h2>
        <p className="text-xs text-slate-600 leading-relaxed">
          Point corrections and register reviews are processed between parents and authorized school teachers. If you have questions about a recent class point or homework mark, please speak with your class teacher or family.
        </p>
      </div>
    );
  }

  // Role-filtered corrections
  const accessibleCorrections = corrections.filter((c) => {
    if (role === 'parent') {
      return c.familyId === parentFamilyId;
    }
    if (role === 'teacher') {
      const fam = families.find((f) => f.id === c.familyId);
      if (!fam) return false;
      const student = fam.children.find((child) => child.name === c.studentName);
      return student ? assignedClasses.includes(student.className) : true;
    }
    return true; // Admin sees all
  });

  const pendingList = accessibleCorrections.filter((c) => c.status === 'pending');
  const resolvedList = accessibleCorrections.filter((c) => c.status !== 'pending');

  const handleResolveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCorrection || !resolutionNote.trim()) return;

    resolveCorrection(
      selectedCorrection.id,
      decision,
      resolutionNote.trim(),
      decision === 'resolved' ? Number(pointsDelta) : 0
    );

    setSelectedCorrection(null);
    setResolutionNote('');
    setPointsDelta(0);
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 md:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 sm:gap-6">
          <div>
            <h1 className="text-xl sm:text-2xl md:text-3xl font-bold tracking-tight text-slate-900 mt-1">
              {role === 'parent' ? 'My Family Correction Inquiries' : 'Parent Correction Requests'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-2xl leading-relaxed">
              {role === 'parent'
                ? 'Review status and official teacher responses for point activities and attendance records submitted for verification.'
                : 'PULSE Rule: If an attendance record or assignment log is in question, parents can request a review. Teachers and pastoral leads review and adjust records with full transparency.'}
            </p>
          </div>

          <div className="flex items-center gap-3 self-start lg:self-auto">
            <span className="text-xs font-mono font-semibold px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
              {pendingList.length} Pending Inquiries
            </span>
          </div>
        </div>
      </div>

      {/* Pending Requests Queue */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-3.5 sm:p-4 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <h2 className="text-xs sm:text-sm font-bold text-slate-900">
            {role === 'parent' ? 'Your Pending Requests' : `Pending Inquiries (${pendingList.length})`}
          </h2>
          <span className="text-xs text-slate-500">
            {role === 'parent' ? 'Awaiting school staff review' : role === 'teacher' ? `Assigned to ${shortClasses(assignedClasses)}` : role === 'section_admin' ? 'Your section' : 'School-wide action queue'}
          </span>
        </div>

        <div className="divide-y divide-slate-100">
          {pendingList.length === 0 ? (
            <div className="py-8 px-4">
              <EmptyStateCard
                variant="corrections"
                title={role === 'parent' ? 'All clear — no pending inquiries' : 'Inbox zero — records look great'}
                description={
                  role === 'parent'
                    ? 'Your family point records are verified. If something looks off later, you can request a correction from the activity list.'
                    : 'There are no open correction requests for your classes right now. New parent inquiries will appear here.'
                }
              />
            </div>
          ) : (
            pendingList.map((req) => {
              const activity = activities.find((a) => a.id === req.activityId);
              const canResolve = canResolveCorrection(currentUser, req, activity);

              return (
                <div key={req.id} className="p-4 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-6">
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-900">{req.parentName}</span>
                      <span aria-hidden="true">·</span>
                      <span>Student: <strong className="text-slate-800">{req.studentName}</strong></span>
                      <span aria-hidden="true">·</span>
                      <span>Submitted {new Date(req.submittedAt).toLocaleDateString()}</span>
                      {activity && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-600">Recorded by: <strong>{activity.recordedByTeacher}</strong></span>
                        </>
                      )}
                    </div>

                    <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                      Regarding Activity: "{req.activityTitle}"
                    </h3>

                    <div className="p-3 bg-amber-50/60 rounded-lg border border-amber-200 text-xs text-amber-900 leading-relaxed">
                      <span className="font-semibold block mb-0.5">Parent Explanation:</span>
                      "{req.reason}"
                    </div>
                  </div>

                  <div className="shrink-0 pt-1 md:pt-0">
                    {canResolve ? (
                      <button
                        onClick={() => {
                          setSelectedCorrection(req);
                          setDecision('resolved');
                          setPointsDelta(5);
                          setResolutionNote('Attendance register verified with class teacher.');
                        }}
                        className="inline-flex items-center justify-center w-full sm:w-auto px-5 min-h-[44px] text-xs font-bold text-white bg-indigo-600 rounded-full hover:bg-indigo-700 transition-colors  text-center"
                      >
                        Review & Resolve Request
                      </button>
                    ) : role === 'teacher' ? (
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 bg-slate-50 px-3 py-2 rounded-lg border border-slate-200">
                        <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span>Awarded by {activity?.recordedByTeacher || 'another staff member'}. (Awarding teacher or Admin review required)</span>
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs text-amber-700 bg-amber-50 px-3 py-1.5 rounded-lg border border-amber-200 font-medium">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Pending Staff Review</span>
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Resolved History */}
      {resolvedList.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-3.5 sm:p-4 border-b border-slate-100 bg-slate-50/50">
            <h2 className="text-xs sm:text-sm font-bold text-slate-900">
              Resolved Inquiries History ({resolvedList.length})
            </h2>
          </div>

          <div className="divide-y divide-slate-100">
            {resolvedList.map((res) => (
              <div key={res.id} className="p-4 sm:p-6 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs text-slate-500">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <span className="font-semibold text-slate-800">{res.parentName}</span>
                    <span aria-hidden="true">·</span>
                    <span>Student: {res.studentName}</span>
                    <span aria-hidden="true">·</span>
                    <span>Resolved {res.resolvedAt ? new Date(res.resolvedAt).toLocaleDateString() : 'Recently'}</span>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 font-semibold px-2 py-0.5 rounded text-xs self-start sm:self-auto ${
                      res.status === 'resolved'
                        ? 'text-emerald-700 bg-emerald-50 border border-emerald-200'
                        : 'text-slate-700 bg-slate-100 border border-slate-200'
                    }`}
                  >
                    {res.status === 'resolved' ? (
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <XCircle className="w-3 h-3 text-slate-500" />
                    )}
                    <span className="capitalize">{res.status}</span>
                  </span>
                </div>

                <div className="text-xs font-semibold text-slate-900">
                  Activity: "{res.activityTitle}"
                </div>

                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1 text-xs">
                  <div className="text-slate-600">
                    <strong className="text-slate-800">Parent Reason:</strong> "{res.reason}"
                  </div>
                  <div className="text-indigo-900 pt-1 border-t border-slate-200">
                    <strong className="text-indigo-950">Staff Resolution ({res.resolvedBy || 'Teacher'}):</strong> {res.resolutionNote}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Review & Resolve Modal (Staff Only) */}
      {selectedCorrection && role !== 'parent' && (
        <FormDialog
          title="Answer this request" subtitle={selectedCorrection.activityTitle} icon={UserCheck} onClose={() => setSelectedCorrection(null)} onSubmit={handleResolveSubmit}
          footer={<><Btn type="button" tone="quiet" onClick={() => setSelectedCorrection(null)}>Cancel</Btn><Btn type="submit">Save answer</Btn></>}
        >
          <div className="form-track rounded-xl p-4 text-xs text-slate-700">
            <div className="text-sm font-bold text-slate-950">{selectedCorrection.parentName}</div>
            <div>About {selectedCorrection.studentName}</div>
            <p className="mt-2 break-words text-sm text-slate-900">“{selectedCorrection.reason}”</p>
          </div>
          <div role="group" aria-label="Your decision" className="grid grid-cols-2 gap-3">
            {([['resolved', 'Approve', 'Change the record', CheckCircle2], ['declined', 'Decline', 'Keep it as it is', XCircle]] as const).map(([id, label, hint, Icon]) => (
              <button key={id} type="button" aria-pressed={decision === id} onClick={() => setDecision(id)} className={`pick rounded-xl p-4 text-left ${decision === id ? 'pick-on' : ''}`}>
                <Icon className={`h-7 w-7 ${id === 'resolved' ? 'text-emerald-700' : 'text-rose-700'}`} aria-hidden="true" />
                <span className="mt-2 block text-sm font-bold text-slate-950">{label}</span><span className="block text-xs text-slate-600">{hint}</span>
              </button>
            ))}
          </div>
          {decision === 'resolved' && <PointsPicker label="Points to add or take away" value={pointsDelta} onChange={setPointsDelta} min={-500} max={500} usual={[-10, -5, 0, 5, 10]} hint="Use minus to take points away. This changes the family’s score." />}
          <Field label="Your explanation" hint="The parent reads this."><textarea rows={3} required value={resolutionNote} onChange={(e) => setResolutionNote(e.target.value)} className={inputCls} /></Field>
        </FormDialog>
      )}
    </div>
  );
};
