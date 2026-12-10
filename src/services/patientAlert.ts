import { api } from './api';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

// Patient-side alert manager: Service Worker Web Push + Browser Notification + Audio Chime + Vibration
class PatientAlertManager {
  private audioCtx: AudioContext | null = null;
  private swRegistration: ServiceWorkerRegistration | null = null;
  private subscribedTokens: Set<string> = new Set();

  public unlockAudio(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      if (!this.audioCtx) {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioContextClass) {
          this.audioCtx = new AudioContextClass();
        }
      }
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        this.audioCtx.resume();
      }
      return Boolean(this.audioCtx);
    } catch {
      return false;
    }
  }

  public async ensureServiceWorker(): Promise<ServiceWorkerRegistration | null> {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return null;
    }
    if (this.swRegistration) {
      return this.swRegistration;
    }
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      this.swRegistration = reg;
      return reg;
    } catch (err) {
      console.warn('[PatientAlert] Service worker registration unavailable:', err);
      return null;
    }
  }

  public async requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
    this.unlockAudio();
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    if (Notification.permission === 'granted') {
      return 'granted';
    }
    try {
      return await Notification.requestPermission();
    } catch {
      return Notification.permission;
    }
  }

  public getPermissionStatus(): NotificationPermission | 'unsupported' {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return Notification.permission;
  }

  /**
   * Registers this device for targeted Web Push notifications specifically bound
   * to the given patient's token number. Falls back cleanly if PushManager is
   * unavailable (e.g. plain HTTP LAN), while keeping live WebSocket alerts armed.
   */
  public async subscribeDeviceForToken(tokenNumber: string): Promise<{
    permission: NotificationPermission | 'unsupported';
    webPushRegistered: boolean;
  }> {
    const cleanToken = String(tokenNumber || '').trim();
    const permission = await this.requestNotificationPermission();
    if (!cleanToken || permission !== 'granted') {
      return { permission, webPushRegistered: false };
    }

    try {
      const reg = await this.ensureServiceWorker();
      if (!reg || !('pushManager' in reg)) {
        return { permission, webPushRegistered: false };
      }

      const { publicKey } = await api.getVapidPublicKey();
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey)
        });
      }

      await api.subscribePatientPush(cleanToken, sub.toJSON());
      this.subscribedTokens.add(cleanToken.toUpperCase());
      return { permission, webPushRegistered: true };
    } catch (err) {
      console.warn('[PatientAlert] Background Web Push subscription fallback to live alerts:', err);
      return { permission, webPushRegistered: false };
    }
  }

  /**
   * Silently syncs an already-granted device subscription with a specific patient token
   * without triggering a browser permission prompt.
   */
  public async syncExistingSubscriptionForToken(tokenNumber: string): Promise<boolean> {
    const cleanToken = String(tokenNumber || '').trim();
    if (!cleanToken || this.getPermissionStatus() !== 'granted') return false;
    if (this.subscribedTokens.has(cleanToken.toUpperCase())) return true;
    const res = await this.subscribeDeviceForToken(cleanToken);
    return res.webPushRegistered;
  }

  public playTurnChime() {
    try {
      this.unlockAudio();
      if (!this.audioCtx) return;

      const ctx = this.audioCtx;
      const now = ctx.currentTime;
      // Clear, unmistakable ascending tone (E5 -> A5 -> C#6)
      const tones = [659.25, 880.0, 1108.73];
      tones.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = now + idx * 0.16;

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.32, start + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(start);
        osc.stop(start + 0.38);
      });
    } catch (err) {
      console.warn('Patient turn chime unavailable:', err);
    }
  }

  public triggerVibration() {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate([250, 120, 250, 120, 400]);
      } catch {}
    }
  }

  public async fireTurnNotification(tokenNumber: string, customBody?: string) {
    this.playTurnChime();
    this.triggerVibration();

    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
      return;
    }

    const title = `It's Your Turn! · Token ${tokenNumber}`;
    const body =
      customBody || `Token ${tokenNumber}: Nurse approved your turn. Please proceed to the consultation room.`;
    const targetUrl = `/#tracker?token=${encodeURIComponent(tokenNumber)}`;

    // Prefer ServiceWorkerRegistration.showNotification (required on Android Chrome & works across desktop/mobile)
    try {
      const reg = await this.ensureServiceWorker();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          tag: `aegis-turn-${tokenNumber}`,
          requireInteraction: true,
          data: { url: targetUrl, token: tokenNumber },
          ...( { renotify: true, vibrate: [250, 120, 250, 120, 400] } as any )
        });
        return;
      }
    } catch (err) {
      console.warn('SW showNotification fallback:', err);
    }

    try {
      const n = new Notification(title, {
        body,
        tag: `aegis-turn-${tokenNumber}-${Date.now()}`,
        requireInteraction: true
      });
      n.onclick = () => {
        window.focus();
        window.location.hash = `tracker?token=${encodeURIComponent(tokenNumber)}`;
        n.close();
      };
    } catch (err) {
      console.warn('Browser notification trigger failed:', err);
    }
  }
}

export const patientAlert = new PatientAlertManager();
