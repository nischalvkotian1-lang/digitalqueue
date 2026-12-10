// Lightweight patient-side alert helper (Web Audio chime + Browser Notification + Vibration)
class PatientAlertManager {
  private audioCtx: AudioContext | null = null;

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

  public playTurnChime() {
    try {
      this.unlockAudio();
      if (!this.audioCtx) return;

      const ctx = this.audioCtx;
      const now = ctx.currentTime;
      // Clear, unmistakable two-step ascending tone (E5 -> A5 -> C#6)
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

  public fireTurnNotification(tokenNumber: string, customBody?: string) {
    this.playTurnChime();
    this.triggerVibration();

    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification("It's Your Turn!", {
          body: customBody || `Token ${tokenNumber}: Nurse approved your turn. Please proceed to the consultation room.`,
          tag: `turn-${tokenNumber}`,
          requireInteraction: true
        });
      } catch (err) {
        console.warn('Browser notification trigger failed:', err);
      }
    }
  }
}

export const patientAlert = new PatientAlertManager();
