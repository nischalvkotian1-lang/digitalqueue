import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { sendStaffRegistrationEmail } from '../services/emailService';
import { AuthSession, StaffRole, Department } from '../types/queue';
import { Lock, Eye, EyeOff, AlertCircle, ShieldCheck, X, MailCheck, UserPlus } from 'lucide-react';

interface StaffAuthModalProps {
  isOpen: boolean;
  role: StaffRole;
  initialMode: 'login' | 'register';
  onSuccess: (session: AuthSession) => void;
  onRegistrationPending: (bannerMessage: string) => void;
  onClose: () => void;
}

const DEPARTMENTS: Department[] = [
  'General Medicine',
  'Ophthalmology',
  'Pediatrics',
  'Gynecology',
  'Dental',
  'Cardiology',
  'Orthopedics'
];

export const StaffAuthModal: React.FC<StaffAuthModalProps> = ({
  isOpen,
  role,
  initialMode,
  onSuccess,
  onRegistrationPending,
  onClose
}) => {
  // Admin role is strictly Login only; never allow Register mode for Admin
  const [mode, setMode] = useState<'login' | 'register'>(role === 'ADMIN' ? 'login' : initialMode);

  // Login fields
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Register fields (Doctor / Nurse)
  const [name, setName] = useState('');
  const [specialty, setSpecialty] = useState<string>(role === 'DOCTOR' ? 'General Medicine' : 'Triage & Flow Control');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  const [errorMsg, setErrorMsg] = useState('');
  const [successNotice, setSuccessNotice] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setMode(role === 'ADMIN' ? 'login' : initialMode);
      setSpecialty(role === 'DOCTOR' ? 'General Medicine' : 'Triage & Flow Control');
      setErrorMsg('');
      setSuccessNotice('');
      setPassword('');
    }
  }, [isOpen, role, initialMode]);

  if (!isOpen) return null;

  const roleTitle = role === 'ADMIN' ? 'Administrator' : role === 'DOCTOR' ? 'Doctor' : 'Nurse';

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessNotice('');

    if (!identifier.trim() || !password) {
      setErrorMsg('Please enter your email or phone number and password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const session = await api.loginStaff({
        identifier: identifier.trim(),
        password,
        role
      });
      setIdentifier('');
      setPassword('');
      onSuccess(session);
    } catch (err: any) {
      setErrorMsg(err.message || 'Authentication failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessNotice('');

    if (role === 'ADMIN') {
      setErrorMsg('Public registration is disabled for Administrator.');
      return;
    }

    if (!name.trim() || !email.trim() || !phone.trim() || !password) {
      setErrorMsg('All fields are required.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await api.registerStaff({
        name: name.trim(),
        role,
        specialty: specialty.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password
      });
      const msg = result.message || 'Verification email dispatched to Admin (nischalvkotian1@gmail.com)';
      setSuccessNotice(msg);
      onRegistrationPending(msg);

      // Dispatch real email notification to Admin via Google Apps Script webhook
      void sendStaffRegistrationEmail({
        name: result.user.name,
        role: result.user.role,
        specialty: result.user.specialty,
        email: result.user.email
      });

      setName('');
      setEmail('');
      setPhone('');
      setPassword('');
    } catch (err: any) {
      setErrorMsg(err.message || 'Registration failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-slate-800 text-emerald-400">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold tracking-tight">
                {roleTitle} {mode === 'login' ? 'Sign In' : 'Registration'}
              </h3>
              <p className="text-[11px] text-slate-400">
                {role === 'ADMIN'
                  ? 'Authorized Software Officer Access Only'
                  : mode === 'login'
                  ? 'Approved staff members only'
                  : 'Requires Administrator verification before access'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-md transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher (Strictly Doctor & Nurse only; Admin has Login only) */}
        {role !== 'ADMIN' && (
          <div className="px-6 pt-5">
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => { setMode('login'); setErrorMsg(''); setSuccessNotice(''); }}
                className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Staff Login
              </button>
              <button
                type="button"
                onClick={() => { setMode('register'); setErrorMsg(''); setSuccessNotice(''); }}
                className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                New {roleTitle} Sign Up
              </button>
            </div>
          </div>
        )}

        {/* Alerts */}
        <div className="px-6 pt-4 space-y-3">
          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successNotice && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg flex items-start gap-2.5 text-xs text-emerald-900">
              <MailCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">{successNotice}</p>
                <p className="text-emerald-700">
                  Account status is set to <span className="font-mono font-semibold">PENDING_APPROVAL</span>. Once Admin Nischal approves your request, you can sign in immediately.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Form Body */}
        {mode === 'login' ? (
          <form onSubmit={handleLogin} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Email or Phone Number
              </label>
              <input
                type="text"
                autoFocus
                required
                placeholder={
                  role === 'ADMIN'
                    ? 'nischalvkotian1@gmail.com or 9019516060'
                    : role === 'DOCTOR'
                    ? 'doctor@aegis.camp or phone'
                    : 'nurse@aegis.camp or phone'
                }
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full text-sm bg-white border border-slate-200 rounded-lg px-3 py-2.5 text-slate-900 focus:border-slate-900 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="Enter password..."
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full text-sm bg-white border border-slate-200 rounded-lg pl-3 pr-10 py-2.5 text-slate-900 focus:border-slate-900 focus:outline-hidden font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2.5 top-3 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {role !== 'ADMIN' && (
              <p className="text-[11px] text-slate-500">
                Pre-approved demo {roleTitle.toLowerCase()}:{' '}
                <span className="font-mono text-slate-700">
                  {role === 'DOCTOR' ? 'doctor@aegis.camp' : 'nurse@aegis.camp'}
                </span>
              </p>
            )}

            <div className="pt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>{isSubmitting ? 'Signing In...' : `Sign In as ${roleTitle}`}</span>
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="p-6 space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                autoFocus
                placeholder={role === 'DOCTOR' ? 'Dr. Meera Nair' : 'Nurse Kiran Rao'}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full text-sm bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:border-slate-900 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {role === 'DOCTOR' ? 'Medical Specialty' : 'Assigned Department / Station'}
              </label>
              {role === 'DOCTOR' ? (
                <select
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  className="w-full text-sm bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:border-slate-900 focus:outline-hidden"
                >
                  {DEPARTMENTS.map(d => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  required
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  placeholder="Triage & Flow Control"
                  className="w-full text-sm bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:border-slate-900 focus:outline-hidden"
                />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  placeholder="name@clinic.org"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full text-sm bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:border-slate-900 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
                <input
                  type="tel"
                  required
                  placeholder="9876543210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full text-sm bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:border-slate-900 focus:outline-hidden"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Create Password</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={5}
                  placeholder="Minimum 5 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full text-sm bg-white border border-slate-200 rounded-lg pl-3 pr-10 py-2 text-slate-900 focus:border-slate-900 focus:outline-hidden font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5 text-emerald-400" />
                <span>{isSubmitting ? 'Submitting...' : `Submit for Admin Approval`}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
