import React, { useState, useEffect, useRef } from 'react';
import { Navbar, AppView } from './components/Navbar';
import { PatientLandingPortal } from './components/PatientLandingPortal';
import { PatientTracker } from './components/PatientTracker';
import { AdminDashboard } from './components/AdminDashboard';
import { NurseDashboard } from './components/NurseDashboard';
import { DoctorDashboard } from './components/DoctorDashboard';
import { StaffAuthModal } from './components/StaffAuthModal';
import { LanConnectModal } from './components/LanConnectModal';
import { api } from './services/api';
import { AuthSession, CampMeta, StaffRole, StaffUser } from './types/queue';
import { MailCheck, X } from 'lucide-react';

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('landing');
  const [trackedToken, setTrackedToken] = useState<string>('');
  const [isLanModalOpen, setIsLanModalOpen] = useState(false);
  const [isWsConnected, setIsWsConnected] = useState(false);
  const [meta, setMeta] = useState<CampMeta | null>(null);

  // Strictly in-memory staff session (clears automatically on page refresh)
  const [currentStaff, setCurrentStaff] = useState<StaffUser | null>(null);
  const currentStaffRef = useRef<StaffUser | null>(null);

  // Staff Auth Modal state
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalRole, setAuthModalRole] = useState<StaffRole>('ADMIN');
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');

  // Visual toast banner for staff verification email dispatch
  const [globalNotice, setGlobalNotice] = useState<string>('');

  // Ensure any legacy storage keys are cleared on mount (strict session ephemerality)
  useEffect(() => {
    try {
      localStorage.removeItem('aegis_auth_authenticated');
      sessionStorage.removeItem('aegis_auth_authenticated');
    } catch {}
  }, []);

  const updateStaffSession = (user: StaffUser | null) => {
    setCurrentStaff(user);
    currentStaffRef.current = user;
  };

  const openStaffAuth = (role: StaffRole, mode: 'login' | 'register') => {
    setAuthModalRole(role);
    setAuthModalMode(role === 'ADMIN' ? 'login' : mode);
    setAuthModalOpen(true);
  };

  const handleNavigate = (view: AppView) => {
    const staff = currentStaffRef.current;

    if (view === 'admin') {
      if (!staff || staff.role !== 'ADMIN') {
        openStaffAuth('ADMIN', 'login');
        return;
      }
    } else if (view === 'nurse') {
      if (!staff || staff.role !== 'NURSE') {
        openStaffAuth('NURSE', 'login');
        return;
      }
    } else if (view === 'doctor') {
      if (!staff || staff.role !== 'DOCTOR') {
        openStaffAuth('DOCTOR', 'login');
        return;
      }
    }

    setActiveView(view);
    if (view === 'landing') {
      window.history.replaceState(null, '', '/');
    } else {
      window.location.hash = view;
    }
  };

  const handleOpenTrackerWithToken = (tokenNumber: string) => {
    setTrackedToken(tokenNumber);
    setActiveView('tracker');
    window.location.hash = `tracker?token=${encodeURIComponent(tokenNumber)}`;
  };

  // URL hash & pathname sync
  useEffect(() => {
    const handleUrlRouting = () => {
      let targetView: AppView | null = null;
      let token = '';

      if (typeof window !== 'undefined' && window.location.pathname) {
        const seg = window.location.pathname.replace(/^\/+|\/+$/g, '').split('/')[0];
        if (seg === 'display' || seg === 'register') {
          window.history.replaceState(null, '', '/');
          setActiveView('landing');
          return;
        } else if (seg === 'tracker' || seg === 'admin' || seg === 'nurse' || seg === 'doctor') {
          targetView = seg as AppView;
        } else if (seg === 'analytics') {
          targetView = 'admin';
        } else if (seg === 'station') {
          targetView = 'doctor';
        }
      }

      if (typeof window !== 'undefined' && window.location.search) {
        const sp = new URLSearchParams(window.location.search);
        const searchTok = sp.get('token');
        if (searchTok) {
          token = searchTok;
          targetView = 'tracker';
        }
      }

      if (typeof window !== 'undefined' && window.location.hash) {
        const rawHash = window.location.hash.replace(/^#/, '');
        const [hashRoute, hashQuery] = rawHash.split('?');

        if (hashRoute === 'display' || hashRoute === 'register') {
          window.history.replaceState(null, '', '/');
          setActiveView('landing');
          return;
        } else if (hashRoute === 'tracker') {
          targetView = 'tracker';
        } else if (hashRoute === 'admin' || hashRoute === 'analytics') {
          targetView = 'admin';
        } else if (hashRoute === 'nurse') {
          targetView = 'nurse';
        } else if (hashRoute === 'doctor' || hashRoute === 'station') {
          targetView = 'doctor';
        }

        if (hashQuery) {
          const hp = new URLSearchParams(hashQuery);
          const hashTok = hp.get('token');
          if (hashTok) {
            token = hashTok;
            targetView = 'tracker';
          }
        }
      }

      if (token) setTrackedToken(token);

      if (targetView) {
        const staff = currentStaffRef.current;
        if (targetView === 'admin' && staff?.role !== 'ADMIN') {
          openStaffAuth('ADMIN', 'login');
          setActiveView('landing');
        } else if (targetView === 'nurse' && staff?.role !== 'NURSE') {
          openStaffAuth('NURSE', 'login');
          setActiveView('landing');
        } else if (targetView === 'doctor' && staff?.role !== 'DOCTOR') {
          openStaffAuth('DOCTOR', 'login');
          setActiveView('landing');
        } else {
          setActiveView(targetView);
        }
      }
    };

    handleUrlRouting();
    window.addEventListener('hashchange', handleUrlRouting);
    window.addEventListener('popstate', handleUrlRouting);
    return () => {
      window.removeEventListener('hashchange', handleUrlRouting);
      window.removeEventListener('popstate', handleUrlRouting);
    };
  }, []);

  const handleStaffAuthSuccess = (session: AuthSession) => {
    updateStaffSession(session.user);
    setAuthModalOpen(false);
    const dest = session.user.role.toLowerCase() as AppView;
    setActiveView(dest);
    window.location.hash = dest;
  };

  const handleRegistrationPending = (msg: string) => {
    setGlobalNotice(msg);
  };

  const handleLogout = async () => {
    await api.logoutStaff();
    updateStaffSession(null);
    setActiveView('landing');
    window.history.replaceState(null, '', '/');
  };

  useEffect(() => {
    api.getMeta().then(setMeta).catch(() => {});
    setIsWsConnected(api.getIsWsConnected());

    const unsubscribe = api.subscribe((msg) => {
      setIsWsConnected(api.getIsWsConnected());
      if (msg.type === 'META_UPDATED') {
        api.getMeta().then(setMeta).catch(() => {});
      }
    });

    const interval = setInterval(() => {
      setIsWsConnected(api.getIsWsConnected());
    }, 3000);

    return () => {
      unsubscribe();
      clearInterval(interval);
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      <Navbar
        activeView={activeView}
        onNavigate={handleNavigate}
        onOpenStaffAuth={openStaffAuth}
        onOpenLanModal={() => setIsLanModalOpen(true)}
        isWsConnected={isWsConnected}
        currentStaff={currentStaff}
        onLogout={handleLogout}
      />

      {/* Global Verification Email Dispatch Banner */}
      {globalNotice && (
        <div className="bg-emerald-950 text-emerald-50 border-b border-emerald-800 px-4 sm:px-6 py-2.5">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <MailCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="font-medium">{globalNotice}</span>
            </div>
            <button
              onClick={() => setGlobalNotice('')}
              className="text-emerald-300 hover:text-white p-1 cursor-pointer"
              title="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {activeView === 'landing' && (
          <PatientLandingPortal meta={meta} onOpenTracker={handleOpenTrackerWithToken} />
        )}
        {activeView === 'tracker' && <PatientTracker initialToken={trackedToken} />}
        {activeView === 'admin' && currentStaff?.role === 'ADMIN' && (
          <AdminDashboard currentUser={currentStaff} />
        )}
        {activeView === 'nurse' && currentStaff?.role === 'NURSE' && (
          <NurseDashboard currentUser={currentStaff} />
        )}
        {activeView === 'doctor' && currentStaff?.role === 'DOCTOR' && (
          <DoctorDashboard currentUser={currentStaff} />
        )}
      </main>

      <StaffAuthModal
        isOpen={authModalOpen}
        role={authModalRole}
        initialMode={authModalMode}
        onSuccess={handleStaffAuthSuccess}
        onRegistrationPending={handleRegistrationPending}
        onClose={() => setAuthModalOpen(false)}
      />

      <LanConnectModal
        isOpen={isLanModalOpen}
        onClose={() => setIsLanModalOpen(false)}
      />
    </div>
  );
}
