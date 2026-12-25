// ===================== ALARM SETTINGS (edit here) ============================
// checkIntervalMs: how often due alarms are checked while the app is open.
// beeps: how many sound bursts play when an alarm fires.
//
// HONEST LIMIT (Android/Chrome): a web page can only ring while it is open.
// Chrome may suspend background tabs, so do not rely on this as a wake-up
// alarm. Keep the app open in a visible tab or use the system clock app for
// critical reminders. Notifications also need the user's permission.
export const ALARM_CONFIG = {
  checkIntervalMs: 15000,
  beeps: 8,
};

import { getAll, put, remove } from './db';
import { toISODate, uid } from './types';

export function loadAlarms() {
  return getAll('alarms');
}

export async function saveAlarm(alarm) {
  const full = {
    repeatDays: [],
    enabled: true,
    lastTriggeredAt: null,
    ...alarm,
    id: alarm.id || uid(),
    createdAt: alarm.createdAt || Date.now(),
  };
  await put('alarms', full);
  return full;
}

export async function deleteAlarm(id) {
  await remove('alarms', id);
}

export function clockNow(date = new Date()) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function sameMinute(ts, date) {
  return ts && Math.abs(date.getTime() - ts) < 60000;
}

export function isDue(alarm, now = new Date()) {
  if (!alarm.enabled || alarm.time !== clockNow(now)) return false;
  if (sameMinute(alarm.lastTriggeredAt, now)) return false;
  if (alarm.repeatDays && alarm.repeatDays.length > 0) return alarm.repeatDays.includes(now.getDay());
  return alarm.date === toISODate(now);
}

export async function requestNotifyPermission() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const options = { body, tag: 'medtrack-alarm', renotify: true };
  try {
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.ready
        .then((registration) => registration.showNotification(title, options))
        .catch(() => { try { new Notification(title, options); } catch { /* notification unavailable */ } });
    } else {
      new Notification(title, options);
    }
  } catch {
    // Android/browser notification support varies by install mode and permission.
  }
}

export async function playAlarmSound(times = ALARM_CONFIG.beeps) {
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return;
  const ctx = new AudioCtor();
  for (let i = 0; i < times; i++) {
    const start = ctx.currentTime + i * 0.5;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.4, start + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.4);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.45);
  }
  setTimeout(() => ctx.close(), times * 500 + 1000);
}

// Polls for due alarms while the app is open. onFired gets the alarm so the
// UI can show an in-app banner too.
export function startAlarmLoop(getAlarms, onFired) {
  const check = async () => {
    try {
      const now = new Date();
      for (const alarm of await getAlarms()) {
        if (!isDue(alarm, now)) continue;
        notify(alarm.title, `Study alarm at ${alarm.time}`);
        void playAlarmSound();
        await put('alarms', { ...alarm, lastTriggeredAt: now.getTime() });
        if (onFired) onFired(alarm);
      }
    } catch (error) {
      console.warn('MedTrack alarm check failed', error);
    }
  };
  void check();
  const interval = setInterval(() => void check(), ALARM_CONFIG.checkIntervalMs);
  return () => clearInterval(interval);
}
