import { can, type Feature } from '../../shared/access';
import { AccessTab } from './admin/AccessTab';
import React, { useState } from 'react';
import { Curves, PulseLine } from './ui/Kit';
import { Award, BarChart3, CalendarDays, FileUp, ListChecks, MessageCircle, MessageSquareHeart, Scale, Settings, ShieldAlert, Users, History, SlidersHorizontal } from 'lucide-react';
import { usePulse, type RunResult } from '../context/PulseContext';
import type { TempCredential } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { OverviewTab } from './admin/OverviewTab';
import { ReviewTab } from './admin/ReviewTab';
import { PeopleTab } from './admin/PeopleTab';
import { ClassesTermsTab } from './admin/ClassesTermsTab';
import { CertificatesTab } from './admin/CertificatesTab';
import { VoiceTab } from './admin/VoiceTab';
import { PointsTab } from './admin/PointsTab';
import { SettingsTab } from './admin/SettingsTab';
import { SetupTab } from './admin/SetupTab';
import { NotificationsTab } from './admin/NotificationsTab';
import { useMessagingAvailable } from '../lib/capabilities';
import { CredentialsDialog } from './admin/ui';
import { RulesAndWeightsModal } from './RulesAndWeightsModal';
import { RecordTab } from './admin/RecordTab';

type Section = 'overview' | 'review' | 'people' | 'classes' | 'points' | 'voice' | 'certificates' | 'rules' | 'settings' | 'import' | 'whatsapp' | 'access' | 'audit';

/** Which tools each kind of administrator gets. The server enforces the same rules. */
const TOOLS: Record<string, Section[]> = {
  section_admin: ['overview', 'review', 'people', 'points', 'voice', 'certificates'],
  executive: ['overview', 'points', 'voice', 'certificates']
};

/** The switch behind each of the leaders' tools */
const SWITCH: Partial<Record<Section, Feature>> = { overview: 'points', review: 'points', points: 'points', people: 'people', voice: 'voice', certificates: 'certificates' };

const SECTIONS: { id: Section; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Sections at a glance', icon: <BarChart3 className="w-4 h-4" /> },
  { id: 'review', label: 'Needs attention', icon: <ShieldAlert className="w-4 h-4" /> },
  { id: 'people', label: 'People', icon: <Users className="w-4 h-4" /> },
  { id: 'classes', label: 'Classes and terms', icon: <CalendarDays className="w-4 h-4" /> },
  { id: 'points', label: 'Points oversight', icon: <ListChecks className="w-4 h-4" /> },
  { id: 'voice', label: 'Parents’ voice', icon: <MessageSquareHeart className="w-4 h-4" /> },
  { id: 'certificates', label: 'Certificates', icon: <Award className="w-4 h-4" /> },
  { id: 'rules', label: 'Rules and weights', icon: <Scale className="w-4 h-4" /> },
  { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  { id: 'import', label: 'Set up from files', icon: <FileUp className="w-4 h-4" /> },
  { id: 'whatsapp', label: 'WhatsApp alerts', icon: <MessageCircle className="w-4 h-4" /> },
  { id: 'access', label: 'Who can see and do what', icon: <SlidersHorizontal className="w-4 h-4" /> },
  { id: 'audit', label: 'Everything in PULSE', icon: <History className="w-4 h-4" /> }
];

export const AdminHub: React.FC<{ initial?: Section; extras?: React.ReactNode }> = ({ initial, extras }) => {
  const { currentUser } = useAuth();
  const role = currentUser?.role || 'admin';
  const mySection = role === 'section_admin' ? currentUser?.linkedEntities.section : undefined;
  const { activities, activeTerm, voices } = usePulse();
  const messagingOn = useMessagingAvailable();
  const tools = SECTIONS.filter((s) => (!TOOLS[role] || TOOLS[role].includes(s.id)) && (!SWITCH[s.id] || can(currentUser, SWITCH[s.id]!)) && (s.id !== 'whatsapp' || messagingOn));
  const [chosen, setSection] = useState<Section>(initial || (role === 'admin' ? 'review' : 'overview'));
  const section = tools.some((s) => s.id === chosen) ? chosen : tools[0]?.id;
  const [focusId, setFocusId] = useState<string | null>(null);
  const [creds, setCreds] = useState<TempCredential[] | null>(null);

  const flagged = activities.filter((a) => a.flagged && !a.flagReviewedAt && a.status !== 'voided').length;

  const newVoices = voices.filter((v) => v.status === 'new').length;

  return (
    <div className="space-y-5">
      <header className="tone-ink relative overflow-hidden rounded-2xl p-5 sm:p-7 text-white shadow-md">
        <Curves />
        <PulseLine className="bottom-0 h-24 opacity-15" />
        <h1 className="relative text-3xl sm:text-4xl font-extrabold">{mySection || (role === 'executive' ? 'The whole school' : 'School administration')}</h1>
        <p className="relative mt-1.5 text-sm font-medium text-blue-50">{activeTerm ? `Active term: ${activeTerm.name}` : role === 'admin' ? 'No active term. Start one under Classes and terms.' : 'No active term.'}</p>
      </header>

      <div className="grid lg:grid-cols-[220px_1fr] gap-5 items-start">
        <nav aria-label="Administration sections" className="no-scrollbar flex lg:flex-col gap-2 lg:gap-1 overflow-x-auto lg:overflow-visible -mx-4 px-4 lg:mx-0 lg:p-2 lg:rounded-2xl lg:border lg:border-slate-200 lg:bg-white lg:sticky lg:top-24 min-w-0">
          {tools.map((s) => (
            <button
              key={s.id}
              onClick={() => setSection(s.id)}
              aria-current={section === s.id ? 'page' : undefined}
              className={`shrink-0 flex items-center gap-2 px-4 min-h-[46px] rounded-full text-xs font-semibold whitespace-nowrap text-left ${section === s.id ? 'bg-slate-950 text-white' : 'bg-white lg:bg-transparent border lg:border-transparent border-slate-200 text-slate-700 hover:bg-slate-100'}`}
            >
              {s.icon}
              <span>{s.id === 'overview' && mySection ? 'At a glance' : s.label}</span>
              {s.id === 'review' && flagged > 0 && <span className="ml-auto px-1.5 rounded-full bg-amber-400 text-slate-900 text-[11px] font-mono">{flagged}</span>}
              {s.id === 'voice' && newVoices > 0 && <span className="ml-auto px-1.5 rounded-full bg-amber-400 text-slate-900 text-[11px] font-mono" aria-label={`${newVoices} new`}>{newVoices}</span>}
            </button>
          ))}
        </nav>

        <div className="min-w-0">
          {!section && <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-700">The school has switched these pages off for your account.</p>}
          {section === 'access' && <AccessTab />}
          {section === 'overview' && <OverviewTab section={mySection} />}
          {section === 'review' && <ReviewTab onOpenPoints={(id) => { setFocusId(id); setSection('points'); }} />}
          {section === 'people' && <PeopleTab onCredentials={(r: RunResult) => r.credentials && setCreds(r.credentials)} />}
          {section === 'classes' && <ClassesTermsTab />}
          {section === 'points' && <PointsTab focusId={focusId} />}
          {section === 'voice' && <VoiceTab />}
          {section === 'certificates' && <CertificatesTab />}
          {section === 'rules' && <RulesAndWeightsModal />}
          {section === 'settings' && <SettingsTab />}
          {section === 'import' && <SetupTab onCredentials={(r: RunResult) => r.credentials && setCreds(r.credentials)} />}
          {section === 'whatsapp' && <NotificationsTab />}
          {section === 'audit' && <RecordTab />}
        </div>
      </div>

      {extras}

      {creds && <CredentialsDialog credentials={creds} onClose={() => setCreds(null)} />}
    </div>
  );
};
