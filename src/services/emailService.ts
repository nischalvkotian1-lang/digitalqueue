import { Patient, StaffRole } from '../types/queue';

export const GAS_WEBHOOK_URL =
  'https://script.google.com/macros/s/AKfycbxM3yBeFSntWnlAjIazb6qzwcgyyz_Tu-82GQ7_sB3FqSJbi3Y2dNp7ykQloVicXKofpw/exec';

export const ADMIN_NOTIFICATION_EMAIL = 'nischalvkotian1@gmail.com';

export interface EmailToastEvent {
  id: number;
  message: string;
  recipient: string;
  status: 'sent' | 'offline';
}

type EmailToastListener = (event: EmailToastEvent) => void;
const toastListeners = new Set<EmailToastListener>();

export function subscribeEmailToasts(listener: EmailToastListener): () => void {
  toastListeners.add(listener);
  return () => {
    toastListeners.delete(listener);
  };
}

function emitEmailToast(recipient: string, status: 'sent' | 'offline') {
  const event: EmailToastEvent = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    recipient,
    status,
    message:
      status === 'sent'
        ? `Email notification sent to ${recipient}`
        : `Offline mode: email to ${recipient} could not be reached`
  };
  for (const listener of toastListeners) {
    try {
      listener(event);
    } catch {}
  }
}

export function escapeHtml(input: string | number | null | undefined): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTrackerUrl(tokenNumber: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/#tracker?token=${encodeURIComponent(tokenNumber)}`;
}

/**
 * Reusable Google Apps Script Web App email dispatcher.
 * Uses text/plain + no-cors to avoid CORS preflight failures against GAS Web Apps,
 * and gracefully handles offline/network errors without blocking queue state transitions.
 */
export async function sendEmailNotification(
  to: string,
  subject: string,
  htmlBody: string
): Promise<boolean> {
  const recipient = String(to || '').trim();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return false;
  }

  try {
    await fetch(GAS_WEBHOOK_URL, {
      method: 'POST',
      mode: 'no-cors',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify({
        to: recipient,
        subject,
        body: htmlBody
      })
    });
    emitEmailToast(recipient, 'sent');
    return true;
  } catch (err) {
    console.warn('[EmailService] Email dispatch skipped (offline/network error):', err);
    emitEmailToast(recipient, 'offline');
    return false;
  }
}

// 1. Triggered on Patient Registration (Token Generation)
export async function sendTokenGeneratedEmail(patient: Patient): Promise<boolean> {
  if (!patient.email) return false;
  const trackerUrl = getTrackerUrl(patient.token_number);
  const subject = `Health Camp Token Generated: ${patient.token_number}`;
  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a;">
      <h2 style="margin-bottom: 8px; color: #0f172a;">Your Health Camp Queue Token is Ready</h2>
      <p>Hello <strong>${escapeHtml(patient.name)}</strong>,</p>
      <p>You have been checked in at the Aegis Community Health Camp. Here are your live queue details:</p>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0; background: #f8fafc; border: 1px solid #e2e8f0;">
        <tr><td style="padding: 8px 12px; color: #475569;">Token Number</td><td style="padding: 8px 12px; font-weight: bold; font-size: 18px;">${escapeHtml(patient.token_number)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #475569;">Target Specialty</td><td style="padding: 8px 12px; font-weight: bold;">${escapeHtml(patient.department)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #475569;">Initial Station</td><td style="padding: 8px 12px; font-weight: bold; color: #047857;">Triage Desk</td></tr>
        <tr><td style="padding: 8px 12px; color: #475569;">Priority Level</td><td style="padding: 8px 12px;">${escapeHtml(patient.priority)}</td></tr>
      </table>
      <p>Track your live queue position and enable instant turn alerts using the link below:</p>
      <p style="margin: 18px 0;">
        <a href="${escapeHtml(trackerUrl)}" style="display: inline-block; background: #0f172a; color: #ffffff; padding: 10px 18px; text-decoration: none; border-radius: 8px; font-weight: bold;">
          Open Live Queue Tracker
        </a>
      </p>
      <p style="font-size: 12px; color: #64748b;">Direct link: <a href="${escapeHtml(trackerUrl)}">${escapeHtml(trackerUrl)}</a></p>
    </div>
  `.trim();

  return sendEmailNotification(patient.email, subject, htmlBody);
}

// 2. Triggered on Nurse Approval / Call ("Approve & Notify Next")
export async function sendNurseTurnApprovedEmail(patient: Patient, stationRoom?: string): Promise<boolean> {
  if (!patient.email) return false;
  const trackerUrl = getTrackerUrl(patient.token_number);
  const destination = stationRoom || `${patient.department} Consultation Area`;
  const subject = `Action Required: Your Turn is Next (Token ${patient.token_number})`;
  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a;">
      <h2 style="margin-bottom: 8px; color: #047857;">Action Required: Your Turn is Next!</h2>
      <p>Hello <strong>${escapeHtml(patient.name)}</strong> (Token <strong>${escapeHtml(patient.token_number)}</strong>),</p>
      <p>The triage nurse has approved your turn. Please proceed immediately to <strong>${escapeHtml(destination)}</strong> and keep your token slip ready.</p>
      <p style="margin: 18px 0;">
        <a href="${escapeHtml(trackerUrl)}" style="display: inline-block; background: #047857; color: #ffffff; padding: 10px 18px; text-decoration: none; border-radius: 8px; font-weight: bold;">
          View Live Turn Status
        </a>
      </p>
    </div>
  `.trim();

  return sendEmailNotification(patient.email, subject, htmlBody);
}

// 3. Triggered on Doctor Call ("Call Next Patient")
export async function sendDoctorCallEmail(
  patient: Patient,
  doctorName: string,
  doctorSpecialty: string,
  roomLabel?: string | null
): Promise<boolean> {
  if (!patient.email) return false;
  const room = roomLabel || 'Consultation Room';
  const subject = `Doctor Ready: Please Enter Consultation Room (Token ${patient.token_number})`;
  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a;">
      <h2 style="margin-bottom: 8px; color: #0369a1;">Doctor Ready — Please Enter Now</h2>
      <p>Hello <strong>${escapeHtml(patient.name)}</strong> (Token <strong>${escapeHtml(patient.token_number)}</strong>),</p>
      <p><strong>${escapeHtml(doctorName)}</strong> (${escapeHtml(doctorSpecialty)}) is calling you into <strong>${escapeHtml(room)}</strong> now. Please enter the consultation room immediately.</p>
    </div>
  `.trim();

  return sendEmailNotification(patient.email, subject, htmlBody);
}

// 4. Triggered on Staff Registration (Doctor / Nurse Sign-Up)
export async function sendStaffRegistrationEmail(applicant: {
  name: string;
  role: StaffRole;
  specialty: string;
  email: string;
}): Promise<boolean> {
  const roleLabel = applicant.role === 'DOCTOR' ? 'Doctor' : 'Nurse';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const adminUrl = `${origin}/#admin`;
  const subject = `New Staff Registration Pending Approval: ${applicant.name} (${roleLabel})`;
  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a;">
      <h2 style="margin-bottom: 8px; color: #0f172a;">New Staff Account Pending Approval</h2>
      <p>Hello Nischal,</p>
      <p>A new staff member has registered and is awaiting your verification in the AegisField DQMS Admin Dashboard:</p>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0; background: #f8fafc; border: 1px solid #e2e8f0;">
        <tr><td style="padding: 8px 12px; color: #475569;">Applicant Name</td><td style="padding: 8px 12px; font-weight: bold;">${escapeHtml(applicant.name)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #475569;">Role</td><td style="padding: 8px 12px; font-weight: bold;">${escapeHtml(roleLabel)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #475569;">Specialty / Dept</td><td style="padding: 8px 12px;">${escapeHtml(applicant.specialty)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #475569;">Email Address</td><td style="padding: 8px 12px;">${escapeHtml(applicant.email)}</td></tr>
      </table>
      <p>Please log in to the Admin Dashboard to review and approve or decline this account:</p>
      <p style="margin: 18px 0;">
        <a href="${escapeHtml(adminUrl)}" style="display: inline-block; background: #0f172a; color: #ffffff; padding: 10px 18px; text-decoration: none; border-radius: 8px; font-weight: bold;">
          Open Admin Approval Center
        </a>
      </p>
    </div>
  `.trim();

  return sendEmailNotification(ADMIN_NOTIFICATION_EMAIL, subject, htmlBody);
}
