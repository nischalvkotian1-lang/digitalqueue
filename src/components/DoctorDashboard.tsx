import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { sendDoctorCallEmail } from '../services/emailService';
import { Patient, StaffUser, DoctorAvailability } from '../types/queue';
import {
  Stethoscope,
  Play,
  Pill,
  Microscope,
  CheckCircle2,
  UserX,
  Clock,
  AlertTriangle,
  Trash2,
  RefreshCw,
  Bell
} from 'lucide-react';

interface DoctorDashboardProps {
  currentUser: StaffUser;
}

const LAB_TEST_OPTIONS = [
  'Random Blood Sugar (Glucometer)',
  'Hemoglobin (Hb)',
  'Rapid Malaria Ag (Pf/Pv)',
  'Rapid Dengue NS1/IgM',
  'Urinalysis Dipstick',
  'Electrocardiogram (ECG)'
];

export const DoctorDashboard: React.FC<DoctorDashboardProps> = ({ currentUser }) => {
  const [doctorProfile, setDoctorProfile] = useState<StaffUser>(currentUser);
  const [activePatient, setActivePatient] = useState<Patient | null>(null);
  const [waitingQueue, setWaitingQueue] = useState<Patient[]>([]);
  const [completedToday, setCompletedToday] = useState(0);
  const [specialtyFilter, setSpecialtyFilter] = useState<string>('ALL');

  const [isLoading, setIsLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // Consultation form state
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [prescriptions, setPrescriptions] = useState<string[]>([]);
  const [newRx, setNewRx] = useState('');
  const [selectedLabTests, setSelectedLabTests] = useState<string[]>([]);

  const loadWorkspace = async () => {
    try {
      const data = await api.getDoctorWorkspace(specialtyFilter);
      setDoctorProfile(data.doctor);
      setActivePatient(data.active_patient);
      setWaitingQueue(data.waiting_queue);
      setCompletedToday(data.completed_today);
    } catch (err) {
      console.error('Failed to load doctor workspace', err);
    }
  };

  useEffect(() => {
    loadWorkspace();
    const unsubscribe = api.subscribe((msg) => {
      if (
        msg.type === 'QUEUE_UPDATED' ||
        msg.type === 'PATIENT_CALLED' ||
        msg.type === 'TURN_NOTIFIED' ||
        msg.type === 'DOCTOR_OCCUPANCY_UPDATED' ||
        msg.type === 'INIT'
      ) {
        loadWorkspace();
      }
    });
    return () => unsubscribe();
  }, [specialtyFilter]);

  const flashMsg = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(''), 4000);
  };

  const handleToggleAvailability = async (next: DoctorAvailability) => {
    if (activePatient) {
      flashMsg('Complete or forward your active consultation before switching to On Break.');
      return;
    }
    try {
      await api.setDoctorAvailability(next);
      loadWorkspace();
      flashMsg(`Status updated to ${next === 'AVAILABLE' ? 'Available' : 'On Break'}.`);
    } catch (err: any) {
      flashMsg(err.message || 'Could not update status');
    }
  };

  const handleCallNext = async (specificId?: number) => {
    setIsLoading(true);
    try {
      const patient = await api.doctorCallNext({
        specific_patient_id: specificId,
        specialty: specialtyFilter
      });
      setActivePatient(patient);
      flashMsg(`Pulled ${patient.token_number} (${patient.name}) into consultation.`);
      if (patient.email) {
        void sendDoctorCallEmail(
          patient,
          doctorProfile.name,
          doctorProfile.specialty,
          doctorProfile.room_label
        );
      }
      loadWorkspace();
    } catch (err: any) {
      flashMsg(err.message || 'No waiting patients available');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDisposition = async (action: 'PHARMACY' | 'LAB' | 'DISCHARGED' | 'NO_SHOW') => {
    if (!activePatient) return;
    setIsLoading(true);
    try {
      await api.doctorDisposition({
        patient_id: activePatient.id,
        action,
        clinical_notes: clinicalNotes.trim() || undefined,
        diagnosis: diagnosis.trim() || undefined,
        prescriptions: prescriptions.length > 0 ? prescriptions : undefined,
        lab_tests: selectedLabTests.length > 0 ? selectedLabTests : undefined
      });

      const label =
        action === 'DISCHARGED'
          ? 'discharged to Out-Patients'
          : action === 'PHARMACY'
          ? 'forwarded to Pharmacy'
          : action === 'LAB'
          ? 'forwarded to Diagnostic Lab'
          : 'marked as No-Show';

      flashMsg(`Token ${activePatient.token_number} ${label}.`);
      setActivePatient(null);
      setClinicalNotes('');
      setDiagnosis('');
      setPrescriptions([]);
      setSelectedLabTests([]);
      loadWorkspace();
    } catch (err: any) {
      flashMsg(err.message || 'Disposition action failed');
    } finally {
      setIsLoading(false);
    }
  };

  const addRx = () => {
    if (newRx.trim()) {
      setPrescriptions([...prescriptions, newRx.trim()]);
      setNewRx('');
    }
  };

  const toggleLab = (test: string) => {
    setSelectedLabTests(prev =>
      prev.includes(test) ? prev.filter(t => t !== test) : [...prev, test]
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Top Doctor Status Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="p-2.5 bg-slate-900 text-white rounded-xl">
            <Stethoscope className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {doctorProfile.name} · {doctorProfile.room_label || 'Consultation Room'}
            </h1>
            <p className="text-xs text-slate-500">
              {doctorProfile.specialty} · {completedToday} patient(s) discharged camp-wide today
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {statusMsg && (
            <span className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
              {statusMsg}
            </span>
          )}

          {/* Availability Toggle */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
            <button
              onClick={() => handleToggleAvailability('AVAILABLE')}
              disabled={Boolean(activePatient)}
              className={`px-3 py-1.5 font-semibold rounded-md transition-colors cursor-pointer ${
                doctorProfile.availability === 'AVAILABLE'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Available
            </button>
            {activePatient && (
              <span className="px-3 py-1.5 font-semibold rounded-md bg-amber-500 text-slate-950">
                With Patient
              </span>
            )}
            <button
              onClick={() => handleToggleAvailability('ON_BREAK')}
              disabled={Boolean(activePatient)}
              className={`px-3 py-1.5 font-semibold rounded-md transition-colors cursor-pointer ${
                doctorProfile.availability === 'ON_BREAK'
                  ? 'bg-slate-700 text-white'
                  : 'text-slate-600 hover:text-slate-900 disabled:opacity-40'
              }`}
            >
              On Break
            </button>
          </div>

          <button
            onClick={loadWorkspace}
            className="p-2 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            title="Refresh Queue"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Active Consultation & Disposition (7 cols) */}
        <div className="lg:col-span-7">
          {activePatient ? (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              {/* Token Header */}
              <div className="px-6 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] font-mono text-emerald-400 block">
                    ACTIVE CONSULTATION · {doctorProfile.room_label || 'Room 1'}
                  </span>
                  <div className="flex items-center gap-3 mt-1">
                    <span className="text-3xl font-extrabold font-mono tabular-nums">
                      {activePatient.token_number}
                    </span>
                    <span className="text-base font-semibold text-slate-200">
                      {activePatient.name}
                    </span>
                  </div>
                </div>
                <div className="text-xs text-slate-300 text-right">
                  <div>{activePatient.age} Y · {activePatient.gender === 'M' ? 'Male' : activePatient.gender === 'F' ? 'Female' : 'Other'}</div>
                  <div className="font-semibold text-amber-300">{activePatient.department} · {activePatient.priority}</div>
                </div>
              </div>

              {/* Chief Complaint */}
              {activePatient.chief_complaint && (
                <div className="px-6 py-3 bg-amber-50 border-b border-amber-200/60 text-xs text-amber-950 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span><strong>Chief Complaint:</strong> {activePatient.chief_complaint}</span>
                </div>
              )}

              <div className="p-6 space-y-5">
                {/* Vitals Summary */}
                {activePatient.vitals && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs">
                    <span className="font-semibold text-slate-800 block mb-2">Triage Vitals Recorded</span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums text-slate-800">
                      <div>
                        <span className="text-slate-500 font-sans block text-[11px]">BP</span>
                        <strong>{activePatient.vitals.bp_systolic || '--'}/{activePatient.vitals.bp_diastolic || '--'}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 font-sans block text-[11px]">Pulse</span>
                        <strong>{activePatient.vitals.pulse || '--'} bpm</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 font-sans block text-[11px]">Temp</span>
                        <strong>{activePatient.vitals.temperature || '--'} °F</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 font-sans block text-[11px]">SpO2</span>
                        <strong>{activePatient.vitals.spo2 || '--'}%</strong>
                      </div>
                    </div>
                  </div>
                )}

                {/* Clinical Findings & Diagnosis */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                      Clinical Notes
                    </label>
                    <textarea
                      rows={3}
                      placeholder="Examination observations and instructions..."
                      value={clinicalNotes}
                      onChange={(e) => setClinicalNotes(e.target.value)}
                      className="w-full text-xs bg-white border border-slate-200 rounded-xl p-3 text-slate-900 focus:border-slate-900 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                      Diagnosis
                    </label>
                    <textarea
                      rows={3}
                      placeholder="Primary clinical diagnosis..."
                      value={diagnosis}
                      onChange={(e) => setDiagnosis(e.target.value)}
                      className="w-full text-xs bg-white border border-slate-200 rounded-xl p-3 text-slate-900 focus:border-slate-900 focus:outline-hidden"
                    />
                  </div>
                </div>

                {/* Prescriptions */}
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                    Prescription Orders (For Pharmacy)
                  </label>
                  {prescriptions.length > 0 && (
                    <div className="space-y-1.5 mb-2">
                      {prescriptions.map((rx, idx) => (
                        <div key={idx} className="flex items-center justify-between bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg text-xs">
                          <span className="font-mono text-slate-800">{rx}</span>
                          <button
                            type="button"
                            onClick={() => setPrescriptions(prescriptions.filter((_, i) => i !== idx))}
                            className="text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="e.g. Paracetamol 500mg TDS x 3 days"
                      value={newRx}
                      onChange={(e) => setNewRx(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addRx(); } }}
                      className="w-full text-xs bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:border-slate-900 focus:outline-hidden"
                    />
                    <button
                      type="button"
                      onClick={addRx}
                      className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg shrink-0 cursor-pointer"
                    >
                      Add Rx
                    </button>
                  </div>
                </div>

                {/* Optional Rapid Lab Orders */}
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                    Lab / Diagnostic Orders (Optional)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {LAB_TEST_OPTIONS.map((test) => {
                      const active = selectedLabTests.includes(test);
                      return (
                        <button
                          key={test}
                          type="button"
                          onClick={() => toggleLab(test)}
                          className={`px-3 py-2 text-left rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {test}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Disposition Actions */}
                <div className="pt-4 border-t border-slate-100 space-y-3">
                  <div className="flex flex-wrap items-center justify-end gap-2.5">
                    <button
                      onClick={() => handleDisposition('LAB')}
                      disabled={isLoading}
                      className="px-4 py-2.5 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Microscope className="w-4 h-4" />
                      <span>Send to Lab</span>
                    </button>

                    <button
                      onClick={() => handleDisposition('PHARMACY')}
                      disabled={isLoading}
                      className="px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Pill className="w-4 h-4" />
                      <span>Send to Pharmacy</span>
                    </button>

                    <button
                      onClick={() => handleDisposition('DISCHARGED')}
                      disabled={isLoading}
                      className="px-5 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Discharge / Let Patient Out</span>
                    </button>
                  </div>

                  <div className="flex justify-end">
                    <button
                      onClick={() => handleDisposition('NO_SHOW')}
                      disabled={isLoading}
                      className="text-xs font-medium text-amber-700 hover:text-amber-900 flex items-center gap-1 cursor-pointer"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      <span>Mark Patient No-Show</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Ready to Call Next Patient Card */
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center mx-auto">
                <Stethoscope className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">Ready for Next Consultation</h2>
                <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                  {waitingQueue.length > 0
                    ? `${waitingQueue.length} patient(s) waiting. Nurse-approved patients are automatically placed at the top.`
                    : 'No patients are currently waiting in your queue.'}
                </p>
              </div>
              <button
                onClick={() => handleCallNext()}
                disabled={isLoading || waitingQueue.length === 0}
                className="px-6 py-3 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-xl inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>Call Next Patient</span>
              </button>
            </div>
          )}
        </div>

        {/* Waiting Queue Panel (5 cols) */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-slate-600" />
              <h3 className="text-sm font-bold text-slate-900">Waiting Queue</h3>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={specialtyFilter}
                onChange={(e) => setSpecialtyFilter(e.target.value)}
                className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-slate-700"
              >
                <option value="ALL">All Specialties</option>
                <option value={doctorProfile.specialty}>{doctorProfile.specialty}</option>
              </select>
              <span className="text-xs font-mono font-bold text-slate-900 tabular-nums">
                {waitingQueue.length}
              </span>
            </div>
          </div>

          {waitingQueue.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Waiting queue is currently empty.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto pr-1">
              {waitingQueue.map((p) => {
                const waitMin = Math.max(1, Math.round((Date.now() - p.queued_at) / 60000));
                return (
                  <div
                    key={p.id}
                    className="py-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-950 tabular-nums">
                          {p.token_number}
                        </span>
                        <span className="font-semibold text-slate-800">{p.name}</span>
                        {p.notified && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-emerald-700">
                            <Bell className="w-3 h-3" />
                            Approved
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {p.department} · {p.priority} · <span className="font-mono tabular-nums">{waitMin}m wait</span>
                      </div>
                    </div>

                    <button
                      onClick={() => handleCallNext(p.id)}
                      disabled={isLoading || Boolean(activePatient)}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors cursor-pointer shrink-0"
                    >
                      Call
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
