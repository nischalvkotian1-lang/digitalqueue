import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { GAS_WEBHOOK_URL, sendEmailNotification } from '../services/emailService';
import { CampAnalytics, StaffUser } from '../types/queue';
import {
  Check,
  X,
  Download,
  Sparkles,
  Trash2,
  Building,
  BarChart3,
  UserCheck,
  Mail,
  Shield,
  Send
} from 'lucide-react';

interface AdminDashboardProps {
  currentUser: StaffUser;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ currentUser }) => {
  const [analytics, setAnalytics] = useState<CampAnalytics | null>(null);
  const [pendingStaff, setPendingStaff] = useState<StaffUser[]>([]);
  const [approvedStaff, setApprovedStaff] = useState<StaffUser[]>([]);
  const [recentEmails, setRecentEmails] = useState<Array<{ id: number; to_email: string; subject: string; created_at: number }>>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [actionMsg, setActionMsg] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const loadAll = async () => {
    setIsLoading(true);
    try {
      const [stats, staffData] = await Promise.all([
        api.getAnalytics(),
        api.getAdminStaff()
      ]);
      setAnalytics(stats);
      setPendingStaff(staffData.pending);
      setApprovedStaff(staffData.approved);
      setRecentEmails(staffData.emails);
    } catch (err) {
      console.error('Failed to load admin dashboard data', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    const unsubscribe = api.subscribe((msg) => {
      if (
        msg.type === 'QUEUE_UPDATED' ||
        msg.type === 'STAFF_UPDATED' ||
        msg.type === 'DOCTOR_OCCUPANCY_UPDATED' ||
        msg.type === 'INIT'
      ) {
        loadAll();
      }
    });
    return () => unsubscribe();
  }, []);

  const flashMsg = (msg: string) => {
    setActionMsg(msg);
    setTimeout(() => setActionMsg(''), 4000);
  };

  const handleApprove = async (staff: StaffUser) => {
    try {
      await api.approveStaff(staff.id);
      flashMsg(`Approved ${staff.name} (${staff.role}) — login access granted.`);
      loadAll();
    } catch (err: any) {
      flashMsg(err.message || 'Approval failed');
    }
  };

  const handleReject = async (staff: StaffUser) => {
    try {
      await api.rejectStaff(staff.id);
      flashMsg(`Declined registration request from ${staff.name}.`);
      loadAll();
    } catch (err: any) {
      flashMsg(err.message || 'Rejection failed');
    }
  };

  const handleSeedData = async () => {
    setIsLoading(true);
    try {
      await api.seedCamp();
      flashMsg('Demo patient cohort generated across stations.');
      loadAll();
    } catch (err: any) {
      flashMsg(err.message || 'Failed to seed cohort');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetCamp = async () => {
    setIsLoading(true);
    setConfirmReset(false);
    try {
      await api.resetCamp();
      flashMsg('Queue cleared for a fresh camp day.');
      loadAll();
    } catch (err: any) {
      flashMsg(err.message || 'Reset failed');
    } finally {
      setIsLoading(false);
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    try {
      await api.downloadExport(format);
      flashMsg(`Exported camp records as ${format.toUpperCase()}.`);
    } catch (err: any) {
      flashMsg(err.message || 'Export failed');
    }
  };

  const handleTestWebhook = async () => {
    await sendEmailNotification(
      currentUser.email,
      'AegisField DQMS Webhook Test Notification',
      `<div style="font-family: Arial, sans-serif; color: #0f172a;"><h3>Email Webhook Connected</h3><p>This is a live test notification sent from the AegisField DQMS Admin Dashboard.</p></div>`
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      {/* Header & System Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Software Officer Console · Signed in as {currentUser.name} ({currentUser.email})
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Administrator Dashboard
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {actionMsg && (
            <span className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
              {actionMsg}
            </span>
          )}

          <button
            onClick={() => handleExport('csv')}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={() => handleExport('json')}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>

          <button
            onClick={handleSeedData}
            disabled={isLoading}
            className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>Seed Demo Cohort</span>
          </button>

          {!confirmReset ? (
            <button
              onClick={() => setConfirmReset(true)}
              disabled={isLoading}
              className="px-3 py-2 text-xs font-semibold text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Reset Camp Queue"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Reset Queue</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5 bg-red-50 border border-red-200 px-2.5 py-1 rounded-lg">
              <span className="text-xs font-semibold text-red-800">Clear all tokens?</span>
              <button
                onClick={handleResetCamp}
                className="px-2 py-1 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded cursor-pointer"
              >
                Confirm
              </button>
              <button
                onClick={() => setConfirmReset(false)}
                className="px-2 py-1 text-xs font-medium text-slate-700 hover:bg-white rounded cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Hospital Overview KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <span className="text-xs font-medium text-slate-500">Total In-Patients</span>
          <div className="text-3xl font-extrabold font-mono text-slate-950 mt-1 tabular-nums">
            {analytics?.in_patients ?? 0}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {analytics?.currently_waiting ?? 0} waiting · {analytics?.in_service ?? 0} in consultation
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <span className="text-xs font-medium text-slate-500">Out-Patients / Discharged</span>
          <div className="text-3xl font-extrabold font-mono text-emerald-700 mt-1 tabular-nums">
            {analytics?.out_patients ?? 0}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Out of {analytics?.total_registered ?? 0} registered today
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <span className="text-xs font-medium text-slate-500">Active Doctors</span>
          <div className="text-3xl font-extrabold font-mono text-slate-950 mt-1 tabular-nums">
            {analytics?.active_doctors ?? 0}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {pendingStaff.length} pending staff approval(s)
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <span className="text-xs font-medium text-slate-500">Average Wait Time</span>
          <div className="text-3xl font-extrabold font-mono text-amber-700 mt-1 tabular-nums">
            {analytics?.avg_wait_time_minutes ?? 0}m
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Intake to doctor consultation
          </p>
        </div>
      </div>

      {/* Staff Approval Center */}
      <div className="bg-white rounded-xl border border-slate-200 p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-100 mb-4">
          <div className="flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-slate-900" />
            <h2 className="text-base font-bold text-slate-900">Pending Staff Approvals</h2>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {pendingStaff.length} Pending · Notifications routed to {currentUser.email}
          </span>
        </div>

        {pendingStaff.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            No pending Doctor or Nurse registrations right now. New staff sign-ups will appear here immediately.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {pendingStaff.map((staff) => (
              <div
                key={staff.id}
                className="py-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-bold text-slate-950">{staff.name}</span>
                    <span className="text-slate-300">·</span>
                    <span className="font-semibold text-amber-700">{staff.role}</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-600">{staff.specialty}</span>
                  </div>
                  <div className="text-xs text-slate-500 font-mono flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>{staff.email}</span>
                    <span>·</span>
                    <span className="tabular-nums">{staff.phone}</span>
                    <span>·</span>
                    <span className="font-sans">
                      Requested {new Date(staff.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => handleApprove(staff)}
                    className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Approve</span>
                  </button>
                  <button
                    onClick={() => handleReject(staff)}
                    className="px-3.5 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Active Approved Staff Directory & Recent Verification Dispatch */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6 pt-5 border-t border-slate-100">
          <div>
            <h3 className="text-xs font-bold text-slate-700 mb-3 flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-emerald-600" />
              <span>Approved Clinical Roster ({approvedStaff.length})</span>
            </h3>
            <div className="space-y-2 text-xs">
              {approvedStaff.map((s) => (
                <div key={s.id} className="flex items-center justify-between py-1.5 border-b border-slate-50 last:border-none">
                  <div>
                    <span className="font-semibold text-slate-900">{s.name}</span>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="text-slate-600">{s.role} ({s.specialty})</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">{s.email}</span>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3 className="text-xs font-bold text-slate-700 mb-3 flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-slate-600" />
              <span>Verification Email Log ({recentEmails.length})</span>
            </h3>
            {recentEmails.length === 0 ? (
              <p className="text-xs text-slate-400">No verification emails dispatched yet.</p>
            ) : (
              <div className="space-y-2 text-xs max-h-36 overflow-y-auto pr-1">
                {recentEmails.map((em) => (
                  <div key={em.id} className="py-1.5 border-b border-slate-50 last:border-none">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-800 truncate max-w-[260px]">{em.subject}</span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {new Date(em.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 font-mono">To: {em.to_email}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Live Google Apps Script Email Webhook Endpoint */}
        <div className="mt-5 pt-4 border-t border-slate-100 flex flex-col md:flex-row md:items-center md:justify-between gap-3 bg-slate-50 rounded-xl px-4 py-3 border border-slate-200/70">
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-slate-700">
              Active Email Webhook (Google Apps Script)
            </p>
            <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5" title={GAS_WEBHOOK_URL}>
              {GAS_WEBHOOK_URL}
            </p>
          </div>
          <button
            type="button"
            onClick={handleTestWebhook}
            className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5 text-emerald-600" />
            <span>Send Test Email</span>
          </button>
        </div>
      </div>

      {/* Bottleneck Charts & Specialty Caseload */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-6">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
            <div className="flex items-center gap-2">
              <Building className="w-4 h-4 text-slate-700" />
              <h2 className="text-base font-semibold text-slate-900">Station Stage Bottlenecks</h2>
            </div>
            <span className="text-xs text-slate-500">Live load distribution</span>
          </div>

          <div className="space-y-4">
            {analytics?.station_stats && analytics.station_stats.length > 0 ? (
              analytics.station_stats.map((st, i) => {
                const total = analytics.total_registered || 1;
                const pct = Math.round((st.waiting / total) * 100);
                return (
                  <div key={i} className="space-y-1.5 text-xs">
                    <div className="flex justify-between items-center font-medium">
                      <span className="text-slate-800 font-semibold">{st.station}</span>
                      <div className="flex items-center gap-2 font-mono tabular-nums">
                        <span className="text-amber-700 font-bold">{st.waiting} waiting</span>
                        <span className="text-slate-300">·</span>
                        <span className="text-emerald-700">{st.served} served</span>
                      </div>
                    </div>
                    <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                      <div
                        className="bg-amber-500 h-full transition-all"
                        style={{ width: `${Math.min(100, Math.max(st.waiting > 0 ? 6 : 0, pct))}%` }}
                      />
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="py-8 text-center text-xs text-slate-400">
                No queue activity recorded yet. Seed demo cohort or register a patient to see live flow.
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-slate-700" />
              <h2 className="text-base font-semibold text-slate-900">Specialty Caseload</h2>
            </div>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {analytics?.department_stats?.length || 0} Specialties
            </span>
          </div>

          <div className="space-y-3">
            {analytics?.department_stats && analytics.department_stats.length > 0 ? (
              analytics.department_stats.map((dept, i) => (
                <div key={i} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-50 last:border-none">
                  <span className="font-medium text-slate-800">{dept.department}</span>
                  <div className="flex items-center gap-2 font-mono tabular-nums">
                    <span className="font-bold text-slate-900">{dept.total} total</span>
                    <span className="text-slate-400">({dept.waiting} waiting)</span>
                  </div>
                </div>
              ))
            ) : (
              <div className="py-8 text-center text-xs text-slate-400">
                No patient admissions yet
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
