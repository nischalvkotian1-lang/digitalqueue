import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import Database from 'better-sqlite3';
import { WebSocketServer, WebSocket } from 'ws';
import * as webpushModule from 'web-push';
import { fileURLToPath } from 'url';

const webpush = (webpushModule as any).default ?? webpushModule;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
const app = express();
const server = http.createServer(app);

app.use(express.json());

// Initialize SQLite database
const dataDir = path.resolve(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}
const dbPath = path.resolve(dataDir, 'camp_queue.db');
const db = new Database(dbPath);

// Enable WAL mode for high concurrent performance on local LAN
db.pragma('journal_mode = WAL');

// ======================== PASSWORD HASHING HELPERS ========================

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

// ======================== DATABASE SCHEMA & MIGRATIONS ========================

db.exec(`
  CREATE TABLE IF NOT EXISTS camp_meta (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    title TEXT NOT NULL,
    location TEXT NOT NULL,
    date TEXT NOT NULL,
    announcement TEXT,
    emergency_note TEXT
  );

  CREATE TABLE IF NOT EXISTS stations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    station_type TEXT NOT NULL,
    department TEXT NOT NULL,
    counter_label TEXT NOT NULL,
    operator_name TEXT,
    is_active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS staff_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('ADMIN', 'DOCTOR', 'NURSE')),
    specialty TEXT NOT NULL DEFAULT 'General Medicine',
    email TEXT UNIQUE NOT NULL,
    phone TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
    availability TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (availability IN ('AVAILABLE', 'WITH_PATIENT', 'ON_BREAK')),
    room_label TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS email_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    to_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    staff_user_id INTEGER,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS patients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_number TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    age INTEGER NOT NULL,
    gender TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    department TEXT NOT NULL,
    priority TEXT NOT NULL,
    chief_complaint TEXT,
    current_station TEXT NOT NULL,
    current_counter TEXT,
    status TEXT NOT NULL,
    notified INTEGER NOT NULL DEFAULT 0,
    notified_at INTEGER,
    notified_by TEXT,
    created_at INTEGER NOT NULL,
    queued_at INTEGER NOT NULL,
    called_at INTEGER,
    service_started_at INTEGER,
    completed_at INTEGER
  );

  CREATE INDEX IF NOT EXISTS idx_patients_station_status 
  ON patients(current_station, status, priority, queued_at);

  CREATE TABLE IF NOT EXISTS vitals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL UNIQUE,
    bp_systolic INTEGER,
    bp_diastolic INTEGER,
    pulse INTEGER,
    temperature REAL,
    spo2 INTEGER,
    blood_sugar INTEGER,
    weight REAL,
    notes TEXT,
    recorded_at INTEGER NOT NULL,
    FOREIGN KEY(patient_id) REFERENCES patients(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS clinical_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    station TEXT NOT NULL,
    notes TEXT,
    diagnosis TEXT,
    prescriptions TEXT,
    lab_tests TEXT,
    doctor_name TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY(patient_id) REFERENCES patients(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER,
    token_number TEXT NOT NULL,
    action TEXT NOT NULL,
    station TEXT NOT NULL,
    counter TEXT NOT NULL,
    details TEXT,
    timestamp INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS push_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    public_key TEXT NOT NULL,
    private_key TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    token_number TEXT NOT NULL,
    endpoint TEXT UNIQUE NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY(patient_id) REFERENCES patients(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_push_subs_patient ON push_subscriptions(patient_id);
`);

// Safe migrations for existing SQLite databases created before notification columns
const patientColumns = db.prepare(`PRAGMA table_info(patients)`).all() as Array<{ name: string }>;
const patientColSet = new Set(patientColumns.map(c => c.name));
if (!patientColSet.has('notified')) {
  db.exec(`ALTER TABLE patients ADD COLUMN notified INTEGER NOT NULL DEFAULT 0`);
}
if (!patientColSet.has('notified_at')) {
  db.exec(`ALTER TABLE patients ADD COLUMN notified_at INTEGER`);
}
if (!patientColSet.has('notified_by')) {
  db.exec(`ALTER TABLE patients ADD COLUMN notified_by TEXT`);
}
if (!patientColSet.has('doctor_id')) {
  db.exec(`ALTER TABLE patients ADD COLUMN doctor_id INTEGER`);
}
if (!patientColSet.has('email')) {
  db.exec(`ALTER TABLE patients ADD COLUMN email TEXT`);
}

// Seed default camp meta if missing
const metaCount = db.prepare('SELECT COUNT(*) as count FROM camp_meta').get() as { count: number };
if (metaCount.count === 0) {
  db.prepare(`
    INSERT INTO camp_meta (id, title, location, date, announcement, emergency_note)
    VALUES (1, ?, ?, ?, ?, ?)
  `).run(
    'Aegis Community Health Camp',
    'Sector 4 Field Center & Mobile Unit',
    new Date().toISOString().split('T')[0],
    'Welcome to AegisField Camp. Scan your receipt QR code to track your live queue status.',
    'Urgent emergency cases please report directly to Triage Station 1'
  );
}

// Seed default stations if missing
const stationCount = db.prepare('SELECT COUNT(*) as count FROM stations').get() as { count: number };
if (stationCount.count === 0) {
  const defaultStations = [
    { id: 'tri-1', name: 'Triage Desk 1', station_type: 'TRIAGE', department: 'All', counter_label: 'Desk A', operator_name: 'Nurse Priya', is_active: 1 },
    { id: 'tri-2', name: 'Triage Desk 2', station_type: 'TRIAGE', department: 'All', counter_label: 'Desk B', operator_name: 'Nurse Joseph', is_active: 1 },
    { id: 'doc-gen1', name: 'General Medicine 1', station_type: 'CONSULTATION', department: 'General Medicine', counter_label: 'Room 1', operator_name: 'Dr. Ramesh Kumar', is_active: 1 },
    { id: 'doc-gen2', name: 'General Medicine 2', station_type: 'CONSULTATION', department: 'General Medicine', counter_label: 'Room 2', operator_name: 'Dr. Sunita Sen', is_active: 1 },
    { id: 'doc-eye', name: 'Eye Clinic', station_type: 'CONSULTATION', department: 'Ophthalmology', counter_label: 'Room 3', operator_name: 'Dr. Anand Verma', is_active: 1 },
    { id: 'doc-ped', name: 'Pediatric Care', station_type: 'CONSULTATION', department: 'Pediatrics', counter_label: 'Room 4', operator_name: 'Dr. Anita Roy', is_active: 1 },
    { id: 'doc-gyn', name: 'Maternal & Women Health', station_type: 'CONSULTATION', department: 'Gynecology', counter_label: 'Room 5', operator_name: 'Dr. Fatima Khan', is_active: 1 },
    { id: 'doc-den', name: 'Dental Care', station_type: 'CONSULTATION', department: 'Dental', counter_label: 'Room 6', operator_name: 'Dr. George Philip', is_active: 1 },
    { id: 'lab-1', name: 'Diagnostic Testing Lab', station_type: 'LAB', department: 'All', counter_label: 'Lab Desk 1', operator_name: 'Tech Alok', is_active: 1 },
    { id: 'pharm-1', name: 'Dispensary & Pharmacy', station_type: 'PHARMACY', department: 'All', counter_label: 'Pharmacy Counter 1', operator_name: 'Pharm. Meena', is_active: 1 }
  ];

  const insertStation = db.prepare(`
    INSERT INTO stations (id, name, station_type, department, counter_label, operator_name, is_active)
    VALUES (@id, @name, @station_type, @department, @counter_label, @operator_name, @is_active)
  `);
  for (const st of defaultStations) {
    insertStation.run(st);
  }
}

// Seed sole pre-configured primary Administrator + 1 pre-approved demo Doctor + 1 pre-approved demo Nurse
const ADMIN_EMAIL = 'nischalvkotian1@gmail.com';
const ADMIN_PHONE = '9019516060';
const ADMIN_NAME = 'Nischal';
const DEFAULT_PASS = (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim()) || 'dqms123';

function seedStaffUsers() {
  const now = Date.now();
  const existingAdmin = db.prepare(`SELECT id FROM staff_users WHERE role = 'ADMIN'`).get();
  if (!existingAdmin) {
    db.prepare(`
      INSERT INTO staff_users (name, role, specialty, email, phone, password_hash, status, availability, room_label, created_at)
      VALUES (?, 'ADMIN', 'Chief Software Officer', ?, ?, ?, 'APPROVED', 'AVAILABLE', 'Command Desk', ?)
    `).run(ADMIN_NAME, ADMIN_EMAIL, ADMIN_PHONE, hashPassword(DEFAULT_PASS), now);
  }

  const existingDoctor = db.prepare(`SELECT id FROM staff_users WHERE email = ?`).get('doctor@aegis.camp');
  if (!existingDoctor) {
    db.prepare(`
      INSERT INTO staff_users (name, role, specialty, email, phone, password_hash, status, availability, room_label, created_at)
      VALUES (?, 'DOCTOR', 'General Medicine', ?, ?, ?, 'APPROVED', 'AVAILABLE', 'Room 1', ?)
    `).run('Dr. Ramesh Kumar', 'doctor@aegis.camp', '9876500001', hashPassword('dqms123'), now);
  }

  const existingNurse = db.prepare(`SELECT id FROM staff_users WHERE email = ?`).get('nurse@aegis.camp');
  if (!existingNurse) {
    db.prepare(`
      INSERT INTO staff_users (name, role, specialty, email, phone, password_hash, status, availability, room_label, created_at)
      VALUES (?, 'NURSE', 'Triage & Flow Control', ?, ?, ?, 'APPROVED', 'AVAILABLE', 'Triage Desk A', ?)
    `).run('Nurse Priya', 'nurse@aegis.camp', '9876500002', hashPassword('dqms123'), now);
  }
}

seedStaffUsers();

// ======================== WEB PUSH (VAPID) SETUP ========================

function initVapidKeys(): { publicKey: string; privateKey: string } {
  const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPub && envPriv) {
    return { publicKey: envPub, privateKey: envPriv };
  }
  const existing = db.prepare('SELECT public_key, private_key FROM push_config WHERE id = 1').get() as
    | { public_key: string; private_key: string }
    | undefined;
  if (existing) {
    return { publicKey: existing.public_key, privateKey: existing.private_key };
  }
  const generated = webpush.generateVAPIDKeys();
  db.prepare('INSERT INTO push_config (id, public_key, private_key) VALUES (1, ?, ?)').run(
    generated.publicKey,
    generated.privateKey
  );
  return generated;
}

const vapidKeys = initVapidKeys();
webpush.setVapidDetails(`mailto:${ADMIN_EMAIL}`, vapidKeys.publicKey, vapidKeys.privateKey);

function isValidPushEndpoint(endpoint: string): boolean {
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '::1' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function sendTargetedPushToPatient(
  patientId: number,
  tokenNumber: string,
  payload: { title: string; body: string; url?: string }
): Promise<{ attempted: number; delivered: number }> {
  const subs = db
    .prepare('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE patient_id = ?')
    .all(patientId) as Array<{ id: number; endpoint: string; p256dh: string; auth: string }>;

  if (subs.length === 0) {
    return { attempted: 0, delivered: 0 };
  }

  let delivered = 0;
  const serialized = JSON.stringify({
    title: payload.title,
    body: payload.body,
    token: tokenNumber,
    url: payload.url || `/#tracker?token=${encodeURIComponent(tokenNumber)}`
  });

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth }
          },
          serialized,
          { TTL: 300, urgency: 'high' }
        );
        delivered += 1;
      } catch (err: any) {
        const statusCode = err?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
        } else {
          console.warn(`[WebPush] Push delivery skipped for ${tokenNumber}:`, err?.message || err);
        }
      }
    })
  );

  return { attempted: subs.length, delivered };
}

// ======================== IN-MEMORY SESSION STORE ========================

interface SessionRecord {
  userId: number;
  role: 'ADMIN' | 'DOCTOR' | 'NURSE';
  createdAt: number;
}

const activeSessions = new Map<string, SessionRecord>();

interface AuthenticatedRequest extends Request {
  staffUser?: any;
  sessionToken?: string;
}

function getBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

function sanitizeStaffUser(row: any) {
  if (!row) return null;
  const { password_hash, ...safe } = row;
  return safe;
}

function requireRole(...allowedRoles: Array<'ADMIN' | 'DOCTOR' | 'NURSE'>) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const token = getBearerToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const session = activeSessions.get(token);
    if (!session) {
      return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    }
    const user = db.prepare('SELECT * FROM staff_users WHERE id = ?').get(session.userId) as any;
    if (!user || user.status !== 'APPROVED') {
      activeSessions.delete(token);
      return res.status(403).json({ error: 'Account is not approved for access' });
    }
    if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
      return res.status(403).json({ error: 'Insufficient role permissions' });
    }
    req.staffUser = sanitizeStaffUser(user);
    req.sessionToken = token;
    next();
  };
}

// ======================== WEBSOCKET SERVER ========================

const wss = new WebSocketServer({ server });

function broadcast(type: string, data?: any) {
  const payload = JSON.stringify({ type, data, timestamp: Date.now() });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(payload);
      } catch (err) {
        console.error('WS broadcast error', err);
      }
    }
  }
}

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'CONNECTED', timestamp: Date.now() }));
});

// ======================== HELPERS ========================

function logAudit(patientId: number, tokenNumber: string, action: string, station: string, counter: string, details?: string) {
  db.prepare(`
    INSERT INTO audit_log (patient_id, token_number, action, station, counter, details, timestamp)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(patientId, tokenNumber, action, station, counter, details || '', Date.now());
}

function getPrefixForDepartment(dept: string): string {
  switch (dept) {
    case 'General Medicine': return 'GEN';
    case 'Ophthalmology': return 'EYE';
    case 'Pediatrics': return 'PED';
    case 'Gynecology': return 'GYN';
    case 'Dental': return 'DEN';
    case 'Cardiology': return 'CRD';
    case 'Orthopedics': return 'ORT';
    default: return 'GEN';
  }
}

function getLocalIps(): string[] {
  const interfaces = os.networkInterfaces();
  const addresses: string[] = [];
  for (const name of Object.keys(interfaces)) {
    for (const net of interfaces[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        addresses.push(net.address);
      }
    }
  }
  if (addresses.length === 0) {
    addresses.push('127.0.0.1');
  }
  return addresses;
}

const PRIORITY_ORDER_SQL = `
  CASE priority
    WHEN 'URGENT' THEN 1
    WHEN 'ELDERLY' THEN 2
    WHEN 'PREGNANT' THEN 3
    WHEN 'PEDIATRIC' THEN 4
    ELSE 5
  END
`;

function formatPatientRow(r: any) {
  if (!r) return null;
  return {
    ...r,
    notified: Boolean(r.notified),
    vitals: (r.bp_systolic || r.pulse || r.temperature || r.spo2 || r.blood_sugar || r.weight) ? {
      bp_systolic: r.bp_systolic ?? null,
      bp_diastolic: r.bp_diastolic ?? null,
      pulse: r.pulse ?? null,
      temperature: r.temperature ?? null,
      spo2: r.spo2 ?? null,
      blood_sugar: r.blood_sugar ?? null,
      weight: r.weight ?? null,
      notes: r.vitals_notes ?? null
    } : null
  };
}

function getDoctorOccupancyList() {
  const doctors = db.prepare(`
    SELECT id, name, specialty, room_label, availability
    FROM staff_users
    WHERE role = 'DOCTOR' AND status = 'APPROVED'
    ORDER BY id ASC
  `).all() as any[];

  const activePatients = db.prepare(`
    SELECT id, token_number, name, current_counter, doctor_id
    FROM patients
    WHERE current_station = 'CONSULTATION' AND status IN ('CALLED', 'IN_SERVICE')
  `).all() as any[];

  return doctors.map((doc, idx) => {
    const roomLabel = doc.room_label || `Room ${idx + 1}`;
    const active = activePatients.find(
      p => p.doctor_id === doc.id || (p.current_counter && p.current_counter === roomLabel)
    );
    const derivedAvailability = active
      ? 'WITH_PATIENT'
      : (doc.availability === 'ON_BREAK' ? 'ON_BREAK' : 'AVAILABLE');

    return {
      id: doc.id,
      name: doc.name,
      specialty: doc.specialty,
      room_label: roomLabel,
      availability: derivedAvailability,
      current_token: active ? active.token_number : null,
      current_patient_name: active ? active.name : null
    };
  });
}

// ======================== PUBLIC SYSTEM & AUTH ROUTES ========================

app.get('/api/status', (_req, res) => {
  const ips = getLocalIps();
  res.json({
    status: 'ONLINE',
    mode: 'LOCAL_FIRST_LAN',
    port: PORT,
    ips,
    localUrls: ips.map(ip => `http://${ip}:${PORT}`),
    dbPath,
    connectedClients: wss.clients.size,
    timestamp: Date.now()
  });
});

app.get('/api/meta', (_req, res) => {
  const meta = db.prepare('SELECT * FROM camp_meta WHERE id = 1').get();
  res.json(meta);
});

app.post('/api/meta', requireRole('ADMIN'), (req, res) => {
  const { title, location, date, announcement, emergency_note } = req.body;
  db.prepare(`
    UPDATE camp_meta 
    SET title = COALESCE(?, title),
        location = COALESCE(?, location),
        date = COALESCE(?, date),
        announcement = COALESCE(?, announcement),
        emergency_note = COALESCE(?, emergency_note)
    WHERE id = 1
  `).run(title, location, date, announcement, emergency_note);

  const updated = db.prepare('SELECT * FROM camp_meta WHERE id = 1').get();
  broadcast('META_UPDATED', updated);
  res.json(updated);
});

// Staff Login (Admin, Doctor, Nurse)
app.post('/api/auth/login', (req, res) => {
  const { identifier, password, role } = req.body || {};
  if (!identifier || !password) {
    return res.status(400).json({ error: 'Email/phone and password are required' });
  }

  const normalizedId = String(identifier).trim().toLowerCase();
  const normalizedPhone = String(identifier).trim();

  const user = db.prepare(`
    SELECT * FROM staff_users
    WHERE lower(email) = ? OR phone = ?
    LIMIT 1
  `).get(normalizedId, normalizedPhone) as any;

  if (!user || !verifyPassword(String(password), user.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials. Please verify your email/phone and password.' });
  }

  if (role && user.role !== role) {
    return res.status(403).json({
      error: `This account is registered as ${user.role}. Please sign in through the ${user.role} portal.`
    });
  }

  if (user.status === 'PENDING_APPROVAL') {
    return res.status(403).json({
      error: 'Your account is pending Administrator approval. Verification email was sent to nischalvkotian1@gmail.com.'
    });
  }

  if (user.status === 'REJECTED') {
    return res.status(403).json({
      error: 'Your staff registration request was declined by the Administrator.'
    });
  }

  const sessionToken = crypto.randomBytes(32).toString('hex');
  activeSessions.set(sessionToken, {
    userId: user.id,
    role: user.role,
    createdAt: Date.now()
  });

  res.json({
    token: sessionToken,
    user: sanitizeStaffUser(user)
  });
});

// Staff Registration (Strictly DOCTOR or NURSE only — Admin sign-ups blocked)
app.post('/api/auth/register', (req, res) => {
  const { name, role, specialty, email, phone, password } = req.body || {};

  if (!name || !role || !email || !phone || !password) {
    return res.status(400).json({ error: 'All fields (Name, Role, Email, Phone, Password) are required.' });
  }

  const normalizedRole = String(role).toUpperCase();
  if (normalizedRole !== 'DOCTOR' && normalizedRole !== 'NURSE') {
    return res.status(403).json({ error: 'Public registration is only permitted for Doctor and Nurse accounts.' });
  }

  if (String(password).length < 5) {
    return res.status(400).json({ error: 'Password must be at least 5 characters long.' });
  }

  const cleanEmail = String(email).trim().toLowerCase();
  const cleanPhone = String(phone).trim();
  const cleanName = String(name).trim();
  const cleanSpecialty = String(specialty || (normalizedRole === 'DOCTOR' ? 'General Medicine' : 'Triage & Flow Control')).trim();

  const duplicate = db.prepare(`
    SELECT id FROM staff_users WHERE lower(email) = ? OR phone = ?
  `).get(cleanEmail, cleanPhone);

  if (duplicate) {
    return res.status(409).json({ error: 'An account with this email or phone number already exists.' });
  }

  const now = Date.now();
  const doctorCount = (db.prepare(`SELECT COUNT(*) as c FROM staff_users WHERE role = 'DOCTOR'`).get() as { c: number }).c;
  const nurseCount = (db.prepare(`SELECT COUNT(*) as c FROM staff_users WHERE role = 'NURSE'`).get() as { c: number }).c;
  const roomLabel = normalizedRole === 'DOCTOR'
    ? `Room ${doctorCount + 1}`
    : `Triage Desk ${String.fromCharCode(65 + (nurseCount % 26))}`;

  const result = db.prepare(`
    INSERT INTO staff_users (name, role, specialty, email, phone, password_hash, status, availability, room_label, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'PENDING_APPROVAL', 'AVAILABLE', ?, ?)
  `).run(cleanName, normalizedRole, cleanSpecialty, cleanEmail, cleanPhone, hashPassword(String(password)), roomLabel, now);

  const staffId = Number(result.lastInsertRowid);

  // Dispatch formatted simulated verification email to Sole Admin
  const emailSubject = `[AegisField DQMS] Staff Approval Required: ${cleanName} (${normalizedRole})`;
  const emailBody = `Hello Nischal,\n\nA new ${normalizedRole} registration requires your verification:\n- Name: ${cleanName}\n- Role: ${normalizedRole}\n- Specialty/Dept: ${cleanSpecialty}\n- Email: ${cleanEmail}\n- Phone: ${cleanPhone}\n\nPlease review and Approve/Reject inside the Admin Dashboard.`;

  db.prepare(`
    INSERT INTO email_notifications (to_email, subject, body, staff_user_id, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(ADMIN_EMAIL, emailSubject, emailBody, staffId, now);

  console.log(`\n📧 [VERIFICATION EMAIL DISPATCHED] To: ${ADMIN_EMAIL} | Subject: ${emailSubject}`);

  const createdUser = sanitizeStaffUser(db.prepare('SELECT * FROM staff_users WHERE id = ?').get(staffId));
  broadcast('STAFF_UPDATED', { action: 'REGISTERED', staff: createdUser });

  res.status(201).json({
    user: createdUser,
    admin_email: ADMIN_EMAIL,
    message: `Verification email dispatched to Admin (${ADMIN_EMAIL})`
  });
});

app.post('/api/auth/logout', (req, res) => {
  const token = getBearerToken(req);
  if (token) {
    activeSessions.delete(token);
  }
  res.json({ success: true });
});

app.get('/api/auth/me', requireRole(), (req: AuthenticatedRequest, res) => {
  res.json({ user: req.staffUser });
});

// ======================== ADMIN ROUTES ========================

app.get('/api/admin/staff', requireRole('ADMIN'), (_req, res) => {
  const rows = db.prepare(`
    SELECT id, name, role, specialty, email, phone, status, availability, room_label, created_at
    FROM staff_users
    WHERE role != 'ADMIN'
    ORDER BY CASE status WHEN 'PENDING_APPROVAL' THEN 1 WHEN 'APPROVED' THEN 2 ELSE 3 END, created_at DESC
  `).all();

  const emails = db.prepare(`
    SELECT * FROM email_notifications ORDER BY created_at DESC LIMIT 20
  `).all();

  res.json({
    pending: rows.filter((r: any) => r.status === 'PENDING_APPROVAL'),
    approved: rows.filter((r: any) => r.status === 'APPROVED'),
    rejected: rows.filter((r: any) => r.status === 'REJECTED'),
    emails
  });
});

app.post('/api/admin/staff/:id/approve', requireRole('ADMIN'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) return res.status(400).json({ error: 'Invalid staff ID' });
  const target = db.prepare(`SELECT * FROM staff_users WHERE id = ? AND role != 'ADMIN'`).get(id) as any;
  if (!target) return res.status(404).json({ error: 'Staff member not found' });

  db.prepare(`UPDATE staff_users SET status = 'APPROVED' WHERE id = ?`).run(id);
  const updated = sanitizeStaffUser(db.prepare('SELECT * FROM staff_users WHERE id = ?').get(id));

  broadcast('STAFF_UPDATED', { action: 'APPROVED', staff: updated });
  broadcast('DOCTOR_OCCUPANCY_UPDATED');
  res.json({ success: true, user: updated });
});

app.post('/api/admin/staff/:id/reject', requireRole('ADMIN'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) return res.status(400).json({ error: 'Invalid staff ID' });
  const target = db.prepare(`SELECT * FROM staff_users WHERE id = ? AND role != 'ADMIN'`).get(id) as any;
  if (!target) return res.status(404).json({ error: 'Staff member not found' });

  db.prepare(`UPDATE staff_users SET status = 'REJECTED' WHERE id = ?`).run(id);
  const updated = sanitizeStaffUser(db.prepare('SELECT * FROM staff_users WHERE id = ?').get(id));

  broadcast('STAFF_UPDATED', { action: 'REJECTED', staff: updated });
  broadcast('DOCTOR_OCCUPANCY_UPDATED');
  res.json({ success: true, user: updated });
});

// ======================== NURSE ROUTES ========================

app.get('/api/nurse/overview', requireRole('NURSE', 'ADMIN'), (_req, res) => {
  const allRows = db.prepare(`
    SELECT p.*,
      v.bp_systolic, v.bp_diastolic, v.pulse, v.temperature, v.spo2, v.blood_sugar, v.weight, v.notes as vitals_notes,
      (SELECT COUNT(*) FROM push_subscriptions ps WHERE ps.patient_id = p.id) as push_sub_count
    FROM patients p
    LEFT JOIN vitals v ON v.patient_id = p.id
    ORDER BY p.notified DESC, ${PRIORITY_ORDER_SQL} ASC, p.queued_at ASC
  `).all() as any[];

  const formatted = allRows.map((r) => ({
    ...formatPatientRow(r),
    push_subscribed: Boolean(r.push_sub_count && r.push_sub_count > 0)
  }));
  const inPatients = formatted.filter(p => p.status === 'WAITING' || p.status === 'CALLED' || p.status === 'IN_SERVICE');
  const outPatients = formatted
    .filter(p => p.status === 'COMPLETED' || p.status === 'CANCELLED' || p.status === 'NO_SHOW')
    .sort((a, b) => (b.completed_at || b.queued_at) - (a.completed_at || a.queued_at));

  // Next waiting candidates (patients waiting in TRIAGE or CONSULTATION)
  const waitingQueue = inPatients
    .filter(p => p.status === 'WAITING' && (p.current_station === 'TRIAGE' || p.current_station === 'CONSULTATION'))
    .sort((a, b) => {
      const rank = (pr: string) => pr === 'URGENT' ? 1 : pr === 'ELDERLY' ? 2 : pr === 'PREGNANT' ? 3 : pr === 'PEDIATRIC' ? 4 : 5;
      if (rank(a.priority) !== rank(b.priority)) return rank(a.priority) - rank(b.priority);
      return a.queued_at - b.queued_at;
    });

  res.json({
    in_patients: inPatients,
    out_patients: outPatients,
    waiting_queue: waitingQueue,
    next_waiting_patient: waitingQueue.find(p => !p.notified) || waitingQueue[0] || null,
    doctor_occupancy: getDoctorOccupancyList()
  });
});

// Nurse clicks "Approve & Notify Next" (or notifies a specific patient)
app.post('/api/nurse/notify-next', requireRole('NURSE', 'ADMIN'), async (req: AuthenticatedRequest, res) => {
  const { patient_id } = req.body || {};
  let patient: any = null;

  if (patient_id) {
    patient = db.prepare(`SELECT * FROM patients WHERE id = ? AND status = 'WAITING'`).get(patient_id);
  } else {
    patient = db.prepare(`
      SELECT * FROM patients
      WHERE status = 'WAITING' AND current_station IN ('TRIAGE', 'CONSULTATION')
      ORDER BY notified ASC, ${PRIORITY_ORDER_SQL} ASC, queued_at ASC
      LIMIT 1
    `).get();
  }

  if (!patient) {
    return res.status(404).json({ error: 'No waiting patient found to notify' });
  }

  const now = Date.now();
  const nurseName = req.staffUser?.name || 'Triage Nurse';

  // Move patient from TRIAGE -> CONSULTATION if still in TRIAGE, and mark notified = 1
  const nextStation = patient.current_station === 'TRIAGE' ? 'CONSULTATION' : patient.current_station;

  db.prepare(`
    UPDATE patients
    SET current_station = ?,
        notified = 1,
        notified_at = ?,
        notified_by = ?
    WHERE id = ?
  `).run(nextStation, now, nurseName, patient.id);

  logAudit(
    patient.id,
    patient.token_number,
    'NURSE_APPROVED_NOTIFIED',
    nextStation,
    req.staffUser?.room_label || 'Nurse Station',
    `Approved & notified by ${nurseName} for consultation`
  );

  const updated = formatPatientRow(db.prepare('SELECT * FROM patients WHERE id = ?').get(patient.id));
  const alertMessage = `${nurseName} approved your turn (${updated.token_number}). Please proceed to ${updated.department} consultation.`;

  // 1. Send targeted Web Push notification strictly to THIS particular patient's subscribed device(s)
  const push_delivery = await sendTargetedPushToPatient(updated.id, updated.token_number, {
    title: `It's Your Turn! · Token ${updated.token_number}`,
    body: alertMessage,
    url: `/#tracker?token=${encodeURIComponent(updated.token_number)}`
  });

  // 2. Broadcast targeted WebSocket turn event for instant live-tab push + chime + banner
  broadcast('TURN_NOTIFIED', {
    patient: updated,
    patient_id: updated.id,
    token_number: updated.token_number,
    notified_by: nurseName,
    message: alertMessage
  });
  broadcast('QUEUE_UPDATED', { patient: updated });

  res.json({ success: true, patient: updated, push_delivery });
});

// Nurse records/updates vitals for a patient
app.post('/api/nurse/vitals', requireRole('NURSE', 'DOCTOR', 'ADMIN'), (req: AuthenticatedRequest, res) => {
  const { patient_id, vitals_data } = req.body || {};
  if (!patient_id || !vitals_data) {
    return res.status(400).json({ error: 'patient_id and vitals_data are required' });
  }
  const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(patient_id) as any;
  if (!patient) return res.status(404).json({ error: 'Patient not found' });

  const now = Date.now();
  db.prepare(`
    INSERT INTO vitals (
      patient_id, bp_systolic, bp_diastolic, pulse, temperature, spo2, blood_sugar, weight, notes, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(patient_id) DO UPDATE SET
      bp_systolic = excluded.bp_systolic,
      bp_diastolic = excluded.bp_diastolic,
      pulse = excluded.pulse,
      temperature = excluded.temperature,
      spo2 = excluded.spo2,
      blood_sugar = excluded.blood_sugar,
      weight = excluded.weight,
      notes = excluded.notes,
      recorded_at = excluded.recorded_at
  `).run(
    patient.id,
    vitals_data.bp_systolic || null,
    vitals_data.bp_diastolic || null,
    vitals_data.pulse || null,
    vitals_data.temperature || null,
    vitals_data.spo2 || null,
    vitals_data.blood_sugar || null,
    vitals_data.weight || null,
    vitals_data.notes || null,
    now
  );

  logAudit(patient.id, patient.token_number, 'VITALS_RECORDED', patient.current_station, req.staffUser?.room_label || 'Triage Desk', `Vitals updated by ${req.staffUser?.name || 'Nurse'}`);
  broadcast('QUEUE_UPDATED');
  res.json({ success: true });
});

// ======================== DOCTOR ROUTES ========================

app.get('/api/doctor/workspace', requireRole('DOCTOR', 'ADMIN'), (req: AuthenticatedRequest, res) => {
  const doctor = req.staffUser;
  const filterSpecialty = (req.query.specialty as string | undefined) || 'ALL';
  const roomLabel = doctor.room_label || 'Room 1';

  // Active patient assigned to this doctor
  const activeRow = db.prepare(`
    SELECT p.*,
      v.bp_systolic, v.bp_diastolic, v.pulse, v.temperature, v.spo2, v.blood_sugar, v.weight, v.notes as vitals_notes
    FROM patients p
    LEFT JOIN vitals v ON v.patient_id = p.id
    WHERE p.status IN ('CALLED', 'IN_SERVICE')
      AND p.current_station = 'CONSULTATION'
      AND (p.doctor_id = ? OR p.current_counter = ?)
    ORDER BY p.called_at DESC
    LIMIT 1
  `).get(doctor.id, roomLabel);

  // Waiting patients ready for consultation (prioritize nurse-notified patients first!)
  let queueSql = `
    SELECT p.*,
      v.bp_systolic, v.bp_diastolic, v.pulse, v.temperature, v.spo2, v.blood_sugar, v.weight, v.notes as vitals_notes
    FROM patients p
    LEFT JOIN vitals v ON v.patient_id = p.id
    WHERE p.status = 'WAITING' AND p.current_station IN ('CONSULTATION', 'TRIAGE')
  `;
  const params: any[] = [];
  if (filterSpecialty && filterSpecialty !== 'ALL') {
    queueSql += ` AND p.department = ?`;
    params.push(filterSpecialty);
  }
  queueSql += ` ORDER BY p.notified DESC, CASE p.current_station WHEN 'CONSULTATION' THEN 1 ELSE 2 END, ${PRIORITY_ORDER_SQL} ASC, p.queued_at ASC`;

  const waitingRows = db.prepare(queueSql).all(...params);
  const completedToday = (db.prepare(`SELECT COUNT(*) as c FROM patients WHERE status = 'COMPLETED'`).get() as { c: number }).c;

  // Refresh doctor availability from DB
  const freshDoc = db.prepare('SELECT availability, room_label FROM staff_users WHERE id = ?').get(doctor.id) as any;
  const activePatient = formatPatientRow(activeRow);

  res.json({
    doctor: {
      ...doctor,
      room_label: freshDoc?.room_label || roomLabel,
      availability: activePatient ? 'WITH_PATIENT' : (freshDoc?.availability || 'AVAILABLE')
    },
    active_patient: activePatient,
    waiting_queue: waitingRows.map(formatPatientRow),
    completed_today: completedToday
  });
});

app.post('/api/doctor/availability', requireRole('DOCTOR', 'ADMIN'), (req: AuthenticatedRequest, res) => {
  const { availability } = req.body || {};
  if (!['AVAILABLE', 'ON_BREAK'].includes(availability)) {
    return res.status(400).json({ error: 'Availability must be AVAILABLE or ON_BREAK' });
  }
  db.prepare(`UPDATE staff_users SET availability = ? WHERE id = ?`).run(availability, req.staffUser.id);
  broadcast('DOCTOR_OCCUPANCY_UPDATED');
  res.json({ success: true, availability });
});

app.post('/api/doctor/call-next', requireRole('DOCTOR', 'ADMIN'), async (req: AuthenticatedRequest, res) => {
  const doctor = req.staffUser;
  const { specific_patient_id, specialty } = req.body || {};
  const roomLabel = doctor.room_label || 'Room 1';

  // Ensure doctor doesn't already have an active patient
  const existingActive = db.prepare(`
    SELECT id, token_number FROM patients
    WHERE status IN ('CALLED', 'IN_SERVICE') AND current_station = 'CONSULTATION' AND (doctor_id = ? OR current_counter = ?)
    LIMIT 1
  `).get(doctor.id, roomLabel) as any;

  if (existingActive) {
    return res.status(409).json({ error: `Finish or forward active token ${existingActive.token_number} before calling the next patient.` });
  }

  let patient: any = null;
  if (specific_patient_id) {
    patient = db.prepare(`
      SELECT * FROM patients WHERE id = ? AND status IN ('WAITING', 'NO_SHOW')
    `).get(specific_patient_id);
  } else {
    let sql = `
      SELECT * FROM patients
      WHERE status = 'WAITING' AND current_station IN ('CONSULTATION', 'TRIAGE')
    `;
    const params: any[] = [];
    if (specialty && specialty !== 'ALL') {
      sql += ` AND department = ?`;
      params.push(specialty);
    }
    sql += ` ORDER BY notified DESC, CASE current_station WHEN 'CONSULTATION' THEN 1 ELSE 2 END, ${PRIORITY_ORDER_SQL} ASC, queued_at ASC LIMIT 1`;
    patient = db.prepare(sql).get(...params);
  }

  if (!patient) {
    return res.status(404).json({ error: 'No waiting patients available in the queue.' });
  }

  const now = Date.now();
  const callTx = db.transaction(() => {
    db.prepare(`
      UPDATE patients
      SET current_station = 'CONSULTATION',
          current_counter = ?,
          doctor_id = ?,
          status = 'IN_SERVICE',
          notified = 1,
          notified_at = COALESCE(notified_at, ?),
          called_at = COALESCE(called_at, ?),
          service_started_at = ?
      WHERE id = ?
    `).run(roomLabel, doctor.id, now, now, now, patient.id);

    db.prepare(`UPDATE staff_users SET availability = 'WITH_PATIENT' WHERE id = ?`).run(doctor.id);
    logAudit(patient.id, patient.token_number, 'CONSULTATION_STARTED', 'CONSULTATION', roomLabel, `Called into consultation by ${doctor.name}`);
  });

  callTx();

  const updated = formatPatientRow(db.prepare(`
    SELECT p.*,
      v.bp_systolic, v.bp_diastolic, v.pulse, v.temperature, v.spo2, v.blood_sugar, v.weight, v.notes as vitals_notes
    FROM patients p
    LEFT JOIN vitals v ON v.patient_id = p.id
    WHERE p.id = ?
  `).get(patient.id));

  await sendTargetedPushToPatient(updated.id, updated.token_number, {
    title: `Doctor Ready · Token ${updated.token_number}`,
    body: `${doctor.name} (${doctor.specialty}) is calling you into ${roomLabel}. Please enter now.`,
    url: `/#tracker?token=${encodeURIComponent(updated.token_number)}`
  });

  broadcast('PATIENT_CALLED', { patient: updated, counter_label: roomLabel, doctor_name: doctor.name });
  broadcast('QUEUE_UPDATED', { patient: updated });
  broadcast('DOCTOR_OCCUPANCY_UPDATED');

  res.json(updated);
});

app.post('/api/doctor/disposition', requireRole('DOCTOR', 'ADMIN'), (req: AuthenticatedRequest, res) => {
  const doctor = req.staffUser;
  const {
    patient_id,
    action, // 'PHARMACY' | 'LAB' | 'DISCHARGED' | 'NO_SHOW'
    clinical_notes,
    diagnosis,
    prescriptions,
    lab_tests
  } = req.body || {};

  if (!patient_id || !['PHARMACY', 'LAB', 'DISCHARGED', 'NO_SHOW'].includes(action)) {
    return res.status(400).json({ error: 'Valid patient_id and disposition action are required.' });
  }

  const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(patient_id) as any;
  if (!patient) return res.status(404).json({ error: 'Patient not found' });

  const now = Date.now();
  const roomLabel = doctor.room_label || 'Room 1';

  const tx = db.transaction(() => {
    if (clinical_notes || diagnosis || (prescriptions && prescriptions.length > 0) || (lab_tests && lab_tests.length > 0)) {
      db.prepare(`
        INSERT INTO clinical_notes (
          patient_id, station, notes, diagnosis, prescriptions, lab_tests, doctor_name, created_at
        ) VALUES (?, 'CONSULTATION', ?, ?, ?, ?, ?, ?)
      `).run(
        patient.id,
        clinical_notes || null,
        diagnosis || null,
        prescriptions ? JSON.stringify(prescriptions) : null,
        lab_tests ? JSON.stringify(lab_tests) : null,
        doctor.name,
        now
      );
    }

    if (action === 'DISCHARGED') {
      db.prepare(`
        UPDATE patients
        SET current_station = 'DISCHARGED',
            status = 'COMPLETED',
            current_counter = NULL,
            doctor_id = NULL,
            completed_at = ?
        WHERE id = ?
      `).run(now, patient.id);
      logAudit(patient.id, patient.token_number, 'DISCHARGED', 'CONSULTATION', roomLabel, `Discharged by ${doctor.name}`);
    } else if (action === 'NO_SHOW') {
      db.prepare(`
        UPDATE patients
        SET status = 'NO_SHOW',
            current_counter = NULL,
            doctor_id = NULL
        WHERE id = ?
      `).run(patient.id);
      logAudit(patient.id, patient.token_number, 'NO_SHOW', 'CONSULTATION', roomLabel, `Marked no-show by ${doctor.name}`);
    } else {
      db.prepare(`
        UPDATE patients
        SET current_station = ?,
            status = 'WAITING',
            current_counter = NULL,
            doctor_id = NULL,
            notified = 0,
            queued_at = ?
        WHERE id = ?
      `).run(action, now, patient.id);
      logAudit(patient.id, patient.token_number, 'FORWARDED', 'CONSULTATION', roomLabel, `Sent to ${action} by ${doctor.name}`);
    }

    db.prepare(`UPDATE staff_users SET availability = 'AVAILABLE' WHERE id = ?`).run(doctor.id);
  });

  tx();

  const updated = formatPatientRow(db.prepare('SELECT * FROM patients WHERE id = ?').get(patient.id));
  broadcast('QUEUE_UPDATED', { patient: updated });
  broadcast('DOCTOR_OCCUPANCY_UPDATED');

  res.json({ success: true, patient: updated });
});

// ======================== PUBLIC PATIENT & PUSH ROUTES ========================

app.get('/api/push/vapid-public-key', (_req, res) => {
  res.json({ publicKey: vapidKeys.publicKey });
});

app.post('/api/push/subscribe', (req, res) => {
  const { token_number, subscription } = req.body || {};
  const cleanToken = String(token_number || '').trim();
  const endpoint = String(subscription?.endpoint || '').trim();
  const p256dh = String(subscription?.keys?.p256dh || '').trim();
  const auth = String(subscription?.keys?.auth || '').trim();

  if (!cleanToken || !endpoint || !p256dh || !auth) {
    return res.status(400).json({ error: 'Valid token_number and push subscription keys are required.' });
  }

  if (!isValidPushEndpoint(endpoint)) {
    return res.status(400).json({ error: 'Invalid push subscription endpoint.' });
  }

  const patient = db
    .prepare('SELECT id, token_number FROM patients WHERE upper(token_number) = upper(?) ORDER BY id DESC LIMIT 1')
    .get(cleanToken) as { id: number; token_number: string } | undefined;

  if (!patient) {
    return res.status(404).json({ error: 'Patient token not found.' });
  }

  const now = Date.now();
  db.prepare(`
    INSERT INTO push_subscriptions (patient_id, token_number, endpoint, p256dh, auth, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET
      patient_id = excluded.patient_id,
      token_number = excluded.token_number,
      p256dh = excluded.p256dh,
      auth = excluded.auth,
      created_at = excluded.created_at
  `).run(patient.id, patient.token_number, endpoint, p256dh, auth, now);

  broadcast('QUEUE_UPDATED');
  res.status(201).json({ success: true, token_number: patient.token_number });
});

app.post('/api/patients/register', (req, res) => {
  const { name, age, gender, email, department, priority, chief_complaint } = req.body || {};

  if (!name || !age || !email || !department) {
    return res.status(400).json({ error: 'Name, age, email address, and specialty are required' });
  }

  const cleanEmail = String(email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please provide a valid email address' });
  }

  const parsedAge = parseInt(String(age), 10);
  if (isNaN(parsedAge) || parsedAge <= 0 || parsedAge > 125) {
    return res.status(400).json({ error: 'Please provide a valid age between 1 and 125' });
  }

  const prefix = getPrefixForDepartment(String(department));
  const existingTokens = db.prepare(`
    SELECT token_number FROM patients WHERE token_number LIKE ?
  `).all(`${prefix}-%`) as Array<{ token_number: string }>;

  let maxSeq = 100;
  for (const row of existingTokens) {
    const parts = row.token_number.split('-');
    if (parts.length === 2) {
      const seq = parseInt(parts[1], 10);
      if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
    }
  }

  const token_number = `${prefix}-${maxSeq + 1}`;
  const now = Date.now();

  const result = db.prepare(`
    INSERT INTO patients (
      token_number, name, age, gender, email, department, priority, chief_complaint,
      current_station, current_counter, status, notified, created_at, queued_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'TRIAGE', NULL, 'WAITING', 0, ?, ?)
  `).run(
    token_number,
    String(name).trim(),
    parsedAge,
    ['M', 'F', 'O'].includes(gender) ? gender : 'O',
    cleanEmail,
    String(department),
    ['NORMAL', 'URGENT', 'ELDERLY', 'PREGNANT', 'PEDIATRIC'].includes(priority) ? priority : 'NORMAL',
    chief_complaint ? String(chief_complaint).trim() : null,
    now,
    now
  );

  const patientId = Number(result.lastInsertRowid);
  logAudit(patientId, token_number, 'REGISTERED', 'REGISTRATION', 'Self / Desk', `Registered for ${department} (${cleanEmail})`);

  const patient = formatPatientRow(db.prepare('SELECT * FROM patients WHERE id = ?').get(patientId));

  broadcast('QUEUE_UPDATED', { patient, station: 'TRIAGE' });
  res.status(201).json(patient);
});

// Returning Patient Login / Lookup by Token Number or Email Address
app.post('/api/patients/lookup', (req, res) => {
  const { identifier } = req.body || {};
  const q = String(identifier || '').trim();
  if (!q) {
    return res.status(400).json({ error: 'Enter your Token Number (e.g. GEN-101) or Email Address.' });
  }

  const exactToken = db.prepare(`
    SELECT * FROM patients WHERE upper(token_number) = upper(?) ORDER BY id DESC LIMIT 1
  `).get(q);

  if (exactToken) {
    return res.json({ patient: formatPatientRow(exactToken) });
  }

  const byEmail = db.prepare(`
    SELECT * FROM patients WHERE lower(email) = lower(?) ORDER BY created_at DESC LIMIT 1
  `).get(q);

  if (byEmail) {
    return res.json({ patient: formatPatientRow(byEmail) });
  }

  return res.status(404).json({ error: 'No active token found matching that Token Number or Email Address.' });
});

// Get Queue (public read for tracker position calculation)
app.get('/api/queue', (req, res) => {
  const station = req.query.station as string | undefined;
  const dept = req.query.department as string | undefined;

  let query = `
    SELECT p.*,
      v.bp_systolic, v.bp_diastolic, v.pulse, v.temperature, v.spo2, v.blood_sugar, v.weight, v.notes as vitals_notes
    FROM patients p
    LEFT JOIN vitals v ON v.patient_id = p.id
    WHERE p.status IN ('WAITING', 'CALLED', 'IN_SERVICE')
  `;
  const params: any[] = [];

  if (station && station !== 'ALL') {
    query += ' AND p.current_station = ?';
    params.push(station);
  }

  if (dept && dept !== 'All') {
    query += ` AND (p.department = ? OR p.current_station IN ('TRIAGE', 'LAB', 'PHARMACY'))`;
    params.push(dept);
  }

  query += ` ORDER BY p.notified DESC, ${PRIORITY_ORDER_SQL} ASC, p.queued_at ASC`;

  const rows = db.prepare(query).all(...params) as any[];
  res.json(rows.map(formatPatientRow));
});

// Patient Detail & Journey Trail
app.get('/api/patients/:id', (req, res) => {
  const patientId = parseInt(req.params.id, 10);
  if (isNaN(patientId)) return res.status(400).json({ error: 'Invalid patient ID' });
  const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(patientId) as any;
  if (!patient) return res.status(404).json({ error: 'Patient not found' });

  const vitals = db.prepare('SELECT * FROM vitals WHERE patient_id = ?').get(patientId);
  const records = db.prepare('SELECT * FROM clinical_notes WHERE patient_id = ? ORDER BY created_at ASC').all(patientId) as any[];
  const audit = db.prepare('SELECT * FROM audit_log WHERE patient_id = ? ORDER BY timestamp ASC').all(patientId);

  const formattedRecords = records.map(rec => ({
    ...rec,
    prescriptions: rec.prescriptions ? JSON.parse(rec.prescriptions) : [],
    lab_tests: rec.lab_tests ? JSON.parse(rec.lab_tests) : []
  }));

  res.json({
    ...patient,
    notified: Boolean(patient.notified),
    vitals: vitals || null,
    records: formattedRecords,
    audit
  });
});

// Search Patients (for Tracker)
app.get('/api/patients-search', (req, res) => {
  const q = (req.query.q as string || '').trim();
  if (!q) return res.json([]);

  const results = db.prepare(`
    SELECT p.*, v.bp_systolic, v.bp_diastolic, v.pulse, v.temperature
    FROM patients p
    LEFT JOIN vitals v ON v.patient_id = p.id
    WHERE upper(p.token_number) LIKE upper(?) OR lower(p.name) LIKE lower(?) OR lower(p.email) LIKE lower(?)
    ORDER BY p.id DESC
    LIMIT 20
  `).all(`%${q}%`, `%${q}%`, `%${q}%`);

  res.json(results.map(formatPatientRow));
});

// ======================== ADMIN ANALYTICS, SEED, RESET & EXPORT ========================

app.get('/api/analytics', requireRole('ADMIN'), (_req, res) => {
  const counts = db.prepare(`
    SELECT 
      COUNT(*) as total_registered,
      SUM(CASE WHEN status IN ('WAITING', 'CALLED', 'IN_SERVICE') THEN 1 ELSE 0 END) as in_patients,
      SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) as out_patients,
      SUM(CASE WHEN status = 'WAITING' THEN 1 ELSE 0 END) as currently_waiting,
      SUM(CASE WHEN status IN ('CALLED', 'IN_SERVICE') THEN 1 ELSE 0 END) as in_service,
      SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) as completed,
      SUM(CASE WHEN status = 'NO_SHOW' THEN 1 ELSE 0 END) as no_show,
      SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) as cancelled
    FROM patients
  `).get() as any;

  const activeDoctors = (db.prepare(`
    SELECT COUNT(*) as c FROM staff_users WHERE role = 'DOCTOR' AND status = 'APPROVED' AND availability != 'ON_BREAK'
  `).get() as { c: number }).c;

  const pendingApprovals = (db.prepare(`
    SELECT COUNT(*) as c FROM staff_users WHERE status = 'PENDING_APPROVAL'
  `).get() as { c: number }).c;

  const waitAvg = db.prepare(`
    SELECT AVG(called_at - queued_at) as avg_wait_ms
    FROM patients
    WHERE called_at IS NOT NULL AND called_at > queued_at
  `).get() as { avg_wait_ms: number | null };

  const avgWaitMin = waitAvg.avg_wait_ms ? Math.round(waitAvg.avg_wait_ms / 60000) : 8;

  const stationStats = db.prepare(`
    SELECT 
      current_station as station,
      SUM(CASE WHEN status = 'WAITING' THEN 1 ELSE 0 END) as waiting,
      SUM(CASE WHEN status IN ('COMPLETED', 'IN_SERVICE') THEN 1 ELSE 0 END) as served
    FROM patients
    GROUP BY current_station
  `).all() as any[];

  const deptStats = db.prepare(`
    SELECT 
      department,
      COUNT(*) as total,
      SUM(CASE WHEN status = 'WAITING' THEN 1 ELSE 0 END) as waiting,
      SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) as completed
    FROM patients
    GROUP BY department
    ORDER BY total DESC
  `).all() as any[];

  const hourly = db.prepare(`
    SELECT 
      strftime('%H:00', datetime(created_at / 1000, 'unixepoch', 'localtime')) as hour,
      COUNT(*) as registered,
      SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) as completed
    FROM patients
    GROUP BY hour
    ORDER BY hour ASC
  `).all() as any[];

  res.json({
    total_registered: counts.total_registered || 0,
    in_patients: counts.in_patients || 0,
    out_patients: counts.out_patients || 0,
    currently_waiting: counts.currently_waiting || 0,
    in_service: counts.in_service || 0,
    completed: counts.completed || 0,
    no_show: counts.no_show || 0,
    cancelled: counts.cancelled || 0,
    active_doctors: activeDoctors,
    pending_staff_approvals: pendingApprovals,
    avg_wait_time_minutes: avgWaitMin,
    avg_service_time_minutes: 12,
    station_stats: stationStats,
    department_stats: deptStats,
    hourly_throughput: hourly
  });
});

app.post('/api/camp/seed', requireRole('ADMIN'), (_req, res) => {
  const seedTx = db.transaction(() => {
    const now = Date.now();
    const samplePatients = [
      { name: 'Kavita Sharma', age: 68, gender: 'F', email: 'kavita.sharma@example.com', dept: 'General Medicine', priority: 'ELDERLY', comp: 'Chronic joint pain, hypertension review', station: 'CONSULTATION', status: 'WAITING', counter: null, notified: 1, offset: -45 },
      { name: 'Aarav Patel', age: 4, gender: 'M', email: 'aarav.parent@example.com', dept: 'Pediatrics', priority: 'PEDIATRIC', comp: 'High fever for 2 days, persistent cough', station: 'CONSULTATION', status: 'WAITING', counter: null, notified: 0, offset: -35 },
      { name: 'Ananya Deshmukh', age: 26, gender: 'F', email: 'ananya.deshmukh@example.com', dept: 'Gynecology', priority: 'PREGNANT', comp: '2nd trimester routine antenatal checkup', station: 'TRIAGE', status: 'WAITING', counter: null, notified: 0, offset: -25 },
      { name: 'Rameshwar Lal', age: 72, gender: 'M', email: 'rameshwar.lal@example.com', dept: 'Ophthalmology', priority: 'ELDERLY', comp: 'Cataract assessment, blurred vision', station: 'CONSULTATION', status: 'WAITING', counter: null, notified: 0, offset: -20 },
      { name: 'Vikramaditya Rao', age: 45, gender: 'M', email: 'vikram.rao@example.com', dept: 'General Medicine', priority: 'URGENT', comp: 'Severe chest tightness, sweating, dizziness', station: 'TRIAGE', status: 'WAITING', counter: null, notified: 0, offset: -10 },
      { name: 'Sunita Mehra', age: 34, gender: 'F', email: 'sunita.mehra@example.com', dept: 'Dental', priority: 'NORMAL', comp: 'Severe molar toothache with swelling', station: 'TRIAGE', status: 'WAITING', counter: null, notified: 0, offset: -18 },
      { name: 'Mohammed Farooq', age: 52, gender: 'M', email: 'm.farooq@example.com', dept: 'General Medicine', priority: 'NORMAL', comp: 'Routine diabetes blood sugar monitoring', station: 'LAB', status: 'WAITING', counter: null, notified: 0, offset: -50 },
      { name: 'Pooja Bhatt', age: 29, gender: 'F', email: 'pooja.bhatt@example.com', dept: 'General Medicine', priority: 'NORMAL', comp: 'Prescription refill for thyroid medication', station: 'PHARMACY', status: 'WAITING', counter: null, notified: 0, offset: -60 },
      { name: 'Harish Chandra', age: 58, gender: 'M', email: 'harish.chandra@example.com', dept: 'General Medicine', priority: 'NORMAL', comp: 'General wellness check', station: 'DISCHARGED', status: 'COMPLETED', counter: null, notified: 1, offset: -90 }
    ];

    for (const sp of samplePatients) {
      const prefix = getPrefixForDepartment(sp.dept);
      const existing = db.prepare(`SELECT token_number FROM patients WHERE token_number LIKE ?`).all(`${prefix}-%`) as Array<{ token_number: string }>;
      let maxSeq = 100;
      for (const row of existing) {
        const seq = parseInt(row.token_number.split('-')[1], 10);
        if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
      }
      const token = `${prefix}-${maxSeq + 1}`;
      const createdTime = now + (sp.offset * 60000);
      const queuedTime = createdTime + 60000;
      const calledTime = sp.status === 'COMPLETED' ? queuedTime + 300000 : null;
      const startedTime = sp.status === 'COMPLETED' ? queuedTime + 360000 : null;
      const completedTime = sp.status === 'COMPLETED' ? queuedTime + 1200000 : null;

      const pRes = db.prepare(`
        INSERT INTO patients (
          token_number, name, age, gender, email, department, priority, chief_complaint,
          current_station, current_counter, status, notified, notified_at, created_at, queued_at, called_at, service_started_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        token, sp.name, sp.age, sp.gender, sp.email, sp.dept, sp.priority, sp.comp,
        sp.station, sp.counter, sp.status, sp.notified, sp.notified ? now - 60000 : null,
        createdTime, queuedTime, calledTime, startedTime, completedTime
      );

      const pId = Number(pRes.lastInsertRowid);
      if (sp.age > 20) {
        db.prepare(`
          INSERT INTO vitals (patient_id, bp_systolic, bp_diastolic, pulse, temperature, spo2, blood_sugar, weight, notes, recorded_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          pId,
          120 + Math.floor(Math.random() * 25),
          80 + Math.floor(Math.random() * 12),
          72 + Math.floor(Math.random() * 15),
          Number((98.4 + Math.random() * 0.8).toFixed(1)),
          97 + Math.floor(Math.random() * 3),
          110 + Math.floor(Math.random() * 40),
          55 + Math.floor(Math.random() * 25),
          'Vitals recorded at triage intake',
          createdTime + 120000
        );
      }

      db.prepare(`
        INSERT INTO audit_log (patient_id, token_number, action, station, counter, details, timestamp)
        VALUES (?, ?, 'REGISTERED', 'REGISTRATION', 'Desk', 'Camp admission', ?)
      `).run(pId, token, createdTime);
    }
  });

  seedTx();
  broadcast('QUEUE_UPDATED');
  broadcast('DOCTOR_OCCUPANCY_UPDATED');
  res.json({ success: true, message: 'Sample camp cohort generated successfully' });
});

app.post('/api/camp/reset', requireRole('ADMIN'), (_req, res) => {
  const resetTx = db.transaction(() => {
    db.prepare('DELETE FROM push_subscriptions').run();
    db.prepare('DELETE FROM audit_log').run();
    db.prepare('DELETE FROM clinical_notes').run();
    db.prepare('DELETE FROM vitals').run();
    db.prepare('DELETE FROM patients').run();
    db.prepare(`UPDATE staff_users SET availability = 'AVAILABLE' WHERE role = 'DOCTOR'`).run();
  });
  resetTx();
  broadcast('QUEUE_UPDATED');
  broadcast('DOCTOR_OCCUPANCY_UPDATED');
  res.json({ success: true, message: 'Queue reset for fresh camp day' });
});

app.get('/api/camp/export', requireRole('ADMIN'), (_req, res) => {
  const meta = db.prepare('SELECT * FROM camp_meta WHERE id = 1').get();
  const patients = db.prepare('SELECT * FROM patients ORDER BY id ASC').all();
  const vitals = db.prepare('SELECT * FROM vitals').all();
  const notes = db.prepare('SELECT * FROM clinical_notes').all();
  const audit = db.prepare('SELECT * FROM audit_log ORDER BY timestamp ASC').all();

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="camp_export_${Date.now()}.json"`);
  res.json({
    exported_at: new Date().toISOString(),
    meta,
    patients_count: patients.length,
    patients,
    vitals,
    clinical_notes: notes,
    audit_log: audit
  });
});

app.get('/api/camp/export-csv', requireRole('ADMIN'), (_req, res) => {
  const patients = db.prepare('SELECT * FROM patients ORDER BY id ASC').all() as any[];
  const escapeCsv = (val: any) => {
    let str = val === null || val === undefined ? '' : String(val);
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    return `"${str.replace(/"/g, '""')}"`;
  };
  const header = ['Token', 'Name', 'Age', 'Gender', 'Email', 'Specialty', 'Priority', 'Station', 'Status', 'Notified', 'Registered At'];
  const lines = [header.join(',')];
  for (const p of patients) {
    lines.push([
      escapeCsv(p.token_number),
      escapeCsv(p.name),
      escapeCsv(p.age),
      escapeCsv(p.gender),
      escapeCsv(p.email),
      escapeCsv(p.department),
      escapeCsv(p.priority),
      escapeCsv(p.current_station),
      escapeCsv(p.status),
      escapeCsv(p.notified ? 'Yes' : 'No'),
      escapeCsv(new Date(p.created_at).toISOString())
    ].join(','));
  }

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="camp_patients_${Date.now()}.csv"`);
  res.send(lines.join('\n'));
});

// ======================== FRONTEND VITE MOUNTING ========================

async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    const ips = getLocalIps();
    console.log(`\n======================================================`);
    console.log(`🚀 AegisField DQMS Server running on port ${PORT}`);
    console.log(`📡 Local-First LAN Accessible via:`);
    ips.forEach(ip => console.log(`   👉 http://${ip}:${PORT}`));
    console.log(`💾 SQLite Database embedded at: ${dbPath}`);
    console.log(`======================================================\n`);
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
