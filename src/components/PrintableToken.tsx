import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Patient, CampMeta } from '../types/queue';
import { patientAlert } from '../services/patientAlert';
import { Printer, X, CheckCircle2, ExternalLink, BellRing, Bell } from 'lucide-react';

interface PrintableTokenProps {
  patient: Patient;
  meta?: CampMeta | null;
  onClose: () => void;
  autoPrint?: boolean;
}

export const PrintableToken: React.FC<PrintableTokenProps> = ({
  patient,
  meta,
  onClose,
  autoPrint = false
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [pushStatus, setPushStatus] = useState<'idle' | 'subscribing' | 'armed'>(
    () => (patientAlert.getPermissionStatus() === 'granted' ? 'armed' : 'idle')
  );

  useEffect(() => {
    if (patientAlert.getPermissionStatus() === 'granted') {
      patientAlert.syncExistingSubscriptionForToken(patient.token_number).catch(() => {});
    }
  }, [patient.token_number]);

  const handleEnablePushForToken = async () => {
    setPushStatus('subscribing');
    await patientAlert.subscribeDeviceForToken(patient.token_number);
    patientAlert.playTurnChime();
    setPushStatus('armed');
  };
  
  // Dynamically build live tracker URL using full current browser origin and hash route
  const trackerUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/#tracker?token=${encodeURIComponent(patient.token_number)}`
    : `/#tracker?token=${encodeURIComponent(patient.token_number)}`;

  useEffect(() => {
    // Generate QR code encoding the live tracker URL
    QRCode.toDataURL(trackerUrl, { 
      width: 140, 
      margin: 1,
      color: {
        dark: '#000000',
        light: '#ffffff'
      }
    })
      .then(url => setQrDataUrl(url))
      .catch(err => console.error('QR code generation error:', err));
  }, [trackerUrl]);

  useEffect(() => {
    if (autoPrint) {
      const timer = setTimeout(() => {
        window.print();
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [autoPrint]);

  const handlePrint = () => {
    window.print();
  };

  const formattedDate = new Date(patient.created_at).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit'
  });

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white rounded-xl shadow-2xl max-w-sm w-full overflow-hidden border border-slate-200">
        {/* On-screen modal header - Excluded from print */}
        <div className="no-print px-5 py-3.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            <span className="text-sm font-semibold text-slate-800">Token Generated</span>
          </div>
          <button 
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1 rounded-md transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* The Isolated Printable Receipt Card */}
        <div 
          id="printable-receipt" 
          className="p-5 bg-white text-slate-900 font-mono text-center"
        >
          <div className="border-b border-dashed border-slate-400 pb-2 mb-2">
            <h2 className="text-sm font-bold tracking-tight uppercase text-slate-900 leading-tight">
              {meta?.title || 'Aegis Field Health Camp'}
            </h2>
            <p className="text-[11px] text-slate-600 mt-0.5">
              {meta?.location || 'Sector 4 Community Outreach'}
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">
              {new Date(patient.created_at).toLocaleDateString()} · {formattedDate}
            </p>
          </div>

          <div className="py-1">
            <p className="text-[11px] uppercase tracking-wider text-slate-500 font-sans font-medium">Your Token Number</p>
            <div className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950 my-0.5 font-mono tabular-nums">
              {patient.token_number}
            </div>
            {patient.priority !== 'NORMAL' && (
              <p className="text-[11px] font-bold text-amber-700 uppercase tracking-wide">
                Priority: {patient.priority}
              </p>
            )}
          </div>

          <div className="border-t border-b border-dashed border-slate-300 py-2 my-1.5 text-left text-xs font-sans space-y-1">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 shrink-0">Patient:</span>
              <span className="font-semibold text-slate-900 truncate max-w-[175px]">{patient.name}</span>
            </div>
            {patient.email && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 shrink-0">Email:</span>
                <span className="font-mono text-[11px] font-medium text-slate-800 truncate max-w-[185px]">{patient.email}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 shrink-0">Age / Sex:</span>
              <span className="font-semibold text-slate-900">{patient.age} Y · {patient.gender === 'M' ? 'Male' : patient.gender === 'F' ? 'Female' : 'Other'}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 shrink-0">Specialty:</span>
              <span className="font-semibold text-slate-900">{patient.department}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 shrink-0">Current Station:</span>
              <span className="font-bold text-emerald-700">
                {patient.current_station === 'TRIAGE' ? 'Triage Desk (Vitals)' : patient.current_station}
              </span>
            </div>
          </div>

          {/* Clickable & Scannable QR Code */}
          <div className="flex flex-col items-center justify-center my-2">
            {qrDataUrl && (
              <a
                href={trackerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group block p-1 border border-slate-200 hover:border-slate-900 rounded-lg bg-white shadow-xs transition-all hover:scale-105"
                title="Click to open live tracker in new tab"
              >
                <img 
                  src={qrDataUrl} 
                  alt={`Track Token ${patient.token_number}`}
                  className="w-24 h-24 rounded-xs mx-auto"
                />
              </a>
            )}
            <p className="text-[10px] text-slate-500 mt-1 font-sans font-medium text-center">
              Click QR or scan with phone to track status
            </p>
          </div>

          <div className="border-t border-dashed border-slate-400 pt-2 text-[10px] text-slate-600 font-sans leading-normal">
            <p className="font-medium text-slate-800">Instructions:</p>
            <p>1. Proceed to Triage Desk for initial vitals check.</p>
            <p>2. Scan the QR code or use the mobile status link to track your turn.</p>
            <p>3. Keep this slip with you at every station.</p>
          </div>
        </div>

        {/* On-screen push notification opt-in bar - Excluded from print */}
        <div className="no-print px-5 py-3 bg-emerald-50 border-t border-emerald-200/70 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BellRing className="w-4 h-4 text-emerald-700 shrink-0" />
            <span className="text-[11px] font-semibold text-emerald-950 truncate">
              {pushStatus === 'armed'
                ? `Push alerts armed for ${patient.token_number}`
                : 'Get a push alert when the nurse calls you'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleEnablePushForToken}
            disabled={pushStatus === 'subscribing'}
            className={`px-2.5 py-1.5 text-[11px] font-bold rounded-lg flex items-center gap-1 shrink-0 transition-colors cursor-pointer ${
              pushStatus === 'armed'
                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                : 'bg-slate-900 text-white hover:bg-slate-800'
            }`}
          >
            <Bell className="w-3 h-3" />
            <span>
              {pushStatus === 'subscribing'
                ? 'Enabling...'
                : pushStatus === 'armed'
                ? 'Armed'
                : 'Enable Push'}
            </span>
          </button>
        </div>

        {/* On-screen modal footer actions - Excluded from print */}
        <div className="no-print px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <a
            href={trackerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-semibold text-slate-700 hover:text-slate-950 flex items-center gap-1 transition-colors"
          >
            <span>Open Tracker</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              Done
            </button>
            <button
              onClick={handlePrint}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Receipt
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
