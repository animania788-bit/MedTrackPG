// ===================== FOCUS TIMER SETTINGS (edit here) =====================
// presets: timer lengths offered as one-tap buttons (minutes).
// defaultPreset: selected when the Focus page opens.
// breakMinutes / longBreakMinutes: break lengths (long break after longBreakEvery focus sessions).
export const FOCUS_CONFIG = {
  presets: [25, 45, 50, 60],
  defaultPreset: 25,
  breakMinutes: 5,
  longBreakMinutes: 15,
  longBreakEvery: 4,
};

// Timestamp-based timer: stays accurate even if the browser throttles intervals.
export class FocusTimer {
  constructor({ totalSeconds, onTick, onComplete }) {
    this.totalSeconds = totalSeconds;
    this.remaining = totalSeconds;
    this.running = false;
    this.onTick = onTick || (() => {});
    this.onComplete = onComplete || (() => {});
    this._deadline = null;
    this._interval = null;
  }

  start() {
    if (this.running || this.remaining <= 0) return;
    this.running = true;
    this._deadline = Date.now() + this.remaining * 1000;
    this._interval = setInterval(() => this._tick(), 250);
    this._tick();
  }

  pause() {
    if (this._interval) clearInterval(this._interval);
    this._interval = null;
    this.running = false;
  }

  reset(seconds) {
    this.pause();
    if (seconds) this.totalSeconds = seconds;
    this.remaining = this.totalSeconds;
    this.onTick(this.remaining);
  }

  _tick() {
    this.remaining = Math.max(0, Math.round((this._deadline - Date.now()) / 1000));
    this.onTick(this.remaining);
    if (this.remaining <= 0) {
      this.pause();
      this.onComplete();
    }
  }
}

export function formatClock(totalSeconds) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
