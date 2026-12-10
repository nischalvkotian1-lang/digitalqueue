import React, { useState, useEffect, useRef } from 'react';
import { api } from '../services/api';
import { patientAlert } from '../services/patientAlert';
import { Patient, AuditEntry, StationType } from '../types/queue';
import { PrintableToken } from './PrintableToken';
import { 
  Search, 
  User, 
  Clock, 
  Printer, 
  Activity, 
  CheckCircle2, 
  AlertCircle,
  ShieldCheck,
  Building,
  Bell,
  BellRing,
  Volume2
} from 'lucide-react';

interface PatientTrackerProps {
  initialToken?: string;
  onActiveTokenChange?: (tokenNumber: string) => void;
}

export const PatientTracker: React.FC<PatientTrackerProps> = ({ initialToken, onActiveTokenChange }) => {
  const [searchQuery, setSearchQuery] = useState(initialToken || '');
  const [searchResults, setSearchResults] = useState<Patient[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);

  // Queue metrics
  const [patientsAhead, setPatientsAhead] = useState<number | null>(null);
  const [totalStationWaiting, setTotalStationWaiting] = useState<number | null>(null);

  // Push Notification & In-App Turn Alert state
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(
    () => patientAlert.getPermissionStatus() === 'granted'
  );
  const [permissionState, setPermissionState] = useState<NotificationPermission | 'unsupported'>(
    () => patientAlert.getPermissionStatus()
  );
  const [activeTurnAlert, setActiveTurnAlert] = useState<{
    token: string;
    message: string;
    dismissed: boolean;
  } | null>(null);

  const [webPushArmed, setWebPushArmed] = useState(false);

  const selectedPatientRef = useRef<Patient | null>(null);
  const lastFiredNotifiedAtRef = useRef<number | null>(null);

  useEffect(() => {
    selectedPatientRef.current = selectedPatient;
  }, [selectedPatient]);

  // Enable Turn Alerts button handler — registers targeted Web Push for this particular patient token
  const handleEnableAlerts = async () => {
    patientAlert.unlockAudio();
    const targetTok = selectedPatientRef.current?.token_number || searchQuery.trim();
    if (targetTok) {
      const result = await patientAlert.subscribeDeviceForToken(targetTok);
      setPermissionState(result.permission);
      setWebPushArmed(result.webPushRegistered);
      setAlertsEnabled(true);
    } else {
      const perm = await patientAlert.requestNotificationPermission();
      setPermissionState(perm);
      setAlertsEnabled(true);
    }
    patientAlert.playTurnChime();
  };

  // Parse token from either hash (#tracker?token=GEN-110) or query string (?token=GEN-110)
  const extractTokenFromUrl = (): string => {
    if (initialToken) return initialToken;

    if (typeof window !== 'undefined' && window.location.hash) {
      const hash = window.location.hash.replace(/^#/, '');
      const queryIdx = hash.indexOf('?');
      if (queryIdx !== -1) {
        const params = new URLSearchParams(hash.substring(queryIdx + 1));
        const tok = params.get('token');
        if (tok) return tok;
      }
    }

    if (typeof window !== 'undefined' && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      const tok = params.get('token');
      if (tok) return tok;
    }

    return '';
  };

  const calculateQueuePosition = async (patient: Patient) => {
    if (patient.status !== 'WAITING') {
      setPatientsAhead(0);
      setTotalStationWaiting(0);
      return;
    }

    try {
      const stationQueue = await api.getQueue(patient.current_station, patient.department);
      const waitingList = stationQueue.filter(p => p.status === 'WAITING');
      setTotalStationWaiting(waitingList.length);

      const priorityWeight: Record<string, number> = {
        URGENT: 1,
        ELDERLY: 2,
        PREGNANT: 3,
        PEDIATRIC: 4,
        NORMAL: 5
      };

      const myWeight = priorityWeight[patient.priority] || 5;
      const aheadCount = waitingList.filter(other => {
        if (other.id === patient.id) return false;
        if (other.notified && !patient.notified) return true;
        if (!other.notified && patient.notified) return false;
        const otherWeight = priorityWeight[other.priority] || 5;
        if (otherWeight < myWeight) return true;
        if (otherWeight === myWeight && other.queued_at < patient.queued_at) return true;
        return false;
      }).length;

      setPatientsAhead(aheadCount);
    } catch (err) {
      console.warn('Failed to calculate queue position:', err);
    }
  };

  const triggerTurnBannerAndPush = (patient: Patient, customMessage?: string) => {
    const message =
      customMessage || 'Nurse approved your turn. Please proceed to the consultation room.';
    setActiveTurnAlert({
      token: patient.token_number,
      message,
      dismissed: false
    });
    patientAlert.fireTurnNotification(patient.token_number, message);
    lastFiredNotifiedAtRef.current = patient.notified_at || Date.now();
  };

  const loadPatientDetails = async (id: number, fireIfNewlyNotified = false) => {
    setIsLoading(true);
    try {
      const full = await api.getPatientDetails(id);
      setSelectedPatient(full);
      onActiveTokenChange?.(full.token_number);
      setAuditLog((full as any).audit || []);
      await calculateQueuePosition(full);

      // Silently bind existing push permission to this particular patient token
      patientAlert.syncExistingSubscriptionForToken(full.token_number).then((ok) => {
        if (ok) setWebPushArmed(true);
      });

      // Show persistent banner if notified and still waiting/called
      if (full.notified && (full.status === 'WAITING' || full.status === 'CALLED')) {
        const ts = full.notified_at || 1;
        if (fireIfNewlyNotified && lastFiredNotifiedAtRef.current !== ts) {
          triggerTurnBannerAndPush(full);
        } else if (!activeTurnAlert || activeTurnAlert.token !== full.token_number) {
          setActiveTurnAlert({
            token: full.token_number,
            message: 'Nurse approved your turn. Please proceed to the consultation room.',
            dismissed: false
          });
          lastFiredNotifiedAtRef.current = ts;
        }
      } else if (full.status === 'COMPLETED' || full.status === 'IN_SERVICE') {
        setActiveTurnAlert(null);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const lookupToken = async (tok: string) => {
    if (!tok.trim()) return;
    setIsLoading(true);
    try {
      const results = await api.searchPatients(tok.trim());
      setSearchResults(results);
      const matched =
        results.find(p => p.token_number.toLowerCase() === tok.trim().toLowerCase()) || results[0];
      if (matched) {
        await loadPatientDetails(matched.id, false);
      } else {
        setSelectedPatient(null);
        setPatientsAhead(null);
      }
    } catch (err) {
      console.error('Error looking up token:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const urlToken = extractTokenFromUrl();
    if (urlToken) {
      setSearchQuery(urlToken);
      lookupToken(urlToken);
    }

    const handleHashChange = () => {
      const newTok = extractTokenFromUrl();
      if (newTok) {
        setSearchQuery(newTok);
        lookupToken(newTok);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [initialToken]);

  // Real-time WebSocket subscription for instant turn push notifications & queue updates
  useEffect(() => {
    const unsubscribe = api.subscribe((msg) => {
      const current = selectedPatientRef.current;
      if (!current) return;

      if (msg.type === 'TURN_NOTIFIED' && msg.data?.patient) {
        const notifiedPatient = msg.data.patient as Patient;
        if (
          notifiedPatient.id === current.id ||
          notifiedPatient.token_number === current.token_number
        ) {
          triggerTurnBannerAndPush(notifiedPatient, msg.data.message);
          loadPatientDetails(current.id, false);
        }
      } else if (msg.type === 'PATIENT_CALLED' && msg.data?.patient) {
        const calledPatient = msg.data.patient as Patient;
        if (calledPatient.id === current.id) {
          triggerTurnBannerAndPush(
            calledPatient,
            `Doctor is ready in ${msg.data.counter_label || 'the consultation room'}. Please enter now.`
          );
          loadPatientDetails(current.id, false);
        }
      } else if (msg.type === 'QUEUE_UPDATED' || msg.type === 'INIT') {
        loadPatientDetails(current.id, true);
      }
    });
    return () => unsubscribe();
  }, []);

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;
    lookupToken(searchQuery.trim());
  };

  const getStationLabel = (st: StationType) => {
    switch (st) {
      case 'TRIAGE': return 'Triage Desk (Vitals)';
      case 'CONSULTATION': return 'Doctor Consultation';
      case 'LAB': return 'Diagnostic Lab';
      case 'PHARMACY': return 'Pharmacy & Dispensary';
      case 'DISCHARGED': return 'Discharged / Out-Patient';
      default: return st;
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* FULL-WIDTH PULSING IN-APP TURN ALERT BANNER */}
      {activeTurnAlert && !activeTurnAlert.dismissed && (
        <div
          role="alert"
          className="w-full rounded-2xl bg-emerald-600 text-white p-5 sm:p-6 shadow-xl border-2 border-emerald-300 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 animate-pulse"
        >
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 rounded-xl bg-white/15 shrink-0">
              <BellRing className="w-6 h-6 text-white" />
            </div>
            <div>
              <p className="text-xs font-mono uppercase tracking-wider text-emerald-100 font-semibold">
                Token {activeTurnAlert.token} · Action Required Now
              </p>
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight mt-0.5">
                It&apos;s Your Turn!
              </h2>
              <p className="text-sm text-emerald-50 mt-1">{activeTurnAlert.message}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => patientAlert.playTurnChime()}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl flex items-center gap-1.5 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Chime</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTurnAlert({ ...activeTurnAlert, dismissed: true })}
              className="px-4 py-2 text-xs font-bold text-emerald-950 bg-white hover:bg-emerald-50 rounded-xl cursor-pointer"
            >
              I&apos;m On My Way
            </button>
          </div>
        </div>
      )}

      {/* Enable Turn Alerts Toggle Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className={`p-2 rounded-xl shrink-0 ${alertsEnabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-700'}`}>
            {alertsEnabled ? <BellRing className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              {alertsEnabled
                ? webPushArmed && selectedPatient
                  ? `Push Notifications Armed for ${selectedPatient.token_number}`
                  : 'Turn Alerts Enabled'
                : 'Enable Push Notifications on This Device'}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              {alertsEnabled
                ? permissionState === 'granted'
                  ? webPushArmed
                    ? 'Targeted background push notifications, audio chime, and vibration are linked to your token—even if you switch apps.'
                    : 'Browser push notifications, audio chime, and mobile vibration are armed for your turn.'
                  : 'In-app audio chime, vibration, and full-screen alert banner are armed for your turn.'
                : 'Allow push notifications and audio chimes so your device alerts you the instant the nurse approves your turn.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleEnableAlerts}
          className={`px-4 py-2.5 text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
            alertsEnabled
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
              : 'bg-slate-900 text-white hover:bg-slate-800'
          }`}
        >
          <Bell className="w-3.5 h-3.5" />
          <span>{alertsEnabled ? 'Test Alert Chime' : 'Enable Turn Alerts'}</span>
        </button>
      </div>

      {/* Header & Search */}
      <div className="space-y-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Live Patient Queue Tracker
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Track your token status, patients ahead in line, and live consultation alerts
          </p>
        </div>

        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
            <input
              type="text"
              placeholder="Enter Token Number (e.g. GEN-101), Name, or Email Address..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full text-sm bg-white border border-slate-200 rounded-xl pl-10 pr-4 py-3 text-slate-900 focus:border-slate-900 focus:outline-hidden"
            />
          </div>
          <button
            type="submit"
            disabled={isLoading}
            className="px-6 py-3 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-xl transition-colors cursor-pointer shrink-0"
          >
            {isLoading ? 'Checking...' : 'Track Token'}
          </button>
        </form>
      </div>

      {/* Prominent Live Queue Status Card */}
      {selectedPatient && (
        <div className="bg-white border-2 border-slate-900 rounded-2xl p-5 sm:p-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-center">
            <div className="border-b sm:border-b-0 lg:border-r border-slate-200 pb-4 lg:pb-0 lg:pr-4">
              <span className="text-xs font-medium text-slate-500 block">Current Token Number</span>
              <div className="text-4xl font-black font-mono text-slate-950 mt-1 tabular-nums">
                {selectedPatient.token_number}
              </div>
              <div className="text-xs font-semibold text-slate-700 mt-1">
                {selectedPatient.name} · {selectedPatient.department}
              </div>
              {selectedPatient.email && (
                <div className="text-[11px] font-mono text-slate-500 mt-0.5 truncate" title={selectedPatient.email}>
                  {selectedPatient.email}
                </div>
              )}
            </div>

            <div className="border-b sm:border-b-0 lg:border-r border-slate-200 pb-4 lg:pb-0 lg:pr-4">
              <span className="text-xs font-medium text-slate-500 block">Assigned Station</span>
              <div className="text-lg font-bold text-slate-900 mt-1 flex items-center gap-2">
                <Building className="w-4 h-4 text-slate-700 shrink-0" />
                <span>{getStationLabel(selectedPatient.current_station)}</span>
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {selectedPatient.current_counter
                  ? `Assigned to ${selectedPatient.current_counter}`
                  : selectedPatient.notified
                  ? 'Approved by Nurse — Proceed to Consultation'
                  : 'Waiting for next available room'}
              </div>
            </div>

            <div className="border-b sm:border-b-0 lg:border-r border-slate-200 pb-4 lg:pb-0 lg:pr-4">
              <span className="text-xs font-medium text-slate-500 block">Queue Status</span>
              <div className="mt-1.5">
                {selectedPatient.status === 'IN_SERVICE' ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-sky-600 text-white font-bold text-xs rounded-lg">
                    <Activity className="w-3.5 h-3.5" />
                    In Consultation
                  </span>
                ) : selectedPatient.status === 'COMPLETED' ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-600 text-white font-bold text-xs rounded-lg">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Discharged
                  </span>
                ) : selectedPatient.notified || selectedPatient.status === 'CALLED' ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-600 text-white font-bold text-xs rounded-lg">
                    <BellRing className="w-3.5 h-3.5" />
                    Turn Approved!
                  </span>
                ) : selectedPatient.status === 'NO_SHOW' ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-red-100 text-red-800 font-bold text-xs rounded-lg">
                    <AlertCircle className="w-3.5 h-3.5" />
                    No-Show
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-slate-900 text-white font-bold text-xs rounded-lg">
                    <Clock className="w-3.5 h-3.5" />
                    Waiting
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Priority: <span className="font-semibold text-slate-800">{selectedPatient.priority}</span>
              </div>
            </div>

            <div>
              <span className="text-xs font-medium text-slate-500 block">Patients Ahead In Line</span>
              <div className="flex items-baseline gap-2 mt-1">
                {selectedPatient.status === 'WAITING' ? (
                  <>
                    <span className="text-4xl font-black font-mono text-slate-950 tabular-nums">
                      {patientsAhead !== null ? patientsAhead : '--'}
                    </span>
                    <span className="text-xs font-semibold text-slate-600">
                      {patientsAhead === 0 ? 'You are next!' : 'ahead of you'}
                    </span>
                  </>
                ) : selectedPatient.status === 'IN_SERVICE' ? (
                  <span className="text-sm font-bold text-sky-700">Currently with Doctor</span>
                ) : selectedPatient.status === 'COMPLETED' ? (
                  <span className="text-sm font-bold text-emerald-700">Visit Complete</span>
                ) : (
                  <span className="text-sm font-bold text-emerald-700">Please proceed now</span>
                )}
              </div>
              {selectedPatient.status === 'WAITING' && totalStationWaiting !== null && (
                <p className="text-[11px] text-slate-400 mt-1">
                  {totalStationWaiting} total waiting in this stage
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Journey Timeline & Search Results */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-5 flex flex-col max-h-[520px]">
          <h3 className="text-xs font-bold text-slate-500 pb-3 border-b border-slate-100 mb-2">
            Matching Records ({searchResults.length})
          </h3>
          <div className="flex-1 overflow-y-auto space-y-1.5 divide-y divide-slate-100 pr-1">
            {searchResults.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center text-slate-400 text-xs text-center">
                <User className="w-7 h-7 text-slate-300 mb-2 stroke-[1.5]" />
                <span>Search by Token Number or Email Address</span>
              </div>
            ) : (
              searchResults.map((p) => {
                const isSelected = selectedPatient?.id === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => loadPatientDetails(p.id, false)}
                    className={`w-full text-left p-3 rounded-lg cursor-pointer transition-colors ${
                      isSelected ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-sm tabular-nums">{p.token_number}</span>
                      <span className={`text-[10px] font-semibold ${isSelected ? 'text-emerald-300' : 'text-slate-500'}`}>
                        {p.status}
                      </span>
                    </div>
                    <div className="text-xs mt-1 truncate font-medium">{p.name} · {p.age} Y</div>
                    <div className={`text-[11px] mt-0.5 ${isSelected ? 'text-slate-400' : 'text-slate-500'}`}>
                      {p.department}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="lg:col-span-8">
          {selectedPatient ? (
            <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-4 border-b border-slate-100 gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    {selectedPatient.name} ({selectedPatient.age} Y · {selectedPatient.gender === 'M' ? 'Male' : selectedPatient.gender === 'F' ? 'Female' : 'Other'})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Checked in at {new Date(selectedPatient.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    {selectedPatient.email ? ` · ${selectedPatient.email}` : ''}
                  </p>
                </div>

                <button
                  onClick={() => setShowPrintModal(true)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 self-start cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>View / Print Receipt</span>
                </button>
              </div>

              {selectedPatient.vitals && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-slate-800 mb-2">
                    <Activity className="w-4 h-4 text-slate-700" />
                    <span>Recorded Triage Vitals</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums text-slate-700">
                    <div>
                      <span className="text-slate-400 font-sans block text-[11px]">Blood Pressure</span>
                      <span className="font-bold text-slate-900 text-sm">
                        {selectedPatient.vitals.bp_systolic || '--'}/{selectedPatient.vitals.bp_diastolic || '--'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-sans block text-[11px]">Pulse</span>
                      <span className="font-bold text-slate-900 text-sm">
                        {selectedPatient.vitals.pulse || '--'} bpm
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-sans block text-[11px]">Temperature</span>
                      <span className="font-bold text-slate-900 text-sm">
                        {selectedPatient.vitals.temperature || '--'} °F
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-sans block text-[11px]">SpO2</span>
                      <span className="font-bold text-slate-900 text-sm">
                        {selectedPatient.vitals.spo2 || '--'}%
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <h3 className="text-xs font-bold text-slate-500 mb-4">
                  Chronological Care Timeline
                </h3>
                <div className="relative pl-6 space-y-5 before:content-[''] before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                  {auditLog.map((log, idx) => (
                    <div key={idx} className="relative text-xs">
                      <div className="absolute -left-6 top-0.5 w-4 h-4 rounded-full bg-white border-2 border-slate-900" />
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900">{log.action.replace(/_/g, ' ')}</span>
                        <span className="font-mono text-slate-400 tabular-nums">
                          {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-slate-600 mt-0.5">
                        {getStationLabel(log.station as StationType)} · {log.counter}
                      </p>
                      {log.details && <p className="text-slate-500 mt-0.5">{log.details}</p>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400">
              <ShieldCheck className="w-10 h-10 mx-auto text-slate-300 mb-2" />
              <p className="text-sm font-medium text-slate-700">No token selected</p>
              <p className="text-xs text-slate-500 mt-1">
                Enter your token ID above or scan your receipt QR code to view live updates.
              </p>
            </div>
          )}
        </div>
      </div>

      {showPrintModal && selectedPatient && (
        <PrintableToken patient={selectedPatient} onClose={() => setShowPrintModal(false)} />
      )}
    </div>
  );
};
