import React from 'react';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';

/** A calm empty state: one icon, one sentence on what this is, one on what to do. */
export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: { label: string; onClick: () => void };
}> = ({ icon, title, description, action }) => (
  <div className="text-center max-w-sm mx-auto py-6">
    {icon && <div className="w-12 h-12 rounded-full bg-blue-50 text-[#0040A0] flex items-center justify-center mx-auto mb-3">{icon}</div>}
    <h3 className="text-sm font-bold text-slate-900">{title}</h3>
    {description && <p className="mt-1 text-xs text-slate-500 leading-relaxed">{description}</p>}
    {action && (
      <button onClick={action.onClick} className="inline-flex items-center justify-center mt-4 px-5 min-h-[44px] rounded-full bg-[#0040A0] text-white text-xs font-bold hover:bg-[#003080]">
        {action.label}
      </button>
    )}
  </div>
);

export const LoadingScreen: React.FC<{ label?: string }> = ({ label = 'Loading your school dashboard…' }) => (
  <div className="min-h-[50vh] flex flex-col items-center justify-center gap-3 text-slate-500" role="status" aria-live="polite">
    <Loader2 className="w-7 h-7 animate-spin text-[#0040A0]" />
    <p className="text-sm">{label}</p>
  </div>
);

/** Friendly failure screen. Never shows raw error text, status codes or stack traces. */
export const ErrorScreen: React.FC<{ message?: string | null; onRetry?: () => void; onSignOut?: () => void }> = ({ message, onRetry, onSignOut }) => (
  <div className="min-h-[50vh] flex items-center justify-center p-4">
    <div className="bg-white rounded-xl border border-slate-200 p-6 sm:p-8 max-w-md w-full text-center shadow-xs">
      <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-3">
        <AlertCircle className="w-6 h-6" />
      </div>
      <h2 className="text-base font-bold text-slate-900">We could not load your information</h2>
      <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{message || 'Something went wrong on our side. Your data is safe. Please try again.'}</p>
      <div className="mt-5 flex flex-col sm:flex-row gap-2 justify-center">
        {onRetry && (
          <button onClick={onRetry} className="inline-flex items-center justify-center gap-1.5 px-5 min-h-[44px] rounded-full bg-[#0040A0] text-white text-xs font-bold hover:bg-[#003080]">
            <RefreshCw className="w-3.5 h-3.5" /> Try again
          </button>
        )}
        {onSignOut && (
          <button onClick={onSignOut} className="px-4 py-2.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100">
            Sign out
          </button>
        )}
      </div>
    </div>
  </div>
);
