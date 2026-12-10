import React, { useState, useRef, useEffect } from 'react';
import { Wifi, Shield, LogOut, ChevronDown, UserCheck, Stethoscope, HeartPulse } from 'lucide-react';
import { StaffRole, StaffUser } from '../types/queue';

export type AppView = 'landing' | 'tracker' | 'admin' | 'nurse' | 'doctor';

interface NavbarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  onOpenStaffAuth: (role: StaffRole, mode: 'login' | 'register') => void;
  onOpenLanModal: () => void;
  isWsConnected: boolean;
  currentStaff: StaffUser | null;
  onLogout: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeView,
  onNavigate,
  onOpenStaffAuth,
  onOpenLanModal,
  isWsConnected,
  currentStaff,
  onLogout
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const handleMouseEnter = () => {
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
    setMenuOpen(true);
  };

  const handleMouseLeave = () => {
    closeTimeoutRef.current = setTimeout(() => {
      setMenuOpen(false);
    }, 180);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    };
  }, []);

  const handleSelectOption = (role: StaffRole, mode: 'login' | 'register') => {
    setMenuOpen(false);
    // If already signed in as this role, navigate straight to their dashboard
    if (currentStaff && currentStaff.role === role) {
      onNavigate(role.toLowerCase() as AppView);
      return;
    }
    onOpenStaffAuth(role, mode);
  };

  const staffDashboardView: AppView | null = currentStaff
    ? (currentStaff.role.toLowerCase() as AppView)
    : null;

  return (
    <header className="sticky top-0 z-40 bg-white border-b border-slate-200">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-6 px-4 sm:px-6 py-3.5">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          onClick={() => onNavigate('landing')}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hover:text-slate-700 transition-colors cursor-pointer text-left"
        >
          AegisField DQMS
        </button>

        {/* Zone 2: Clean Single-line Navigation */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            onClick={() => onNavigate('landing')}
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 cursor-pointer ${
              activeView === 'landing' ? 'text-slate-950 font-semibold' : ''
            }`}
          >
            Patient Intake
          </button>

          <button
            onClick={() => onNavigate('tracker')}
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 cursor-pointer ${
              activeView === 'tracker' ? 'text-slate-950 font-semibold' : ''
            }`}
          >
            Live Tracker
          </button>

          {currentStaff && staffDashboardView && (
            <button
              onClick={() => onNavigate(staffDashboardView)}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 cursor-pointer ${
                activeView === staffDashboardView ? 'text-slate-950 font-semibold' : ''
              }`}
            >
              {currentStaff.role === 'ADMIN'
                ? 'Admin Dashboard'
                : currentStaff.role === 'NURSE'
                ? 'Nurse Dashboard'
                : 'Doctor Dashboard'}
            </button>
          )}
        </nav>

        {/* Zone 3: LAN Sync + Top-Right Staff Access Hover Menu */}
        <div className="flex items-center gap-2.5 shrink-0">
          {currentStaff && (
            <button
              onClick={onLogout}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-red-700 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer"
              title="Lock session and return to Patient Landing"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Lock ({currentStaff.name.split(' ')[0]})</span>
            </button>
          )}

          <button
            onClick={onOpenLanModal}
            className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer"
            title="Local LAN Connection Info"
          >
            <Wifi className={`w-3.5 h-3.5 ${isWsConnected ? 'text-emerald-600' : 'text-amber-600'}`} />
            <span className="hidden sm:inline">LAN</span>
          </button>

          {/* Subtle Staff / Shield Access Hover Menu */}
          <div
            ref={dropdownRef}
            className="relative"
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
          >
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer"
              title="Staff Access Portal"
            >
              <Shield className="w-3.5 h-3.5 text-emerald-400" />
              <span>Staff</span>
              <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-64 bg-white rounded-xl border border-slate-200 shadow-xl py-2 z-50"
              >
                <div className="px-3.5 py-1.5 border-b border-slate-100">
                  <p className="text-[11px] font-semibold text-slate-400">
                    Clinical & Operations Access
                  </p>
                </div>

                {/* Admin (Login only) */}
                <button
                  role="menuitem"
                  onClick={() => handleSelectOption('ADMIN', 'login')}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <UserCheck className="w-4 h-4 text-slate-700 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-900">Admin (Login)</div>
                      <div className="text-[11px] text-slate-500">Software Officer & Approvals</div>
                    </div>
                  </div>
                </button>

                {/* Doctor (Register / Login) */}
                <div className="px-3.5 py-2.5 hover:bg-slate-50 transition-colors border-t border-slate-100">
                  <div className="flex items-center gap-2.5 mb-1.5">
                    <Stethoscope className="w-4 h-4 text-slate-700 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-900">Doctor (Register / Login)</div>
                      <div className="text-[11px] text-slate-500">Consultation & Disposition</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 pl-6">
                    <button
                      role="menuitem"
                      onClick={() => handleSelectOption('DOCTOR', 'login')}
                      className="text-[11px] font-semibold text-slate-900 hover:underline cursor-pointer"
                    >
                      Login
                    </button>
                    <span className="text-slate-300 text-[11px]">·</span>
                    <button
                      role="menuitem"
                      onClick={() => handleSelectOption('DOCTOR', 'register')}
                      className="text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
                    >
                      Register
                    </button>
                  </div>
                </div>

                {/* Nurse (Register / Login) */}
                <div className="px-3.5 py-2.5 hover:bg-slate-50 transition-colors border-t border-slate-100">
                  <div className="flex items-center gap-2.5 mb-1.5">
                    <HeartPulse className="w-4 h-4 text-slate-700 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-900">Nurse (Register / Login)</div>
                      <div className="text-[11px] text-slate-500">Triage, Occupancy & Alerts</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 pl-6">
                    <button
                      role="menuitem"
                      onClick={() => handleSelectOption('NURSE', 'login')}
                      className="text-[11px] font-semibold text-slate-900 hover:underline cursor-pointer"
                    >
                      Login
                    </button>
                    <span className="text-slate-300 text-[11px]">·</span>
                    <button
                      role="menuitem"
                      onClick={() => handleSelectOption('NURSE', 'register')}
                      className="text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
                    >
                      Register
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
