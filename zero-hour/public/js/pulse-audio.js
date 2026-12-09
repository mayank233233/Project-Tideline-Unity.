const DISCHARGE_PROFILES = [
  { bodyStart: 430, bodyEnd: 118, bodyDuration: 0.23, shimmerStart: 940, shimmerEnd: 510, shimmerDuration: 0.16, subStart: 82, subEnd: 54 },
  { bodyStart: 520, bodyEnd: 154, bodyDuration: 0.27, shimmerStart: 1160, shimmerEnd: 610, shimmerDuration: 0.18, subStart: 91, subEnd: 59 },
  { bodyStart: 365, bodyEnd: 101, bodyDuration: 0.21, shimmerStart: 835, shimmerEnd: 445, shimmerDuration: 0.14, subStart: 73, subEnd: 49 }
];

function rampTone(context, { startAt = context.currentTime, startFrequency, endFrequency, duration, peak, type = 'sine', volume = 1 }) {
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  const endAt = startAt + duration;
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(startFrequency, startAt);
  oscillator.frequency.exponentialRampToValueAtTime(endFrequency, endAt);
  envelope.gain.setValueAtTime(0.0001, startAt);
  envelope.gain.linearRampToValueAtTime(Math.max(0.0002, peak * volume), startAt + 0.012);
  envelope.gain.exponentialRampToValueAtTime(0.0001, endAt);
  oscillator.connect(envelope);
  envelope.connect(context.destination);
  oscillator.onended = () => {
    try { oscillator.disconnect(); } catch { /* Already disconnected by the browser. */ }
    try { envelope.disconnect(); } catch { /* Already disconnected by the browser. */ }
  };
  oscillator.start(startAt);
  oscillator.stop(endAt + 0.025);
}

/** Procedural, deliberately synthetic audio for ZERO HOUR's fictional Arc Pulse. */
export class PulseAudio {
  constructor({ AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext, volume = 0.18 } = {}) {
    this.AudioContextClass = AudioContextClass;
    this.volume = Number.isFinite(volume) ? Math.max(0, Math.min(0.5, volume)) : 0.18;
    this.context = null;
    this.nextDischargeProfile = 0;
  }

  get available() {
    return typeof this.AudioContextClass === 'function';
  }

  unlock() {
    return Boolean(this.getContext());
  }

  getContext() {
    if (!this.available) return null;
    if (!this.context) {
      try { this.context = new this.AudioContextClass(); }
      catch { return null; }
    }
    if (this.context.state === 'suspended' && typeof this.context.resume === 'function') {
      try {
        const resume = this.context.resume();
        if (resume && typeof resume.catch === 'function') resume.catch(() => {});
      } catch { /* Audio may remain unavailable until another user gesture. */ }
    }
    return this.context;
  }

  playDischarge() {
    const context = this.getContext();
    if (!context) return false;
    const profile = DISCHARGE_PROFILES[this.nextDischargeProfile % DISCHARGE_PROFILES.length];
    this.nextDischargeProfile++;
    const startAt = context.currentTime;
    rampTone(context, {
      startAt, startFrequency: profile.bodyStart, endFrequency: profile.bodyEnd,
      duration: profile.bodyDuration, peak: 0.78, type: 'triangle', volume: this.volume
    });
    rampTone(context, {
      startAt, startFrequency: profile.shimmerStart, endFrequency: profile.shimmerEnd,
      duration: profile.shimmerDuration, peak: 0.16, type: 'sine', volume: this.volume
    });
    rampTone(context, {
      startAt, startFrequency: profile.subStart, endFrequency: profile.subEnd,
      duration: profile.bodyDuration, peak: 0.34, type: 'sine', volume: this.volume
    });
    return true;
  }

  playHitConfirm() {
    const context = this.getContext();
    if (!context) return false;
    const startAt = context.currentTime;
    rampTone(context, {
      startAt, startFrequency: 690, endFrequency: 860,
      duration: 0.075, peak: 0.24, type: 'sine', volume: this.volume
    });
    rampTone(context, {
      startAt: startAt + 0.065, startFrequency: 920, endFrequency: 1120,
      duration: 0.09, peak: 0.17, type: 'sine', volume: this.volume
    });
    return true;
  }

  playRecharge() {
    const context = this.getContext();
    if (!context) return false;
    const startAt = context.currentTime;
    rampTone(context, {
      startAt, startFrequency: 540, endFrequency: 760,
      duration: 0.07, peak: 0.12, type: 'sine', volume: this.volume
    });
    rampTone(context, {
      startAt: startAt + 0.075, startFrequency: 760, endFrequency: 980,
      duration: 0.085, peak: 0.15, type: 'sine', volume: this.volume
    });
    return true;
  }

  playDamageAlert() {
    const context = this.getContext();
    if (!context) return false;
    const startAt = context.currentTime;
    rampTone(context, {
      startAt, startFrequency: 330, endFrequency: 235,
      duration: 0.12, peak: 0.23, type: 'sine', volume: this.volume
    });
    rampTone(context, {
      startAt: startAt + 0.13, startFrequency: 290, endFrequency: 205,
      duration: 0.14, peak: 0.19, type: 'sine', volume: this.volume
    });
    return true;
  }

  dispose() {
    if (!this.context || typeof this.context.close !== 'function') return;
    try {
      const closing = this.context.close();
      if (closing && typeof closing.catch === 'function') closing.catch(() => {});
    } catch { /* The browser may already have closed the context. */ }
    this.context = null;
  }
}
