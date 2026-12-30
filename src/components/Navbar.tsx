import React, { useState, useRef, useEffect } from 'react';
import { isAwarder, isLeader, roleTitle } from '../utils/permissions';
import { useAuth } from '../context/AuthContext';
import { usePulse } from '../context/PulseContext';
import { 
  ShieldCheck, 
  UserCheck, 
  GraduationCap, 
  Sparkles, 
  Bell, 
  PlusCircle, 
  Menu, 
  X, 
  LogOut, 
  User, 
  ChevronDown,
  Layers,
  KeyRound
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
  const navItems = (() => {
    switch (role) {
      case 'student':
        return [
          { id: 'student-portal', label: 'My Dashboard' },
          { id: 'point-records', label: 'My Points / Activity' },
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
          { id: 'admin', label: role === 'executive' ? 'Oversight' : role === 'section_admin' ? 'My Section' : 'Admin' },
          { id: 'parent-portal', label: 'Families' },
          { 
            id: 'communications', 
            label: 'Messages', 
            badge: unreadMessagesCount > 0 ? unreadMessagesCount : undefined 
          },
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
  })();

  const handleNavSelect = (id: string) => {
    setCurrentTab(id);
    setMobileMenuOpen(false);
  };

  const getRoleBadge = (r: string) => {
    switch (r) {
      case 'student':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
            <Sparkles className="w-3 h-3" />
            Student
          </span>
        );
      case 'teacher':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
            <GraduationCap className="w-3 h-3" />
            Teacher
          </span>
        );
      case 'admin':
      case 'section_admin':
      case 'executive':
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-800 bg-slate-100 px-2 py-0.5 rounded border border-slate-300">
            <ShieldCheck className="w-3 h-3" />
            {roleTitle(currentUser)}
          </span>
        );
      case 'parent':
      default:
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
            <UserCheck className="w-3 h-3" />
            Parent
          </span>
        );
    }
  };

  // On a computer the menu is one line; what does not fit goes behind "More"
  const wide = navItems.length > 6 ? 5 : navItems.length;
  const behindMore: { id: string; label: string; badge?: number }[] = navItems.slice(wide);

  return (
    <header className="print:hidden sticky top-0 z-40 bg-white border-b border-slate-200 border-t-4 border-t-[#D02010] shadow-xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-4 sm:gap-8 h-[68px]">
          
          {/* Zone 1: Single text element wordmark */}
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="xl:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <button 
              onClick={() => handleNavSelect(role === 'student' ? 'student-portal' : 'leaderboard')}
              className="flex items-center gap-2.5 text-left text-lg sm:text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity"
            >
              <img src={seasideLogo} alt="The Seaside Schools" className="h-12 w-auto object-contain" />
              <span aria-hidden="true" className="hidden sm:block h-7 w-px bg-slate-300" />
              <span className="flex flex-col leading-none">
                <span className="font-display font-bold text-[#0040A0] tracking-wide text-lg">PULSE</span>
                <span className="hidden sm:block text-[10px] font-medium text-slate-500 mt-0.5">Parents &amp; School Together</span>
                {isLeader(currentUser) && <span className="sm:hidden text-[10px] font-semibold text-slate-600 mt-1 max-w-[68px] whitespace-normal leading-[11px]">{roleTitle(currentUser)}</span>}
              </span>
            </button>
          </div>

          {/* Zone 2: Desktop clean single-line text navigation links */}
          <nav className="hidden xl:flex items-center gap-5 text-sm font-medium text-slate-600">
            {navItems.slice(0, wide).map((item) => {
              const isActive = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setCurrentTab(item.id)}
                  className={`relative py-1 text-xs xl:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'text-[#0040A0] font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span className="ml-1.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono font-semibold bg-rose-100 text-rose-700">
                      {item.badge}
                    </span>
                  )}
                  {isActive && (
                    <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#0040A0] rounded-full" />
                  )}
                </button>
              );
            })}
            {behindMore.length > 0 && (
              <div ref={moreRef} className="relative" onKeyDown={(e) => { if (e.key === 'Escape') setMoreOpen(false); }}>
                <button onClick={() => setMoreOpen(!moreOpen)} aria-expanded={moreOpen} className={`relative inline-flex items-center gap-1 py-1 whitespace-nowrap ${behindMore.some((i) => i.id === currentTab) ? 'text-[#0040A0] font-semibold' : 'hover:text-slate-900'}`}>
                  More
                  {behindMore.some((i) => i.badge !== undefined) && <span className="w-2 h-2 rounded-full bg-rose-600" role="img" aria-label="Something is waiting" />}
                  <ChevronDown className="w-4 h-4" />
                </button>
                {moreOpen && (
                  <div className="absolute right-0 top-full mt-2 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                    {behindMore.map((item) => (
                      <button key={item.id} onClick={() => { setCurrentTab(item.id); setMoreOpen(false); }} aria-current={currentTab === item.id ? 'page' : undefined} className={`w-full flex items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-slate-100 ${currentTab === item.id ? 'text-[#0040A0] font-semibold' : 'text-slate-700'}`}>
                        {item.label}
                        {item.badge !== undefined && <span className="px-1.5 rounded-full text-[10px] font-mono font-semibold bg-rose-100 text-rose-700">{item.badge}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </nav>

          {/* Zone 3: Authenticated User Profile & Primary Action */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Quick Action Button for Teachers / Admins */}
            {isAwarder(currentUser) && (
              <button
                onClick={onOpenRecordModal}
                className="flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0040A0] rounded-lg hover:bg-[#003080] transition-colors shadow-xs whitespace-nowrap shrink-0"
              >
                <PlusCircle className="w-4 h-4" />
                <span className="hidden xs:inline sm:inline">Award Points</span>
                <span className="inline xs:hidden sm:hidden">Award</span>
              </button>
            )}

            {/* Notification Bell */}
            <button
              onClick={() => handleNavSelect('communications')}
              className="relative p-2 text-slate-600 hover:text-slate-900 bg-slate-50 border border-slate-200 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              title="Open Messages"
              aria-label={unreadMessagesCount > 0 ? `Messages: ${unreadMessagesCount} waiting` : 'Messages'}
            >
              <Bell className="w-4 h-4" />
              {unreadMessagesCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 flex items-center justify-center bg-rose-500 text-white rounded-full text-[10px] font-bold font-mono ring-2 ring-white">
                  {unreadMessagesCount}
                </span>
              )}
            </button>

            {/* User Account Menu with role entity badge */}
            <div className="relative" ref={dropdownRef}>
              <button
                onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                className="flex items-center gap-2 p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors text-left"
                aria-expanded={userDropdownOpen}
                aria-label="User account menu"
              >
                <PersonAvatar
                  name={currentUser?.name || 'User'}
                  photoUrl={currentUser?.photoUrl}
                  avatarKey={myPhotoKey}
                  size="xs"
                  role={role === 'teacher' ? 'teacher' : role === 'student' ? 'student' : isLeader(currentUser) ? 'admin' : 'parent'}
                  rounded="xl"
                />
                <div className="hidden sm:block text-xs leading-tight">
                  <div className="font-semibold text-slate-900 truncate max-w-[160px]">
                    {currentUser?.name}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {roleTitle(currentUser)}
                  </div>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {/* User Dropdown Popover */}
              {userDropdownOpen && (
                <div className="absolute right-0 mt-2 w-72 bg-white rounded-xl shadow-xl border border-slate-200 py-2 z-50 text-xs divide-y divide-slate-100">
                  <div className="px-4 py-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 text-sm truncate">
                        {currentUser?.name}
                      </span>
                      {getRoleBadge(role)}
                    </div>
                    <div className="text-slate-500 text-[11px] truncate">
                      {isPlaceholderEmail(currentUser?.email) ? currentUser?.phone : currentUser?.email}
                    </div>
                    {!isLeader(currentUser) && currentUser?.title && <div className="text-indigo-700 font-medium text-[11px] pt-0.5">{currentUser.title}</div>}
                  </div>

                  {/* Linked Entities Info */}
                  <div className="px-4 py-2.5 bg-slate-50/70 space-y-1 text-[11px] text-slate-600">
                    <div className="font-semibold text-slate-700 uppercase tracking-wider text-[10px]">
                      Account Linkage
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
                        Classes: {currentUser?.linkedEntities.assignedClasses?.join(', ')}
                      </div>
                    )}
                    {role === 'admin' && (
                      <div>Authority: School-wide administrative access</div>
                    )}
                    {role === 'section_admin' && <div>Runs: {currentUser?.linkedEntities.section}</div>}
                    {role === 'executive' && <div>Sees every section, sends messages, can reject awards</div>}
                  </div>

                  {/* Admin Demo Switch Persona */}
                  {role === 'admin' && !serverMode && (
                    <div className="px-3 py-2 space-y-1">
                      <div className="text-[10px] uppercase font-bold text-slate-400 px-1">
                        Admin Demo Switch Persona
                      </div>
                      <div className="grid grid-cols-2 gap-1 text-[11px]">
                        {users.map((u) => (
                          <button
                            key={u.id}
                            onClick={() => {
                              void loginAsDemoUser(u.id);
                              setUserDropdownOpen(false);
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
                        setUserDropdownOpen(false);
                        setChangePasswordOpen(true);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-slate-700 hover:bg-slate-50 rounded-lg font-medium transition-colors"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#0040A0]" />
                      <span>Change password</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUserDropdownOpen(false);
                        setChangeUsernameOpen(true);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-slate-700 hover:bg-slate-50 rounded-lg font-medium transition-colors"
                    >
                      <AtSign className="w-3.5 h-3.5 text-[#0040A0]" />
                      <span>Change username</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setUserDropdownOpen(false); setNotificationsOpen(true); }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-slate-700 hover:bg-slate-50 rounded-lg font-medium transition-colors"
                    >
                      <Bell className="w-3.5 h-3.5 text-[#0040A0]" />
                      <span>Notifications</span>
                    </button>
                    {myPhotoKey && (
                      <button
                        type="button"
                        onClick={() => { setUserDropdownOpen(false); setPhotoOpen(true); }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-slate-700 hover:bg-slate-50 rounded-lg font-medium transition-colors"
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
                        setUserDropdownOpen(false);
                        logout();
                      }}
                      className="flex items-center gap-2 w-full px-3 py-2 rounded-lg text-rose-700 hover:bg-rose-50 font-semibold transition-colors text-xs"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

        </div>

      </div>

      {/* Slide-out / Dropdown Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="xl:hidden fixed inset-x-0 top-16 bottom-14 z-50 bg-slate-900/40 backdrop-blur-xs flex flex-col">
          <div className="bg-white border-b border-slate-200 shadow-xl px-4 py-5 max-h-[85vh] overflow-y-auto space-y-4">
            
            {/* User Info inside Drawer */}
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
              <div>
                <div className="font-bold text-slate-900 text-sm">{currentUser?.name}</div>
                <div className="text-xs text-slate-500">{currentUser?.email}</div>
              </div>
              {getRoleBadge(role)}
            </div>

            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 px-2">
              Navigation Menu
            </div>
            <div className="grid grid-cols-1 gap-1">
              {navItems.map((item) => {
                const isActive = currentTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleNavSelect(item.id)}
                    className={`flex items-center justify-between w-full text-left px-3 py-2.5 rounded-lg text-sm transition-colors ${
                      isActive
                        ? 'bg-indigo-50 text-indigo-700 font-semibold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.badge !== undefined && (
                      <span className="px-2 py-0.5 rounded-full text-xs font-mono font-semibold bg-rose-100 text-rose-700">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setNotificationsOpen(true);
                }}
                className="flex items-center justify-center gap-2 w-full py-2.5 px-3 rounded-lg text-[#0040A0] bg-blue-50 hover:bg-blue-100 font-semibold text-xs transition-colors"
              >
                <Bell className="w-4 h-4" />
                <span>Notifications</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setChangePasswordOpen(true);
                }}
                className="flex items-center justify-center gap-2 w-full py-2.5 px-3 rounded-lg text-[#0040A0] bg-blue-50 hover:bg-blue-100 font-semibold text-xs transition-colors"
              >
                <KeyRound className="w-4 h-4" />
                <span>Change password</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setChangeUsernameOpen(true);
                }}
                className="flex items-center justify-center gap-2 w-full py-2.5 px-3 rounded-lg text-[#0040A0] bg-blue-50 hover:bg-blue-100 font-semibold text-xs transition-colors"
              >
                <AtSign className="w-4 h-4" />
                <span>Change username</span>
              </button>
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  logout();
                }}
                className="flex items-center justify-center gap-2 w-full py-2.5 px-3 rounded-lg text-rose-700 bg-rose-50 hover:bg-rose-100 font-semibold text-xs transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out of Account</span>
              </button>
            </div>
          </div>
          <div 
            className="flex-1" 
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true" 
          />
        </div>
      )}

      {/* Thumb-friendly bottom tab bar (phones and small tablets) */}
      <nav
        className="print:hidden xl:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 shadow-[0_-2px_8px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom)]"
        aria-label="Main navigation"
      >
        <ul className="flex items-stretch justify-around">
          {navItems.slice(0, 4).map((item) => {
            const isActive = currentTab === item.id;
            return (
              <li key={item.id} className="flex-1 min-w-0">
                <button
                  onClick={() => handleNavSelect(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative w-full min-h-[56px] px-1 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                    isActive ? 'text-[#0040A0]' : 'text-slate-500'
                  }`}
                >
                  <span className={`h-1 w-6 rounded-full ${isActive ? 'bg-[#0040A0]' : 'bg-transparent'}`} />
                  <span className="truncate max-w-full">{item.label.replace('My ', '').replace('Parent ', '')}</span>
                  {item.badge !== undefined && (
                    <span className="absolute top-1.5 right-[22%] min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                      {item.badge}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
          <li className="flex-1 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-expanded={mobileMenuOpen}
              className={`w-full min-h-[56px] px-1 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                mobileMenuOpen || navItems.slice(4).some((i) => i.id === currentTab) ? 'text-[#0040A0]' : 'text-slate-500'
              }`}
            >
              <span className="h-1 w-6 rounded-full bg-transparent" />
              <span>More</span>
            </button>
          </li>
        </ul>
      </nav>

      {notificationsOpen && <NotificationSettings onClose={() => setNotificationsOpen(false)} />}
      {photoOpen && myPhotoKey && (
        <PhotoDialog avatarKey={myPhotoKey} name={currentUser?.name || 'You'} role={role === 'teacher' ? 'teacher' : role === 'student' ? 'student' : isLeader(currentUser) ? 'admin' : 'parent'} onClose={() => setPhotoOpen(false)} />
      )}
      <ChangePasswordModal
        open={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
      />
      <ChangeUsernameModal open={changeUsernameOpen} onClose={() => setChangeUsernameOpen(false)} />
    </header>
  );
};
