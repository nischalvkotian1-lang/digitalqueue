export type StationType = 'REGISTRATION' | 'TRIAGE' | 'CONSULTATION' | 'LAB' | 'PHARMACY' | 'DISCHARGED';

export type TokenStatus = 'WAITING' | 'CALLED' | 'IN_SERVICE' | 'COMPLETED' | 'NO_SHOW' | 'CANCELLED';

export type PriorityLevel = 'NORMAL' | 'URGENT' | 'ELDERLY' | 'PREGNANT' | 'PEDIATRIC';

export type StaffRole = 'ADMIN' | 'DOCTOR' | 'NURSE';

export type ApprovalStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export type DoctorAvailability = 'AVAILABLE' | 'WITH_PATIENT' | 'ON_BREAK';

export type Department = 
  | 'General Medicine'
  | 'Ophthalmology'
  | 'Pediatrics'
  | 'Gynecology'
  | 'Dental'
  | 'Cardiology'
  | 'Orthopedics';

export interface StaffUser {
  id: number;
  name: string;
  role: StaffRole;
  specialty: string;
  email: string;
  phone: string;
  status: ApprovalStatus;
  availability: DoctorAvailability;
  room_label?: string | null;
  created_at: number;
}

export interface DoctorOccupancy {
  id: number;
  name: string;
  specialty: string;
  room_label: string;
  availability: DoctorAvailability;
  current_token?: string | null;
  current_patient_name?: string | null;
}

export interface AuthSession {
  token: string;
  user: StaffUser;
}

export interface Vitals {
  bp_systolic?: number | null;
  bp_diastolic?: number | null;
  pulse?: number | null;
  temperature?: number | null;
  spo2?: number | null;
  blood_sugar?: number | null;
  weight?: number | null;
  notes?: string | null;
  recorded_at?: number;
}

export interface ClinicalRecord {
  id?: number;
  patient_id: number;
  station: StationType;
  notes?: string;
  diagnosis?: string;
  prescriptions?: string[];
  lab_tests?: string[];
  doctor_name?: string;
  created_at: number;
}

export interface AuditEntry {
  id: number;
  patient_id: number;
  token_number: string;
  action: string;
  station: string;
  counter: string;
  details?: string;
  timestamp: number;
}

export interface Patient {
  id: number;
  token_number: string;
  name: string;
  age: number;
  gender: 'M' | 'F' | 'O';
  email?: string;
  phone?: string;
  department: Department;
  priority: PriorityLevel;
  chief_complaint?: string;
  current_station: StationType;
  current_counter?: string | null;
  status: TokenStatus;
  notified: boolean;
  notified_at?: number | null;
  notified_by?: string | null;
  push_subscribed?: boolean;
  created_at: number;
  queued_at: number;
  called_at?: number | null;
  service_started_at?: number | null;
  completed_at?: number | null;
  vitals?: Vitals | null;
  records?: ClinicalRecord[];
}

export interface StationConfig {
  id: string;
  name: string;
  station_type: StationType;
  department?: Department | 'All';
  counter_label: string;
  operator_name?: string;
  is_active: boolean;
}

export interface CampMeta {
  title: string;
  location: string;
  date: string;
  announcement: string;
  emergency_note: string;
}

export interface CampAnalytics {
  total_registered: number;
  in_patients: number;
  out_patients: number;
  currently_waiting: number;
  in_service: number;
  completed: number;
  no_show: number;
  cancelled: number;
  active_doctors: number;
  pending_staff_approvals: number;
  avg_wait_time_minutes: number;
  avg_service_time_minutes: number;
  station_stats: Array<{
    station: StationType;
    waiting: number;
    served: number;
    avg_wait_min: number;
  }>;
  department_stats: Array<{
    department: string;
    total: number;
    waiting: number;
    completed: number;
  }>;
  hourly_throughput: Array<{
    hour: string;
    registered: number;
    completed: number;
  }>;
}

export interface WsMessage {
  type:
    | 'INIT'
    | 'CONNECTED'
    | 'QUEUE_UPDATED'
    | 'PATIENT_CALLED'
    | 'TURN_NOTIFIED'
    | 'STAFF_UPDATED'
    | 'DOCTOR_OCCUPANCY_UPDATED'
    | 'META_UPDATED'
    | 'STATION_STATUS_CHANGED';
  data?: any;
}
