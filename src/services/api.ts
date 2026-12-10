import { 
  Patient, 
  CampMeta, 
  CampAnalytics, 
  WsMessage,
  StationType,
  StaffRole,
  StaffUser,
  AuthSession,
  DoctorOccupancy,
  DoctorAvailability,
  Vitals
} from '../types/queue';

type WsListener = (msg: WsMessage) => void;

class ApiService {
  private ws: WebSocket | null = null;
  private wsListeners: Set<WsListener> = new Set();
  private reconnectTimer: any = null;
  private isConnected: boolean = false;
  // Strictly in-memory session token (clears automatically on page refresh)
  private authToken: string | null = null;

  constructor() {
    this.connectWs();
  }

  public setAuthToken(token: string | null) {
    this.authToken = token;
  }

  public getAuthToken(): string | null {
    return this.authToken;
  }

  private getHeaders(json = true): Record<string, string> {
    const headers: Record<string, string> = {};
    if (json) headers['Content-Type'] = 'application/json';
    if (this.authToken) {
      headers['Authorization'] = `Bearer ${this.authToken}`;
    }
    return headers;
  }

  private async handleResponse<T>(res: Response): Promise<T> {
    if (!res.ok) {
      let msg = 'Request failed';
      try {
        const data = await res.json();
        if (data?.error) msg = data.error;
      } catch {}
      throw new Error(msg);
    }
    return res.json();
  }

  // Connect to WebSocket server running on same host
  public connectWs() {
    if (typeof window === 'undefined') return;

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}`;
      this.ws = new WebSocket(wsUrl);

      this.ws.onopen = () => {
        this.isConnected = true;
        this.dispatchWsMessage({ type: 'INIT' });
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
      };

      this.ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);
          this.dispatchWsMessage(parsed);
        } catch (e) {
          console.warn('WS message parse error', e);
        }
      };

      this.ws.onclose = () => {
        this.isConnected = false;
        this.scheduleReconnect();
      };

      this.ws.onerror = () => {
        this.isConnected = false;
        if (this.ws) {
          this.ws.close();
        }
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (!this.reconnectTimer) {
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        this.connectWs();
      }, 3000);
    }
  }

  public subscribe(listener: WsListener): () => void {
    this.wsListeners.add(listener);
    return () => {
      this.wsListeners.delete(listener);
    };
  }

  private dispatchWsMessage(msg: WsMessage) {
    for (const listener of this.wsListeners) {
      try {
        listener(msg);
      } catch (err) {
        console.error('Listener error', err);
      }
    }
  }

  public getIsWsConnected(): boolean {
    return this.isConnected;
  }

  // ======================== AUTH API ========================

  public async loginStaff(params: {
    identifier: string;
    password: string;
    role?: StaffRole;
  }): Promise<AuthSession> {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const session = await this.handleResponse<AuthSession>(res);
    this.setAuthToken(session.token);
    return session;
  }

  public async registerStaff(params: {
    name: string;
    role: 'DOCTOR' | 'NURSE';
    specialty: string;
    email: string;
    phone: string;
    password: string;
  }): Promise<{ user: StaffUser; admin_email: string; message: string }> {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    return this.handleResponse(res);
  }

  public async logoutStaff(): Promise<void> {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: this.getHeaders(false)
      });
    } catch {}
    this.setAuthToken(null);
  }

  // ======================== SYSTEM & PUBLIC API ========================

  public async getStatus() {
    const res = await fetch('/api/status');
    return this.handleResponse<any>(res);
  }

  public async getMeta(): Promise<CampMeta> {
    const res = await fetch('/api/meta');
    return this.handleResponse<CampMeta>(res);
  }

  public async getQueue(station?: StationType | 'ALL', department?: string): Promise<Patient[]> {
    const params = new URLSearchParams();
    if (station && station !== 'ALL') params.append('station', station);
    if (department && department !== 'All') params.append('department', department);
    
    const res = await fetch(`/api/queue?${params.toString()}`);
    return this.handleResponse<Patient[]>(res);
  }

  public async registerPatient(data: {
    name: string;
    age: number;
    gender: 'M' | 'F' | 'O';
    email: string;
    department: string;
    priority: string;
    chief_complaint?: string;
  }): Promise<Patient> {
    const res = await fetch('/api/patients/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    return this.handleResponse<Patient>(res);
  }

  public async lookupPatient(identifier: string): Promise<{ patient: Patient }> {
    const res = await fetch('/api/patients/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier })
    });
    return this.handleResponse<{ patient: Patient }>(res);
  }

  public async getPatientDetails(id: number): Promise<Patient> {
    const res = await fetch(`/api/patients/${id}`);
    return this.handleResponse<Patient>(res);
  }

  public async searchPatients(q: string): Promise<Patient[]> {
    const res = await fetch(`/api/patients-search?q=${encodeURIComponent(q)}`);
    return this.handleResponse<Patient[]>(res);
  }

  public async getVapidPublicKey(): Promise<{ publicKey: string }> {
    const res = await fetch('/api/push/vapid-public-key');
    return this.handleResponse<{ publicKey: string }>(res);
  }

  public async subscribePatientPush(
    token_number: string,
    subscription: PushSubscriptionJSON
  ): Promise<{ success: boolean; token_number: string }> {
    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token_number, subscription })
    });
    return this.handleResponse(res);
  }

  // ======================== ADMIN API ========================

  public async getAdminStaff(): Promise<{
    pending: StaffUser[];
    approved: StaffUser[];
    rejected: StaffUser[];
    emails: Array<{ id: number; to_email: string; subject: string; body: string; created_at: number }>;
  }> {
    const res = await fetch('/api/admin/staff', {
      headers: this.getHeaders(false)
    });
    return this.handleResponse(res);
  }

  public async approveStaff(id: number): Promise<{ success: boolean; user: StaffUser }> {
    const res = await fetch(`/api/admin/staff/${id}/approve`, {
      method: 'POST',
      headers: this.getHeaders()
    });
    return this.handleResponse(res);
  }

  public async rejectStaff(id: number): Promise<{ success: boolean; user: StaffUser }> {
    const res = await fetch(`/api/admin/staff/${id}/reject`, {
      method: 'POST',
      headers: this.getHeaders()
    });
    return this.handleResponse(res);
  }

  public async getAnalytics(): Promise<CampAnalytics> {
    const res = await fetch('/api/analytics', {
      headers: this.getHeaders(false)
    });
    return this.handleResponse<CampAnalytics>(res);
  }

  public async seedCamp() {
    const res = await fetch('/api/camp/seed', {
      method: 'POST',
      headers: this.getHeaders()
    });
    return this.handleResponse<any>(res);
  }

  public async resetCamp() {
    const res = await fetch('/api/camp/reset', {
      method: 'POST',
      headers: this.getHeaders()
    });
    return this.handleResponse<any>(res);
  }

  public async downloadExport(format: 'json' | 'csv') {
    const endpoint = format === 'csv' ? '/api/camp/export-csv' : '/api/camp/export';
    const res = await fetch(endpoint, {
      headers: this.getHeaders(false)
    });
    if (!res.ok) throw new Error('Export failed');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aegis_camp_export_${Date.now()}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // ======================== NURSE API ========================

  public async getNurseOverview(): Promise<{
    in_patients: Patient[];
    out_patients: Patient[];
    waiting_queue: Patient[];
    next_waiting_patient: Patient | null;
    doctor_occupancy: DoctorOccupancy[];
  }> {
    const res = await fetch('/api/nurse/overview', {
      headers: this.getHeaders(false)
    });
    return this.handleResponse(res);
  }

  public async nurseNotifyNext(
    patient_id?: number
  ): Promise<{
    success: boolean;
    patient: Patient;
    push_delivery?: { attempted: number; delivered: number };
  }> {
    const res = await fetch('/api/nurse/notify-next', {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(patient_id ? { patient_id } : {})
    });
    return this.handleResponse(res);
  }

  public async saveNurseVitals(patient_id: number, vitals_data: Vitals) {
    const res = await fetch('/api/nurse/vitals', {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify({ patient_id, vitals_data })
    });
    return this.handleResponse(res);
  }

  // ======================== DOCTOR API ========================

  public async getDoctorWorkspace(specialty?: string): Promise<{
    doctor: StaffUser;
    active_patient: Patient | null;
    waiting_queue: Patient[];
    completed_today: number;
  }> {
    const params = specialty ? `?specialty=${encodeURIComponent(specialty)}` : '';
    const res = await fetch(`/api/doctor/workspace${params}`, {
      headers: this.getHeaders(false)
    });
    return this.handleResponse(res);
  }

  public async setDoctorAvailability(availability: DoctorAvailability) {
    const res = await fetch('/api/doctor/availability', {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify({ availability })
    });
    return this.handleResponse(res);
  }

  public async doctorCallNext(params?: { specific_patient_id?: number; specialty?: string }): Promise<Patient> {
    const res = await fetch('/api/doctor/call-next', {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(params || {})
    });
    return this.handleResponse<Patient>(res);
  }

  public async doctorDisposition(payload: {
    patient_id: number;
    action: 'PHARMACY' | 'LAB' | 'DISCHARGED' | 'NO_SHOW';
    clinical_notes?: string;
    diagnosis?: string;
    prescriptions?: string[];
    lab_tests?: string[];
  }): Promise<{ success: boolean; patient: Patient }> {
    const res = await fetch('/api/doctor/disposition', {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(payload)
    });
    return this.handleResponse(res);
  }
}

export const api = new ApiService();
