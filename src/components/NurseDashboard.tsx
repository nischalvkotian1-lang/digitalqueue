import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { sendNurseTurnApprovedEmail } from '../services/emailService';
import { Patient, DoctorOccupancy, StaffUser, Vitals } from '../types/queue';
import {
  BellRing,
  CheckCircle2,
  Stethoscope,
  Users,
  UserCheck,
  Activity,
  RefreshCw,
  X
} from 'lucide-react';

interface NurseDashboardProps {
  currentUser: StaffUser;
}

export const NurseDashboard: React.FC<NurseDashboardProps> = ({ currentUser }) => {
  const [inPatients, setInPatients] = useState<Patient[]>([]);
  const [outPatients, setOutPatients] = useState<Patient[]>([]);
  const [waitingQueue, setWaitingQueue] = useState<Patient[]>([]);
  const [nextPatient, setNextPatient] = useState<Patient | null>(null);
  const [doctorOccupancy, setDoctorOccupancy] = useState<DoctorOccupancy[]>([]);

  const [isLoading, setIsLoading] = useState(false);
  const [statusToast, setStatusToast] = useState('');

  // Quick Triage Vitals modal state
  const [vitalsTarget, setVitalsTarget] = useState<Patient | null>(null);
  const [vitalsForm, setVitalsForm] = useState<Vitals>({});

  const loadOverview = async () => {
    try {
      const data = await api.getNurseOverview();
      setInPatients(data.in_patients);
      setOutPatients(data.out_patients);
      setWaitingQueue(data.waiting_queue);
      setNextPatient(data.next_waiting_patient);
      setDoctorOccupancy(data.doctor_occupancy);
    } catch (err) {
      console.error('Failed to load nurse overview', err);
    }
  };

  useEffect(() => {
    loadOverview();
    const unsubscribe = api.subscribe((msg) => {
      if (
        msg.type === 'QUEUE_UPDATED' ||
        msg.type === 'PATIENT_CALLED' ||
        msg.type === 'TURN_NOTIFIED' ||
        msg.type === 'DOCTOR_OCCUPANCY_UPDATED' ||
        msg.type === 'STAFF_UPDATED' ||
        msg.type === 'INIT'
      ) {
        loadOverview();
      }
    });
    return () => unsubscribe();
  }, []);

  const flashToast = (msg: string) => {
    setStatusToast(msg);
    setTimeout(() => setStatusToast(''), 4000);
  };

  const handleApproveAndNotify = async (patientId?: number) => {
    setIsLoading(true);
    try {
      const res = await api.nurseNotifyNext(patientId);
      const pushCount = res.push_delivery?.delivered || 0;
      const pushNote = pushCount > 0 ? ' · Device push delivered' : ' · Live alert pushed';
      flashToast(`Notified ${res.patient.token_number} (${res.patient.name})${pushNote}`);
      if (res.patient.email) {
        void sendNurseTurnApprovedEmail(
          res.patient,
          res.patient.current_counter || `${res.patient.department} Consultation Area`
        );
      }
      loadOverview();
    } catch (err: any) {
      flashToast(err.message || 'No waiting patient to notify');
    } finally {
      setIsLoading(false);
    }
  };

  const openVitalsModal = (p: Patient) => {
    setVitalsTarget(p);
    setVitalsForm(p.vitals || {
      bp_systolic: null,
      bp_diastolic: null,
      pulse: null,
      temperature: null,
      spo2: null,
      blood_sugar: null,
      weight: null,
      notes: ''
    });
  };

  const handleSaveVitals = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vitalsTarget) return;
    try {
      await api.saveNurseVitals(vitalsTarget.id, vitalsForm);
      flashToast(`Vitals saved for ${vitalsTarget.token_number}.`);
      setVitalsTarget(null);
      loadOverview();
    } catch (err: any) {
      flashToast(err.message || 'Could not save vitals');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Triage & Flow Control · {currentUser.name} ({currentUser.room_label || 'Nurse Station'})
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Nurse Dashboard
          </h1>
        </div>

        <div className="flex items-center gap-2.5">
          {statusToast && (
            <span className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
              {statusToast}
            </span>
          )}
          <button
            onClick={loadOverview}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Next Patient Approval & Notification Trigger Banner */}
      <div className="bg-slate-900 text-white rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
        <div className="space-y-1">
          <span className="text-xs font-medium text-emerald-400">
            #1 Next Waiting Patient · Consultation Queue Trigger
          </span>
          {nextPatient ? (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-3xl font-extrabold font-mono tabular-nums tracking-tight">
                {nextPatient.token_number}
              </span>
              <span className="text-lg font-bold text-white">{nextPatient.name}</span>
              <span className="text-xs text-slate-300">
                {nextPatient.department} · {nextPatient.priority}
                {nextPatient.notified ? ' · Already Notified' : ''}
              </span>
            </div>
          ) : (
            <p className="text-base font-semibold text-slate-300">
              No patients currently waiting in line.
            </p>
          )}
          {nextPatient?.chief_complaint && (
            <p className="text-xs text-slate-400">Symptoms: {nextPatient.chief_complaint}</p>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {nextPatient && (
            <button
              onClick={() => openVitalsModal(nextPatient)}
              className="px-4 py-2.5 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Activity className="w-4 h-4" />
              <span>Record Vitals</span>
            </button>
          )}

          <button
            onClick={() => handleApproveAndNotify(nextPatient?.id)}
            disabled={isLoading || !nextPatient}
            className="px-5 py-3 text-sm font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-40 rounded-xl flex items-center gap-2 transition-colors shadow-xs cursor-pointer whitespace-nowrap"
          >
            <BellRing className="w-4 h-4" />
            <span>Approve & Notify Next</span>
          </button>
        </div>
      </div>

      {/* Doctor Occupancy Status Cards */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Stethoscope className="w-4 h-4 text-slate-700" />
            <h2 className="text-base font-bold text-slate-900">Doctor Occupancy Status</h2>
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {doctorOccupancy.filter(d => d.availability === 'AVAILABLE').length} Available ·{' '}
            {doctorOccupancy.filter(d => d.availability === 'WITH_PATIENT').length} With Patient
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {doctorOccupancy.map((doc) => {
            const isAvailable = doc.availability === 'AVAILABLE';
            const isWithPatient = doc.availability === 'WITH_PATIENT';

            return (
              <div
                key={doc.id}
                className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{doc.name}</h3>
                    <p className="text-xs text-slate-500">
                      {doc.specialty} · {doc.room_label}
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-md whitespace-nowrap ${
                      isAvailable
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : isWithPatient
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}
                  >
                    {isAvailable ? 'AVAILABLE' : isWithPatient ? 'WITH PATIENT' : 'ON BREAK'}
                  </span>
                </div>

                <div className="pt-2.5 border-t border-slate-100 text-xs">
                  {isWithPatient && doc.current_token ? (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Current Token:</span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        {doc.current_token} · {doc.current_patient_name}
                      </span>
                    </div>
                  ) : isAvailable ? (
                    <span className="text-emerald-700 font-medium">Ready for next patient</span>
                  ) : (
                    <span className="text-slate-500">Temporarily paused</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Split Board: In-Patients vs Out-Patients */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* In-Patients Board (7 cols) */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-6 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-slate-700" />
              <h2 className="text-base font-bold text-slate-900">In-Patients (Active Inside Camp)</h2>
            </div>
            <span className="text-xs font-mono font-bold text-slate-900 tabular-nums">
              {inPatients.length} Active
            </span>
          </div>

          {inPatients.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No active in-patients at the moment.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[500px] overflow-y-auto pr-1">
              {inPatients.map((p) => {
                const waitMin = Math.max(1, Math.round((Date.now() - p.queued_at) / 60000));
                const isNextWaiting = waitingQueue[0]?.id === p.id;
                return (
                  <div
                    key={p.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-sm text-slate-950 tabular-nums">
                          {p.token_number}
                        </span>
                        <span className="font-semibold text-slate-800">{p.name}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-600">{p.department}</span>
                        {p.priority !== 'NORMAL' && (
                          <span className="font-bold text-red-600">{p.priority}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>Stage: <strong className="text-slate-700">{p.current_station}</strong></span>
                        <span>·</span>
                        <span>Status: <strong className="text-slate-700">{p.status.replace('_', ' ')}</strong></span>
                        <span>·</span>
                        <span className="font-mono tabular-nums">{waitMin}m</span>
                        {p.push_subscribed && (
                          <>
                            <span>·</span>
                            <span className="text-sky-700 font-semibold">Push Armed</span>
                          </>
                        )}
                        {p.notified && (
                          <>
                            <span>·</span>
                            <span className="text-emerald-700 font-semibold">Notified</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => openVitalsModal(p)}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                      >
                        Vitals
                      </button>

                      {p.status === 'WAITING' && (
                        <button
                          onClick={() => handleApproveAndNotify(p.id)}
                          disabled={isLoading}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center gap-1 ${
                            isNextWaiting
                              ? 'bg-slate-900 text-white hover:bg-slate-800'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                          }`}
                        >
                          <BellRing className="w-3 h-3" />
                          <span>{p.notified ? 'Re-Notify' : 'Approve & Notify'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Out-Patients Board (5 cols) */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-emerald-700" />
              <h2 className="text-base font-bold text-slate-900">Out-Patients (Discharged)</h2>
            </div>
            <span className="text-xs font-mono font-bold text-emerald-700 tabular-nums">
              {outPatients.length} Completed
            </span>
          </div>

          {outPatients.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              Discharged patients will appear here once consultations complete.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[500px] overflow-y-auto pr-1">
              {outPatients.map((p) => (
                <div key={p.id} className="py-3 flex items-center justify-between text-xs">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        {p.token_number}
                      </span>
                      <span className="font-medium text-slate-800">{p.name}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {p.department} · {p.status}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 text-emerald-700 font-mono text-[11px] tabular-nums">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      {p.completed_at
                        ? new Date(p.completed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : 'Done'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Quick Triage Vitals Modal */}
      {vitalsTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">Triage Vitals · {vitalsTarget.token_number}</h3>
                <p className="text-[11px] text-slate-400">{vitalsTarget.name} ({vitalsTarget.age} Y)</p>
              </div>
              <button onClick={() => setVitalsTarget(null)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveVitals} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="text-slate-600 font-medium block mb-1">BP Systolic</label>
                  <input
                    type="number"
                    placeholder="120"
                    value={vitalsForm.bp_systolic ?? ''}
                    onChange={(e) => setVitalsForm({ ...vitalsForm, bp_systolic: e.target.value ? Number(e.target.value) : null })}
                    className="w-full text-sm font-mono border border-slate-200 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="text-slate-600 font-medium block mb-1">BP Diastolic</label>
                  <input
                    type="number"
                    placeholder="80"
                    value={vitalsForm.bp_diastolic ?? ''}
                    onChange={(e) => setVitalsForm({ ...vitalsForm, bp_diastolic: e.target.value ? Number(e.target.value) : null })}
                    className="w-full text-sm font-mono border border-slate-200 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="text-slate-600 font-medium block mb-1">Pulse (bpm)</label>
                  <input
                    type="number"
                    placeholder="76"
                    value={vitalsForm.pulse ?? ''}
                    onChange={(e) => setVitalsForm({ ...vitalsForm, pulse: e.target.value ? Number(e.target.value) : null })}
                    className="w-full text-sm font-mono border border-slate-200 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="text-slate-600 font-medium block mb-1">Temp (°F)</label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="98.6"
                    value={vitalsForm.temperature ?? ''}
                    onChange={(e) => setVitalsForm({ ...vitalsForm, temperature: e.target.value ? Number(e.target.value) : null })}
                    className="w-full text-sm font-mono border border-slate-200 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="text-slate-600 font-medium block mb-1">SpO2 (%)</label>
                  <input
                    type="number"
                    placeholder="98"
                    value={vitalsForm.spo2 ?? ''}
                    onChange={(e) => setVitalsForm({ ...vitalsForm, spo2: e.target.value ? Number(e.target.value) : null })}
                    className="w-full text-sm font-mono border border-slate-200 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="text-slate-600 font-medium block mb-1">Blood Sugar</label>
                  <input
                    type="number"
                    placeholder="105"
                    value={vitalsForm.blood_sugar ?? ''}
                    onChange={(e) => setVitalsForm({ ...vitalsForm, blood_sugar: e.target.value ? Number(e.target.value) : null })}
                    className="w-full text-sm font-mono border border-slate-200 rounded-lg px-2.5 py-2"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVitalsTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Save Vitals
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
