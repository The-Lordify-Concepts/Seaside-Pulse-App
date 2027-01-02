import React, { useState, useRef, useEffect } from 'react';
import { can } from '../../shared/access';
import { canOpen, alsoTeaches, isClassTeacher, isAwarder, isLeader, roleTitle } from '../utils/permissions';
import { jobLines, jobsOf } from '../../shared/teaching';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import { 
  ShieldCheck, 
  UserCheck, 
  GraduationCap, 
  Sparkles, 
  Bell, 
  Plus, 
  X, 
  LogOut, 
  ChevronDown,
  KeyRound,
  Home,
  Users,
  CalendarDays,
  MessageCircle,
  ListChecks,
  Trophy,
  Award,
  Scale,
  BarChart3,
  LayoutGrid,
  PencilLine,
  MessageSquareHeart,
  UserRound,
  NotebookPen
} from 'lucide-react';
import seasideLogo from '../assets/brand/seaside-logo-full.png';
import { ChangePasswordModal } from './ChangePasswordModal';
import { ChangeUsernameModal } from './ChangeUsernameModal';
import { PersonAvatar } from './ui/Visuals';
import { PhotoDialog } from './PhotoDialog';
import { avatarKeyForUser } from '../../shared/avatars';
import { isPlaceholderEmail } from '../../shared/engine';
import { NotificationSettings } from './NotificationSettings';
import { AtSign, Camera } from 'lucide-react';

const NAV_ICON: Record<string, React.ElementType> = {
  'student-portal': Home,
  'parent-portal': Home,
  'my-classes': Home,
  'class-record': NotebookPen,
  leaderboard: Trophy,
  admin: ShieldCheck,
  calendar: CalendarDays,
  communications: MessageCircle,
  'point-records': ListChecks,
  corrections: PencilLine,
  reports: BarChart3,
  'fair-formula': Scale,
  certificates: Award,
  voice: MessageSquareHeart,
  'student-profile': UserRound
};

/** Short names for the bottom menu, where space is small */
const SHORT: Record<string, string> = { 'student-portal': 'Home', 'parent-portal': 'Home', 'my-classes': 'Classes', 'point-records': 'Activity', leaderboard: 'Board' };

const Count: React.FC<{ n?: number; className?: string }> = ({ n, className = '' }) =>
  n === undefined ? null : <span className={`flex h-5 min-w-5 items-center justify-center rounded-full bg-[#D02010] px-1 text-[11px] font-bold text-white ${className}`}>{n}</span>;

interface NavItem { id: string; label: string; badge?: number }

interface NavbarProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  onOpenRecordModal: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ currentTab, setCurrentTab, onOpenRecordModal }) => {
  const { currentUser, logout, loginAsDemoUser, users, serverMode } = useAuth();
  const { corrections, notifications, polls, settings } = usePulse();
  const waitingPolls = polls.filter((p) => !p.answered).length;
  
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [changeUsernameOpen, setChangeUsernameOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const myPhotoKey = avatarKeyForUser(currentUser as never);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  // Escape closes the menu; the page behind it stays still
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileMenuOpen(false); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [mobileMenuOpen]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setUserDropdownOpen(false);
      }
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // One number for the bell and the Messages tab: unread messages plus anything waiting for confirmation
  const unreadMessagesCount = notifications.total;

  const role = currentUser?.role || 'parent';
  const assignedClasses = currentUser?.linkedEntities.assignedClasses || [];

  // Filter corrections count based on role
  const relevantCorrectionsCount = corrections.filter((c) => {
    if (c.status !== 'pending') return false;
    if (role === 'parent') return c.familyId === currentUser?.linkedEntities.familyId;
    if (role === 'teacher') return true; // Teacher sees class corrections
    return isLeader(currentUser);
  }).length;

  // Role-specific navigation items
  const navItems: NavItem[] = ((): NavItem[] => {
    switch (role) {
      case 'student':
        return [
          { id: 'student-portal', label: 'My Dashboard' },
          { id: 'point-records', label: 'My Points' },
          { id: 'calendar', label: 'Calendar' },
          { 
            id: 'communications', 
            label: 'Messages', 
            badge: unreadMessagesCount > 0 ? unreadMessagesCount : undefined 
          },
          { id: 'certificates', label: 'Certificates' },
          { id: 'fair-formula', label: 'How Points Work' },
          { id: 'student-profile', label: 'Profile' }
        ];
      case 'teacher':
        return [
          { id: 'my-classes', label: 'My Classes' },
          { id: 'calendar', label: 'Calendar' },
          { 
            id: 'communications', 
            label: 'Messages', 
            badge: unreadMessagesCount > 0 ? unreadMessagesCount : undefined 
          },
          ...(isClassTeacher(currentUser) ? [{ id: 'class-record', label: 'Class Record' }] : []),
          { 
            id: 'corrections', 
            label: 'Corrections', 
            badge: relevantCorrectionsCount > 0 ? relevantCorrectionsCount : undefined 
          },
          { id: 'point-records', label: 'Activity' },
          { id: 'leaderboard', label: 'Leaderboard' },
          { id: 'reports', label: 'Reports' },
          { id: 'fair-formula', label: 'How Points Work' }
        ];
      case 'admin':
      case 'section_admin':
      case 'executive':
        return [
          { id: 'leaderboard', label: 'Leaderboard' },
          ...(alsoTeaches(currentUser) ? [{ id: 'my-classes', label: 'My Classes' }] : []),
          { id: 'admin', label: role === 'executive' ? 'Oversight' : role === 'section_admin' ? 'My Section' : 'Admin' },
          { id: 'parent-portal', label: 'Families' },
          { 
            id: 'communications', 
            label: 'Messages', 
            badge: unreadMessagesCount > 0 ? unreadMessagesCount : undefined 
          },
          ...(isClassTeacher(currentUser) ? [{ id: 'class-record', label: 'Class Record' }] : []),
          { id: 'point-records', label: 'Activity' },
          { 
            id: 'corrections', 
            label: 'Corrections', 
            badge: relevantCorrectionsCount > 0 ? relevantCorrectionsCount : undefined 
          },
          { id: 'reports', label: 'Reports' },
          { id: 'calendar', label: 'Calendar' }
        ];
      case 'parent':
      default:
        return [
          { id: 'parent-portal', label: 'Parent Portal' },
          { id: 'calendar', label: 'Calendar' },
          { id: 'point-records', label: 'Activity' },
          { 
            id: 'communications', 
            label: 'Messages', 
            badge: unreadMessagesCount > 0 ? unreadMessagesCount : undefined 
          },
          ...(settings.pollsOpen ? [{ id: 'voice', label: 'Have Your Say', badge: waitingPolls || undefined }] : []),
          { id: 'certificates', label: 'Certificates' },
          { id: 'leaderboard', label: 'Leaderboard' },
          { 
            id: 'corrections', 
            label: 'Corrections', 
            badge: relevantCorrectionsCount > 0 ? relevantCorrectionsCount : undefined 
          },
          { id: 'fair-formula', label: 'How Points Work' }
        ];
    }
  })().filter((i) => canOpen(currentUser, i.id));

  const closeMenus = () => {
    setUserDropdownOpen(false);
    setMobileMenuOpen(false);
  };

  const handleNavSelect = (id: string) => {
    setCurrentTab(id);
    closeMenus();
    window.scrollTo({ top: 0 });
  };

  const getRoleBadge = (r: string) => {
    switch (r) {
      case 'student':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
            <Sparkles className="w-3 h-3" />
            Student
          </span>
        );
      case 'teacher':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
            <GraduationCap className="w-3 h-3" />
            Teacher
          </span>
        );
      case 'admin':
      case 'section_admin':
      case 'executive':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-800 bg-slate-100 px-2 py-0.5 rounded border border-slate-300">
            <ShieldCheck className="w-3 h-3" />
            {roleTitle(currentUser)}
          </span>
        );
      case 'parent':
      default:
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
            <UserCheck className="w-3 h-3" />
            Parent
          </span>
        );
    }
  };

  // On a computer the menu is one line; what does not fit goes behind "More"
  const wide = navItems.length > 6 ? 5 : navItems.length;
  const behindMore: NavItem[] = navItems.slice(wide);
  // On a phone: three pages with the award button between them, or four pages
  const awards = isAwarder(currentUser);
  const onBar: NavItem[] = navItems.slice(0, awards ? 3 : 4);
  const inSheet: NavItem[] = navItems.slice(onBar.length);
  const homeTab = role === 'student' ? 'student-portal' : role === 'parent' ? 'parent-portal' : role === 'teacher' ? 'my-classes' : 'leaderboard';
  const firstName = (currentUser?.name || '').replace(/^(Mr|Mrs|Ms|Miss|Dr|Chief|Engr|Pastor|Prof)\.?\s+/i, '').split(' ')[0];
  const avatarRole = role === 'teacher' ? 'teacher' : role === 'student' ? 'student' : isLeader(currentUser) ? 'admin' : 'parent';

  const accountPanel = (
    <>
                  <div className="px-4 py-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 text-sm truncate">
                        {currentUser?.name}
                      </span>
                      {getRoleBadge(role)}
                    </div>
                    <div className="text-slate-500 text-xs truncate">
                      {isPlaceholderEmail(currentUser?.email) ? currentUser?.phone : currentUser?.email}
                    </div>
                    {!isLeader(currentUser) && currentUser?.title && <div className="text-indigo-700 font-medium text-xs pt-0.5">{currentUser.title}</div>}
                  </div>

                  {/* Linked Entities Info */}
                  <div className="px-4 py-2.5 bg-slate-50/70 space-y-1 text-xs text-slate-600">
                    <div className="font-semibold text-slate-700 uppercase tracking-wider text-[11px]">
                      Linked to this account
                    </div>
                    {role === 'parent' && currentUser?.linkedEntities.children && (
                      <div>
                        Linked Students: {currentUser.linkedEntities.children.map((c) => c.name).join(', ')}
                      </div>
                    )}
                    {role === 'student' && (
                      <div>
                        Enrolled: {currentUser?.linkedEntities.yearGroup} · {currentUser?.linkedEntities.className}
                      </div>
                    )}
                    {role === 'teacher' && (
                      <div>
                        {jobLines(jobsOf(currentUser)).map((l) => <div key={l}>{l}</div>)}
                      </div>
                    )}
                    {alsoTeaches(currentUser) && <div>{jobLines(jobsOf(currentUser)).map((l) => <div key={l}>{l}</div>)}</div>}
                    {role === 'admin' && (
                      <div>Authority: School-wide administrative access</div>
                    )}
                    {role === 'section_admin' && <div>Runs: {currentUser?.linkedEntities.section}</div>}
                    {role === 'executive' && <div>Sees every section, sends messages, can reject awards</div>}
                  </div>

                  {/* Switch demo person */}
                  {role === 'admin' && !serverMode && (
                    <div className="px-3 py-2 space-y-1">
                      <div className="text-[11px] uppercase font-bold text-slate-500 px-1">
                        Switch demo person
                      </div>
                      <div className="grid grid-cols-2 gap-1 text-xs">
                        {users.map((u) => (
                          <button
                            key={u.id}
                            onClick={() => {
                              void loginAsDemoUser(u.id);
                              closeMenus();
                            }}
                            className={`p-1.5 rounded-md text-left truncate transition-colors ${
                              u.id === currentUser?.id
                                ? 'bg-indigo-50 text-indigo-700 font-semibold'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            <span>{roleTitle(u)}</span>: {u.name.split(' ')[0]}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Account security */}
                  <div className="p-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        closeMenus();
                        setChangePasswordOpen(true);
                      }}
                      className="w-full flex items-center gap-3 px-3 min-h-[44px] text-slate-800 hover:bg-slate-50 rounded-lg font-medium transition-colors"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#0040A0]" />
                      <span>Change password</span>
                    </button>
                    {can(currentUser, 'changeUsername') && <button
                      type="button"
                      onClick={() => {
                        closeMenus();
                        setChangeUsernameOpen(true);
                      }}
                      className="w-full flex items-center gap-3 px-3 min-h-[44px] text-slate-800 hover:bg-slate-50 rounded-lg font-medium transition-colors"
                    >
                      <AtSign className="w-3.5 h-3.5 text-[#0040A0]" />
                      <span>Change username</span>
                    </button>}
                    <button
                      type="button"
                      onClick={() => { closeMenus(); setNotificationsOpen(true); }}
                      className="w-full flex items-center gap-3 px-3 min-h-[44px] text-slate-800 hover:bg-slate-50 rounded-lg font-medium transition-colors"
                    >
                      <Bell className="w-3.5 h-3.5 text-[#0040A0]" />
                      <span>Notifications</span>
                    </button>
                    {myPhotoKey && can(currentUser, 'changePhotos') && (
                      <button
                        type="button"
                        onClick={() => { closeMenus(); setPhotoOpen(true); }}
                        className="w-full flex items-center gap-3 px-3 min-h-[44px] text-slate-800 hover:bg-slate-50 rounded-lg font-medium transition-colors"
                      >
                        <Camera className="w-3.5 h-3.5 text-[#0040A0]" />
                        <span>My photo</span>
                      </button>
                    )}
                  </div>

                  {/* Sign Out Action */}
                  <div className="p-1.5">
                    <button
                      onClick={() => {
                        closeMenus();
                        logout();
                      }}
                      className="flex items-center gap-3 w-full px-3 min-h-[44px] rounded-lg text-rose-700 hover:bg-rose-50 font-semibold transition-colors text-xs"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Sign Out</span>
                    </button>
                  </div>
    </>
  );

  const barButton = (item: NavItem) => {
    const Icon = item.label === 'Families' ? Users : NAV_ICON[item.id] || LayoutGrid;
    const isActive = currentTab === item.id;
    return (
      <li key={item.id} className="flex-1 min-w-0">
        <button onClick={() => handleNavSelect(item.id)} aria-current={isActive ? 'page' : undefined} className={`w-full min-h-[64px] px-0.5 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${isActive ? 'text-slate-950' : 'text-slate-600'}`}>
          <span className={`relative flex h-8 w-14 items-center justify-center rounded-full transition-colors ${isActive ? 'tone-ink raised text-white' : ''}`}>
            <Icon className="w-5 h-5" aria-hidden="true" />
            <Count n={item.badge} className="absolute -top-1.5 right-1 ring-2 ring-white" />
          </span>
          <span className="truncate max-w-full">{item.label === 'Families' ? item.label : SHORT[item.id] || item.label}</span>
        </button>
      </li>
    );
  };

  return (
    <>
      <header className="print:hidden sticky top-0 z-40 rounded-b-2xl bg-white shadow-[0_14px_30px_-18px_rgb(20_40_90/0.45)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 h-[72px]">
          {/* Phones: who you are. Tap for your account. */}
          <button onClick={() => setMobileMenuOpen(true)} aria-label="Open your account and the full menu" className="xl:hidden flex items-center gap-3 min-w-0 text-left">
            <PersonAvatar name={currentUser?.name || 'User'} photoUrl={currentUser?.photoUrl} avatarKey={myPhotoKey} size="md" role={avatarRole} />
            <span className="min-w-0">
              <span className="block truncate text-base font-bold tracking-tight text-slate-950">Hi, {firstName}</span>
              <span className="block truncate text-xs text-slate-600">{roleTitle(currentUser)}</span>
            </span>
          </button>

          {/* Computers: the school's logo and the menu */}
          <button onClick={() => handleNavSelect(homeTab)} className="hidden xl:flex items-center gap-3 shrink-0">
            <img src={seasideLogo} alt="The Seaside Schools" className="h-12 w-auto object-contain" />
            <span className="text-left leading-none">
              <span className="block font-extrabold text-xl tracking-tight text-[#0040A0]">PULSE</span>
              <span className="hidden 2xl:block text-xs text-slate-600 mt-1">Parents &amp; School Together</span>
            </span>
          </button>

          <nav aria-label="Pages" className="hidden xl:flex items-center gap-1 rounded-full bg-slate-100 p-1.5 text-sm font-semibold">
            {navItems.slice(0, wide).map((item) => (
              <button key={item.id} onClick={() => handleNavSelect(item.id)} aria-current={currentTab === item.id ? 'page' : undefined} className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 2xl:px-4 py-2 transition-colors ${currentTab === item.id ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-white'}`}>
                {item.label}
                <Count n={item.badge} />
              </button>
            ))}
            {behindMore.length > 0 && (
              <div ref={moreRef} className="relative" onKeyDown={(e) => { if (e.key === 'Escape') setMoreOpen(false); }}>
                <button onClick={() => setMoreOpen(!moreOpen)} aria-expanded={moreOpen} className={`flex items-center gap-1 whitespace-nowrap rounded-full px-3 2xl:px-4 py-2 ${behindMore.some((i) => i.id === currentTab) ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-white'}`}>
                  More
                  {behindMore.some((i) => i.badge !== undefined) && <span className="w-2 h-2 rounded-full bg-[#D02010]" role="img" aria-label="Something is waiting" />}
                  <ChevronDown className="w-4 h-4" />
                </button>
                {moreOpen && (
                  <div className="absolute right-0 top-full mt-3 w-60 rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                    {behindMore.map((item) => {
                      const Icon = NAV_ICON[item.id] || LayoutGrid;
                      return (
                        <button key={item.id} onClick={() => { handleNavSelect(item.id); setMoreOpen(false); }} aria-current={currentTab === item.id ? 'page' : undefined} className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-slate-100 ${currentTab === item.id ? 'text-[#0040A0]' : 'text-slate-800'}`}>
                          <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span className="flex-1">{item.label}</span>
                          <Count n={item.badge} />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            {awards && (
              <button onClick={onOpenRecordModal} className="hidden xl:flex items-center gap-2 h-11 px-5 text-sm font-bold text-white bg-[#0040A0] rounded-full hover:bg-[#003080] transition-colors whitespace-nowrap">
                <Plus className="w-4 h-4" /> Award points
              </button>
            )}
            <img src={seasideLogo} alt="The Seaside Schools" className="xl:hidden h-11 w-auto object-contain" />
            {canOpen(currentUser, 'communications') && <button onClick={() => handleNavSelect('communications')} title="Open Messages" aria-label={unreadMessagesCount > 0 ? `Messages: ${unreadMessagesCount} waiting` : 'Messages'} className="relative flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-900 hover:bg-slate-100">
              <Bell className="w-5 h-5" />
              <Count n={unreadMessagesCount || undefined} className="absolute -top-1 -right-1 ring-2 ring-white" />
            </button>}
            <div className="relative hidden xl:block" ref={dropdownRef}>
              <button onClick={() => setUserDropdownOpen(!userDropdownOpen)} aria-expanded={userDropdownOpen} aria-label="User account menu" className="flex items-center gap-2.5 rounded-full border border-slate-200 p-1 pr-3 hover:bg-slate-50 text-left">
                <PersonAvatar name={currentUser?.name || 'User'} photoUrl={currentUser?.photoUrl} avatarKey={myPhotoKey} size="sm" role={avatarRole} />
                <span className="text-xs leading-tight">
                  <span className="block font-bold text-slate-950 truncate max-w-[150px]">{currentUser?.name}</span>
                  <span className="block truncate max-w-[150px] text-slate-600">{roleTitle(currentUser)}</span>
                </span>
                <ChevronDown className="w-4 h-4 text-slate-500" />
              </button>
              {userDropdownOpen && (
                <div className="absolute right-0 mt-3 w-80 bg-white rounded-xl shadow-xl border border-slate-200 py-2 z-50 text-xs divide-y divide-slate-100">{accountPanel}</div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Phones: everything else, in a sheet from the bottom */}
      {mobileMenuOpen && (
        <div className="xl:hidden fixed inset-0 z-50 flex items-end bg-slate-950/50" onClick={() => setMobileMenuOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Menu" onClick={(e) => e.stopPropagation()} className="sheet-up w-full sm:max-w-lg sm:mx-auto max-h-[88dvh] overflow-y-auto rounded-t-2xl app-sky shadow-2xl px-4 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xl font-bold text-slate-950">More</h2>
              <button autoFocus onClick={() => setMobileMenuOpen(false)} aria-label="Close menu" className="flex h-11 w-11 items-center justify-center rounded-full bg-white border border-slate-200 text-slate-900"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {inSheet.map((item) => {
                const Icon = NAV_ICON[item.id] || LayoutGrid;
                const isActive = currentTab === item.id;
                return (
                  <button key={item.id} onClick={() => handleNavSelect(item.id)} aria-current={isActive ? 'page' : undefined} className={`flex min-h-[104px] flex-col justify-between rounded-xl border p-3.5 text-left text-sm font-bold ${isActive ? 'border-[#0040A0] bg-blue-50 text-[#0040A0]' : 'border-slate-200 bg-white text-slate-950'}`}>
                    <span className="flex w-full items-start justify-between">
                      <span className="tone-ink flex h-10 w-10 items-center justify-center rounded-lg text-white"><Icon className="w-5 h-5" aria-hidden="true" /></span>
                      <Count n={item.badge} />
                    </span>
                    {item.label}
                  </button>
                );
              })}
            </div>
            <div className="mt-4 rounded-xl border border-slate-200 bg-white py-2 text-xs divide-y divide-slate-100">{accountPanel}</div>
          </div>
        </div>
      )}

      {/* Phones: the floating menu under the thumb */}
      <nav aria-label="Main navigation" className="print:hidden xl:hidden fixed inset-x-0 bottom-0 z-40 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pointer-events-none">
        <ul className="pointer-events-auto mx-auto flex max-w-lg items-center rounded-2xl border border-slate-200 bg-white px-1.5 !shadow-[0_2px_4px_rgb(11_16_32/0.08),0_22px_44px_-10px_rgb(11_16_32/0.5)]">
          {onBar.slice(0, 2).map(barButton)}
          {awards && (
            <li className="shrink-0 px-1">
              <button onClick={onOpenRecordModal} aria-label="Award points" className="-mt-7 flex h-16 w-16 items-center justify-center rounded-full border-4 border-white tone-blue text-white">
                <Plus className="w-7 h-7" />
              </button>
            </li>
          )}
          {onBar.slice(2).map(barButton)}
          <li className="flex-1 min-w-0">
            <button onClick={() => setMobileMenuOpen(true)} aria-haspopup="dialog" aria-expanded={mobileMenuOpen} className={`w-full min-h-[64px] flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${inSheet.some((i) => i.id === currentTab) ? 'text-slate-950' : 'text-slate-600'}`}>
              <span className={`relative flex h-8 w-14 items-center justify-center rounded-full ${inSheet.some((i) => i.id === currentTab) ? 'bg-slate-950 text-white' : ''}`}>
                <LayoutGrid className="w-5 h-5" aria-hidden="true" />
                {inSheet.some((i) => i.badge !== undefined) && <span className="absolute top-0 right-3 h-2.5 w-2.5 rounded-full bg-[#D02010] ring-2 ring-white" role="img" aria-label="Something is waiting" />}
              </span>
              More
            </button>
          </li>
        </ul>
      </nav>

      {notificationsOpen && <NotificationSettings onClose={() => setNotificationsOpen(false)} />}
      {photoOpen && myPhotoKey && (
        <PhotoDialog avatarKey={myPhotoKey} name={currentUser?.name || 'You'} role={avatarRole} onClose={() => setPhotoOpen(false)} />
      )}
      <ChangePasswordModal open={changePasswordOpen} onClose={() => setChangePasswordOpen(false)} />
      <ChangeUsernameModal open={changeUsernameOpen} onClose={() => setChangeUsernameOpen(false)} />
    </>
  );
};
