import { useEffect, useState } from 'react';
import { AlarmClock, BellRing, Plus, Trash2 } from 'lucide-react';
import { Modal, SectionTitle } from '@/components/ui';
import {
  deleteAlarm,
  loadAlarms,
  playAlarmSound,
  requestNotifyPermission,
  saveAlarm,
} from '@/lib/alarm';
import type { Alarm } from '@/lib/types';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const emptyDraft = (): { id: string; title: string; date: string; time: string; repeatDays: number[] } => ({ id: '', title: '', date: '', time: '', repeatDays: [] });

export default function Alarms() {
  const [alarms, setAlarms] = useState<Alarm[]>([]);
  const [permission, setPermission] = useState<string | null>(null);
  const [fired, setFired] = useState<Alarm | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await loadAlarms();
        if (cancelled) return;
        setAlarms(list.slice().sort((a, b) => a.time.localeCompare(b.time)));
        setPermission('Notification' in window ? Notification.permission : 'unsupported');
      } catch {
        if (!cancelled) setPermission('unsupported');
      }
    })();
    const onAlarm = (event: Event) => setFired((event as CustomEvent<Alarm>).detail);
    window.addEventListener('medtrack:alarm-fired', onAlarm);
    return () => { cancelled = true; window.removeEventListener('medtrack:alarm-fired', onAlarm); };
  }, []);

  const refresh = async () => setAlarms((await loadAlarms()).slice().sort((a, b) => a.time.localeCompare(b.time)));

  const save = async () => {
    if (!draft.title.trim() || !draft.time) return;
    await saveAlarm({
      ...(draft.id ? { id: draft.id, createdAt: alarms.find((a) => a.id === draft.id)?.createdAt } : {}),
      title: draft.title.trim(),
      date: draft.date,
      time: draft.time,
      repeatDays: draft.repeatDays,
      enabled: true,
    });
    setEditorOpen(false);
    setDraft(emptyDraft());
    await refresh();
  };

  const toggleEnabled = async (alarm: Alarm) => {
    await saveAlarm({ ...alarm, enabled: !alarm.enabled });
    await refresh();
  };

  const remove = async (id: string) => {
    await deleteAlarm(id);
    await refresh();
  };

  const enableNotifications = async () => {
    const result = await requestNotifyPermission();
    setPermission(result);
    if (result === 'granted') void playAlarmSound(2);
  };

  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">Reminders</p>
          <h1 className="text-2xl font-extrabold tracking-tight">Study Alarms</h1>
        </div>
        <button className="btn-primary px-3" onClick={() => { setDraft(emptyDraft()); setEditorOpen(true); }} aria-label="Add alarm"><Plus size={18} /></button>
      </header>

      {permission !== 'granted' && (
        <div className="card space-y-2 border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <p className="flex items-center gap-2 font-bold"><BellRing size={16} /> Notifications are {permission === 'unsupported' ? 'not supported in this browser' : permission === 'denied' ? 'blocked' : 'not enabled yet'}</p>
          {permission !== 'unsupported' && permission !== 'denied' && (
            <button className="btn-secondary" onClick={() => void enableNotifications()}>Allow notifications &amp; test sound</button>
          )}
          {permission === 'denied' && <p>Enable notifications for this site in Chrome site settings to hear alarms.</p>}
        </div>
      )}

      <div className="card border-sky-200 bg-sky-50 p-4 text-sm text-sky-800 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-200">
        <p className="font-bold">How alarms work here</p>
        <p className="mt-1">Alarms ring while MedTrack PG is open in a tab. Android Chrome can suspend background tabs, so this cannot force a ringtone when the app is fully closed — use your phone's clock app as a backup for must-not-miss wake-ups.</p>
      </div>

      <SectionTitle>Your alarms ({alarms.length})</SectionTitle>
      {alarms.length === 0 ? (
        <div className="card p-6 text-center text-sm text-slate-500">
          <AlarmClock className="mx-auto mb-2 text-slate-300 dark:text-slate-600" size={28} />
          No alarms yet. Tap + to add your first study reminder.
        </div>
      ) : (
        <ul className="space-y-2">
          {alarms.map((alarm) => (
            <li key={alarm.id} className="card flex items-center gap-3 p-3.5">
              <button
                role="switch"
                aria-checked={alarm.enabled}
                onClick={() => void toggleEnabled(alarm)}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${alarm.enabled ? 'bg-teal-600' : 'bg-slate-300 dark:bg-slate-700'}`}
              >
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${alarm.enabled ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
              <div className="min-w-0 flex-1">
                <button className="block w-full text-left" onClick={() => { setDraft({ id: alarm.id, title: alarm.title, date: alarm.date, time: alarm.time, repeatDays: [...alarm.repeatDays] }); setEditorOpen(true); }}>
                  <p className="truncate text-sm font-semibold">{alarm.title}</p>
                  <p className="text-xs text-slate-400">
                    {alarm.time}
                    {' · '}
                    {alarm.repeatDays.length === 7 ? 'Every day' : alarm.repeatDays.length ? alarm.repeatDays.map((d) => DAY_LABELS[d]).join(', ') : `Once · ${alarm.date || 'no date'}`}
                  </p>
                </button>
              </div>
              <button className="btn-ghost p-1.5 text-slate-400 hover:text-rose-500" aria-label={`Delete ${alarm.title}`} onClick={() => void remove(alarm.id)}>
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <Modal open={editorOpen} onClose={() => setEditorOpen(false)} title={draft.id ? 'Edit alarm' : 'New alarm'}>
        <div className="space-y-3">
          <div>
            <label className="label">Title</label>
            <input className="input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="e.g. Start PSM revision" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Time</label>
              <input className="input" type="time" value={draft.time} onChange={(e) => setDraft({ ...draft, time: e.target.value })} />
            </div>
            <div>
              <label className="label">Date (for one-time alarms)</label>
              <input className="input" type="date" value={draft.date} disabled={draft.repeatDays.length > 0} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Repeat on</label>
            <div className="flex flex-wrap gap-1.5">
              {DAY_LABELS.map((d, i) => (
                <button key={d}
                  className={`chip border ${draft.repeatDays.includes(i) ? 'border-teal-600 bg-teal-600 text-white' : 'border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'}`}
                  onClick={() => setDraft({ ...draft, repeatDays: draft.repeatDays.includes(i) ? draft.repeatDays.filter((x) => x !== i) : [...draft.repeatDays, i].sort() })}>
                  {d}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-slate-400">Leave all days unchecked for a one-time alarm on the date above.</p>
          </div>
          <button className="btn-primary w-full" disabled={!draft.title.trim() || !draft.time} onClick={() => void save()}>
            Save alarm
          </button>
        </div>
      </Modal>

      <Modal open={!!fired} onClose={() => setFired(null)} title="Study alarm">
        <div className="space-y-3 text-center">
          <BellRing className="mx-auto text-teal-600" size={36} />
          <p className="font-bold">{fired?.title}</p>
          <p className="text-sm text-slate-500">It is time. {fired?.time} — your planned study block starts now.</p>
          <button className="btn-primary w-full" onClick={() => { setFired(null); void playAlarmSound(2); }}>Stop and replay sound</button>
        </div>
      </Modal>
    </div>
  );
}
