import React, { useState } from 'react';
import { api } from '../services/api';
import { sendTokenGeneratedEmail } from '../services/emailService';
import { Patient, Department, PriorityLevel, CampMeta } from '../types/queue';
import { PrintableToken } from './PrintableToken';
import {
  UserPlus,
  Printer,
  AlertCircle,
  Flame,
  Heart,
  Baby,
  ArrowRight,
  Search,
  Ticket
} from 'lucide-react';

interface PatientLandingPortalProps {
  meta?: CampMeta | null;
  onOpenTracker: (tokenNumber: string) => void;
  onPatientRegistered?: (tokenNumber: string) => void;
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

export const PatientLandingPortal: React.FC<PatientLandingPortalProps> = ({
  meta,
  onOpenTracker,
  onPatientRegistered
}) => {
  const [entryMode, setEntryMode] = useState<'register' | 'returning'>('register');

  // New Patient Registration state
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<'M' | 'F' | 'O'>('M');
  const [email, setEmail] = useState('');
  const [department, setDepartment] = useState<Department>('General Medicine');
  const [priority, setPriority] = useState<PriorityLevel>('NORMAL');
  const [chiefComplaint, setChiefComplaint] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [generatedPatient, setGeneratedPatient] = useState<Patient | null>(null);

  // Returning Patient Login state (Email Address or Token Number)
  const [lookupInput, setLookupInput] = useState('');
  const [lookupError, setLookupError] = useState('');
  const [isLookingUp, setIsLookingUp] = useState(false);

  const handleAgeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setAge(val);
    const num = parseInt(val, 10);
    if (!isNaN(num)) {
      if (num >= 65 && priority === 'NORMAL') {
        setPriority('ELDERLY');
      } else if (num < 12 && priority === 'NORMAL') {
        setPriority('PEDIATRIC');
      }
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!name.trim()) {
      setErrorMsg('Please enter the patient full name.');
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Please enter a valid email address for live queue notifications.');
      return;
    }
    const ageNum = parseInt(age, 10);
    if (isNaN(ageNum) || ageNum <= 0 || ageNum > 125) {
      setErrorMsg('Please enter a valid age between 1 and 125.');
      return;
    }

    setIsSubmitting(true);
    try {
      const patient = await api.registerPatient({
        name: name.trim(),
        age: ageNum,
        gender,
        email: cleanEmail,
        department,
        priority,
        chief_complaint: chiefComplaint.trim() || undefined
      });

      setName('');
      setAge('');
      setEmail('');
      setChiefComplaint('');
      setPriority('NORMAL');
      setGeneratedPatient(patient);
      onPatientRegistered?.(patient.token_number);

      // Dispatch automated token confirmation email non-blockingly
      void sendTokenGeneratedEmail(patient);
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not complete registration.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReturningLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError('');
    if (!lookupInput.trim()) {
      setLookupError('Enter your Token Number (e.g. GEN-101) or registered email address.');
      return;
    }

    setIsLookingUp(true);
    try {
      const { patient } = await api.lookupPatient(lookupInput.trim());
      onOpenTracker(patient.token_number);
    } catch (err: any) {
      setLookupError(err.message || 'No matching token found.');
    } finally {
      setIsLookingUp(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      {/* Spacious Patient-First Hero Header */}
      <div className="max-w-3xl mb-10">
        <p className="text-xs font-medium text-slate-500 mb-2">
          {meta?.title || 'Aegis Community Health Camp'} · {meta?.location || 'Sector 4 Field Center & Mobile Unit'}
        </p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950 text-balance leading-tight">
          Patient Check-In & Live Queue Registration
        </h1>
        <p className="text-base text-slate-600 mt-3 leading-relaxed">
          Register below to receive your numbered care token immediately, then track your turn from your phone with instant nurse notifications.
        </p>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Primary Patient Registration / Returning Login Card (8 cols) */}
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs">
          {entryMode === 'register' ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-5 border-b border-slate-100 mb-6">
                <div className="flex items-center gap-2.5">
                  <UserPlus className="w-5 h-5 text-slate-900" />
                  <h2 className="text-lg font-bold text-slate-900">Patient Registration</h2>
                </div>
                <span className="text-xs text-slate-500">Generates instant queue token</span>
              </div>

              {errorMsg && (
                <div className="mb-5 p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2.5 text-xs text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <form onSubmit={handleRegisterSubmit} className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Full Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      placeholder="e.g. Ramesh Patel"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full text-sm bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Email Address <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="patient@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full text-sm bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-hidden"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Age (Years) <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="number"
                      required
                      min="1"
                      max="125"
                      placeholder="Age"
                      value={age}
                      onChange={handleAgeChange}
                      className="w-full text-sm bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-hidden font-mono tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Gender
                    </label>
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value as 'M' | 'F' | 'O')}
                      className="w-full text-sm bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 focus:border-slate-900 focus:outline-hidden"
                    >
                      <option value="M">Male</option>
                      <option value="F">Female</option>
                      <option value="O">Other</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Specialty <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={department}
                      onChange={(e) => setDepartment(e.target.value as Department)}
                      className="w-full text-sm bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 focus:border-slate-900 focus:outline-hidden font-medium"
                    >
                      {DEPARTMENTS.map(dept => (
                        <option key={dept} value={dept}>{dept}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Priority Selector */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-2">
                    Priority Care Need
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <button
                      type="button"
                      onClick={() => setPriority('NORMAL')}
                      className={`px-3 py-2.5 text-xs font-medium rounded-xl border text-center transition-colors cursor-pointer ${
                        priority === 'NORMAL'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Normal
                    </button>

                    <button
                      type="button"
                      onClick={() => setPriority('URGENT')}
                      className={`px-3 py-2.5 text-xs font-semibold rounded-xl border text-center transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                        priority === 'URGENT'
                          ? 'bg-red-600 text-white border-red-600'
                          : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                      }`}
                    >
                      <Flame className="w-3.5 h-3.5" />
                      Urgent
                    </button>

                    <button
                      type="button"
                      onClick={() => setPriority('ELDERLY')}
                      className={`px-3 py-2.5 text-xs font-medium rounded-xl border text-center transition-colors cursor-pointer ${
                        priority === 'ELDERLY'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                      }`}
                    >
                      Elderly (65+)
                    </button>

                    <button
                      type="button"
                      onClick={() => setPriority('PREGNANT')}
                      className={`px-3 py-2.5 text-xs font-medium rounded-xl border text-center transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                        priority === 'PREGNANT'
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                      }`}
                    >
                      <Heart className="w-3 h-3" />
                      Pregnant
                    </button>

                    <button
                      type="button"
                      onClick={() => setPriority('PEDIATRIC')}
                      className={`px-3 py-2.5 text-xs font-medium rounded-xl border text-center transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                        priority === 'PEDIATRIC'
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100'
                      }`}
                    >
                      <Baby className="w-3.5 h-3.5" />
                      Pediatric
                    </button>
                  </div>
                </div>

                {/* Symptoms */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Symptoms / Reason for Visit
                  </label>
                  <textarea
                    rows={2}
                    placeholder="e.g. Fever for 2 days, cough, headache, or routine checkup"
                    value={chiefComplaint}
                    onChange={(e) => setChiefComplaint(e.target.value)}
                    className="w-full text-sm bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-hidden"
                  />
                </div>

                {/* Submit & Returning Patient Toggle */}
                <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => { setEntryMode('returning'); setLookupError(''); }}
                    className="text-xs font-semibold text-slate-700 hover:text-slate-950 underline underline-offset-4 text-left cursor-pointer"
                  >
                    Already have an account / token? Login
                  </button>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-6 py-3 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-xl flex items-center justify-center gap-2 shadow-xs transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>{isSubmitting ? 'Generating Token...' : 'Generate Queue Token'}</span>
                  </button>
                </div>
              </form>
            </>
          ) : (
            /* Returning Patient Login View */
            <div>
              <div className="flex items-center justify-between pb-5 border-b border-slate-100 mb-6">
                <div className="flex items-center gap-2.5">
                  <Ticket className="w-5 h-5 text-slate-900" />
                  <h2 className="text-lg font-bold text-slate-900">Returning Patient Login</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setEntryMode('register')}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline underline-offset-4 cursor-pointer"
                >
                  New patient? Register
                </button>
              </div>

              <p className="text-sm text-slate-600 mb-5">
                Enter your assigned token number or registered email address to open your live queue tracker and enable instant turn notifications.
              </p>

              {lookupError && (
                <div className="mb-4 p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2.5 text-xs text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{lookupError}</span>
                </div>
              )}

              <form onSubmit={handleReturningLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Token Number or Email Address
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      type="text"
                      required
                      autoFocus
                      placeholder="e.g. GEN-101 or patient@example.com"
                      value={lookupInput}
                      onChange={(e) => setLookupInput(e.target.value)}
                      className="w-full text-sm bg-white border border-slate-200 rounded-xl pl-10 pr-4 py-3 text-slate-900 focus:border-slate-900 focus:outline-hidden"
                    />
                  </div>
                </div>

                <div className="pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setEntryMode('register')}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer text-left"
                  >
                    Back to Patient Registration
                  </button>
                  <button
                    type="submit"
                    disabled={isLookingUp}
                    className="px-6 py-3 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-xl flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>{isLookingUp ? 'Locating Token...' : 'View Live Queue Status'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>

        {/* Right Companion Panel: Returning Quick Access & Camp Flow Guide (4 cols) */}
        <div className="lg:col-span-4 space-y-6">
          {/* Quick Returning Patient Access Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              Already have an account / token?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Log in with your email address or token number to see how many patients are ahead of you and receive instant alerts when the nurse or doctor calls your turn.
            </p>
            <button
              type="button"
              onClick={() => {
                setEntryMode('returning');
                setLookupError('');
              }}
              className="w-full px-4 py-2.5 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <span>Login with Email or Token Number</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Care Journey Overview */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900">How Your Camp Visit Works</h3>
            <ol className="space-y-3 text-xs text-slate-600">
              <li className="flex gap-3">
                <span className="font-mono font-bold text-slate-900 tabular-nums">01.</span>
                <span>Register your details and save or print your QR token slip.</span>
              </li>
              <li className="flex gap-3">
                <span className="font-mono font-bold text-slate-900 tabular-nums">02.</span>
                <span>Open your live tracker and tap <strong>Enable Turn Alerts</strong> for instant phone alerts.</span>
              </li>
              <li className="flex gap-3">
                <span className="font-mono font-bold text-slate-900 tabular-nums">03.</span>
                <span>When the nurse approves your turn, your phone chimes and guides you to the doctor room.</span>
              </li>
              <li className="flex gap-3">
                <span className="font-mono font-bold text-slate-900 tabular-nums">04.</span>
                <span>Complete diagnostics or pharmacy pickup if prescribed, then discharge.</span>
              </li>
            </ol>
          </div>
        </div>
      </div>

      {/* Printable Receipt Modal with QR & Live Tracker Shortcut */}
      {generatedPatient && (
        <PrintableToken
          patient={generatedPatient}
          meta={meta}
          autoPrint={false}
          onClose={() => setGeneratedPatient(null)}
        />
      )}
    </div>
  );
};
