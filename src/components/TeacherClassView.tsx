import React, { useState } from 'react';
import { PencilLine, Zap } from 'lucide-react';
import { StatTile, ToneCard } from './ui/Kit';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import { 
  GraduationCap, 
  Users, 
  Sparkles, 
  PlusCircle, 
  CheckCircle2, 
  Search, 
  Filter, 
  Clock, 
  BookOpen, 
  Heart, 
  AlertCircle,
  Award,
  ChevronRight,
  TrendingUp
} from 'lucide-react';
import { EmptyStateCard } from './ui/Visuals';
import { EditableAvatar } from './PhotoDialog';
import { CategoryId } from '../types/pulse';
import { awardsInTerm } from '../../shared/badges';

interface TeacherClassViewProps {
  extras?: React.ReactNode;
  onOpenRecordModal: (preselectedStudentId?: string) => void;
  onNavigateToCorrections: () => void;
  onNavigateToMessages: () => void;
}

export const TeacherClassView: React.FC<TeacherClassViewProps> = ({
  extras,
  onOpenRecordModal,
  onNavigateToCorrections,
  onNavigateToMessages
}) => {
  const { currentUser } = useAuth();
  const { families, activities, awardPoints, batchAwardPoints, corrections, logRecordView, terms } = usePulse();
  const activeTerm = terms.find((t) => t.status === 'active');

  const assignedClasses = currentUser?.linkedEntities.assignedClasses || [];
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchCategoryId, setBatchCategoryId] = useState<CategoryId>('attendance_punctuality');
  const [batchTitle, setBatchTitle] = useState('Full Class Morning Punctuality Register');
  const [batchPoints, setBatchPoints] = useState<number>(10);
  const [selectedBatchClass, setSelectedBatchClass] = useState<string>(assignedClasses[0] || '');

  // Collect all students from assigned classes
  const assignedStudents = families.flatMap((fam) =>
    fam.children
      .filter((child) => assignedClasses.includes(child.className))
      .map((child) => {
        const studentActivities = awardsInTerm(activities.filter((a) => a.studentId === child.id && a.status !== 'voided'), activeTerm?.id);
        const totalPoints = studentActivities.reduce((acc, a) => acc + a.rawPoints, 0);
        const weeklyPoints = studentActivities
          .filter((a) => (Date.now() - new Date(a.timestamp).getTime()) < 7 * 86400000)
          .reduce((acc, a) => acc + a.rawPoints, 0);

        return {
          ...child,
          family: fam,
          activities: studentActivities,
          totalPoints,
          weeklyPoints,
          habitCount: studentActivities.length
        };
      })
  );

  // Filter students based on selected tab and search query
  const filteredStudents = assignedStudents.filter((student) => {
    if (selectedClass !== 'all' && student.className !== selectedClass) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = student.name.toLowerCase().includes(q);
      const matchFamily = student.family.displayTitle.toLowerCase().includes(q);
      const matchClass = student.className.toLowerCase().includes(q);
      return matchName || matchFamily || matchClass;
    }
    return true;
  });

  // Pending corrections for teacher's students
  const pendingClassCorrections = corrections.filter(
    (c) => c.status === 'pending' && assignedStudents.some((s) => s.id === c.activityId || s.name === c.studentName)
  );

  const handleQuickAward = (student: typeof assignedStudents[0], categoryId: CategoryId, title: string, points: number) => {
    awardPoints({
      familyId: student.family.id,
      studentId: student.id,
      categoryId,
      title,
      description: `Awarded during daily class register by ${currentUser?.name || 'Class Teacher'}.`,
      points
    });
  };

  const handleExecuteBatchAward = (e: React.FormEvent) => {
    e.preventDefault();
    const targetStudents = assignedStudents.filter((s) => s.className === selectedBatchClass);
    if (targetStudents.length === 0) return;

    batchAwardPoints({
      studentIds: targetStudents.map((s) => s.id),
      categoryId: batchCategoryId,
      title: batchTitle,
      description: `Class-wide award for ${selectedBatchClass} logged by ${currentUser?.name || 'Teacher'}.`,
      points: Number(batchPoints)
    });

    setBatchModalOpen(false);
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      <ToneCard tone="blue" pulse label="My classes" className="p-5 sm:p-7">
        <h1 className="text-3xl sm:text-4xl font-extrabold">My classes</h1>
        <p className="mt-1.5 text-sm font-medium text-blue-50">{assignedClasses.join(', ') || 'No class yet'} · {assignedStudents.length} {assignedStudents.length === 1 ? 'student' : 'students'}{activeTerm ? ` · ${activeTerm.name}` : ''}</p>
        <div className="mt-6 flex flex-wrap gap-2.5">
          <button onClick={() => onOpenRecordModal()} className="inline-flex min-h-[52px] items-center gap-2 rounded-full bg-white px-6 text-sm font-bold text-slate-950 hover:bg-blue-50"><PlusCircle className="w-4 h-4" /> Award a student</button>
          <button onClick={() => setBatchModalOpen(true)} className="inline-flex min-h-[52px] items-center gap-2 rounded-full bg-slate-950 px-6 text-sm font-bold text-white hover:bg-slate-800"><Users className="w-4 h-4" /> Award a whole class</button>
        </div>
      </ToneCard>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatTile label="Points given this term" value={assignedStudents.reduce((acc, s) => acc + s.totalPoints, 0)} icon={<TrendingUp />} />
        <StatTile label="Points given this week" value={assignedStudents.reduce((acc, s) => acc + s.weeklyPoints, 0)} icon={<Zap />} tone="gold" />
        <StatTile label="Good habits recorded" value={assignedStudents.reduce((acc, s) => acc + s.habitCount, 0)} icon={<CheckCircle2 />} tone="ink" />
        <StatTile label="Corrections waiting" value={pendingClassCorrections.length} hint="Tap to open" icon={<PencilLine />} tone="red" onClick={onNavigateToCorrections} />
      </div>

      {extras}

      {/* Class Selector & Roster Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
          {/* Class Filter Tabs */}
          <div className="flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200 overflow-x-auto">
            <button
              onClick={() => setSelectedClass('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                selectedClass === 'all'
                  ? 'bg-white text-slate-900 font-semibold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Assigned Classes ({assignedStudents.length})
            </button>
            {assignedClasses.map((cls) => {
              const count = assignedStudents.filter((s) => s.className === cls).length;
              return (
                <button
                  key={cls}
                  onClick={() => setSelectedClass(cls)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                    selectedClass === cls
                      ? 'bg-white text-slate-900 font-semibold shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cls} ({count})
                </button>
              );
            })}
          </div>

          {/* Student Search */}
          <div className="relative w-full md:max-w-xs">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-500" />
            <input
              type="text"
              placeholder="Search student or family..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* Student Roster Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
          {filteredStudents.length === 0 ? (
            <div className="col-span-full py-6">
              <EmptyStateCard
                variant="generic"
                title="No students in this view"
                description="Try another class tab or clear the search. When students are linked to your classes, they will appear here with photo placeholders."
              />
            </div>
          ) : (
            filteredStudents.map((student) => (
              <div
                key={student.id}
                className="rounded-xl border border-slate-200 bg-slate-50 p-4 hover:border-indigo-300 transition-colors flex flex-col justify-between space-y-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <EditableAvatar name={student.name} avatarKey={`student:${student.id}`} size="md" role="student" rounded="full" editable />
                      <div className="min-w-0">
                      <span className="text-[11px] font-semibold  text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                        {student.className} · {student.yearGroup}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900 mt-1 truncate">
                        {student.name}
                      </h3>
                      <div className="text-xs text-slate-500 truncate">
                        {student.family.displayTitle}
                      </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-base font-bold text-indigo-700 tabular-nums">
                        {student.totalPoints} <span className="text-[11px] font-normal text-slate-500">pts</span>
                      </div>
                      <div className="text-[11px] text-emerald-600 font-semibold font-mono">
                        +{student.weeklyPoints} this week
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                    <span className="flex items-center gap-1 text-slate-500">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                      <span>{student.habitCount} logged habits</span>
                    </span>
                    <button
                      onClick={() => { logRecordView('student', student.id, student.name); onOpenRecordModal(student.id); }}
                      className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                    >
                      Record custom →
                    </button>
                  </div>
                </div>

                {/* Quick Points Award Actions */}
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-[11px] font-semibold text-slate-600 mb-1.5">
                    Quick Award
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-[12px]">
                    <button
                      onClick={() => handleQuickAward(student, 'attendance_punctuality', 'Early Morning Arrival Check-in', 5)}
                      className="min-h-[44px] rounded-full bg-emerald-100 hover:bg-emerald-200 text-emerald-800 font-bold transition-colors text-center"
                      title="Award +5 for Early Arrival"
                    >
                      +5 Arrival
                    </button>
                    <button
                      onClick={() => handleQuickAward(student, 'assignments', 'On-Time Homework Submission', 10)}
                      className="min-h-[44px] rounded-full bg-blue-100 hover:bg-blue-200 text-blue-800 font-bold transition-colors text-center"
                      title="Award +10 for Homework"
                    >
                      +10 Work
                    </button>
                    <button
                      onClick={() => handleQuickAward(student, 'behaviour_character', 'Exemplary Peer Support & Values', 10)}
                      className="min-h-[44px] rounded-full bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold transition-colors text-center"
                      title="Award +10 for Character"
                    >
                      +10 Character
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Batch Award Modal for Class Teachers */}
      {batchModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 ">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-indigo-600" />
                <h3 className="text-base font-bold text-slate-900">
                  Award Entire Class
                </h3>
              </div>
              <button
                onClick={() => setBatchModalOpen(false)}
                className="text-slate-500 hover:text-slate-600 text-lg"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleExecuteBatchAward} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Target Class</label>
                <select
                  value={selectedBatchClass}
                  onChange={(e) => setSelectedBatchClass(e.target.value)}
                  className="w-full p-2 border border-slate-200 rounded-lg bg-white"
                >
                  {assignedClasses.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Category</label>
                <select
                  value={batchCategoryId}
                  onChange={(e) => setBatchCategoryId(e.target.value as CategoryId)}
                  className="w-full p-2 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="attendance_punctuality">Attendance & Punctuality</option>
                  <option value="assignments">Assignments & Homework</option>
                  <option value="projects">Projects & Presentations</option>
                  <option value="behaviour_character">Behaviour & Character</option>
                  <option value="participation">Clubs & Participation</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Activity Title / Commendation</label>
                <input
                  type="text"
                  value={batchTitle}
                  onChange={(e) => setBatchTitle(e.target.value)}
                  className="w-full p-2 border border-slate-200 rounded-lg"
                  required
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Points per Student</label>
                <input
                  type="number"
                  min="1"
                  max="50"
                  value={batchPoints}
                  onChange={(e) => setBatchPoints(Number(e.target.value))}
                  className="w-full p-2 border border-slate-200 rounded-lg"
                  required
                />
              </div>

              <div className="p-3 bg-indigo-50/70 rounded-lg border border-indigo-100 text-slate-600">
                This will record +{batchPoints} points for all {assignedStudents.filter((s) => s.className === selectedBatchClass).length} students in {selectedBatchClass} and notify their parents.
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBatchModalOpen(false)}
                  className="px-3 py-2 text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center px-5 min-h-[44px] bg-indigo-600 text-white font-bold rounded-full hover:bg-indigo-700"
                >
                  Award Points to Class
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
