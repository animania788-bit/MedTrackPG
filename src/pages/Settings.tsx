import { useRef, useState } from 'react';
import { Download, Moon, RotateCcw, Sun, Trash2, Upload, Wand2 } from 'lucide-react';
import { useStore } from '@/lib/store';
import { Modal } from '@/components/ui';
import { exportBackup, importBackup, wipeAllData } from '@/lib/db';
import type { Settings as SettingsType, Subject } from '@/lib/types';

export default function SettingsPage() {
  const { settings, saveSettings, subjects, addSubject, updateSubject, deleteSubject, regenerateSchedule } = useStore();
  const [addSubj, setAddSubj] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!settings) return null;

  const update = (patch: Partial<SettingsType>) => saveSettings({ ...settings, ...patch });

  const toggleLightDay = (d: number) => {
    const lightDays = settings.lightDays.includes(d)
      ? settings.lightDays.filter((x) => x !== d)
      : [...settings.lightDays, d].sort();
    update({ lightDays });
  };

  const doExport = async () => {
    const backup = await exportBackup();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `medtrack-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setMessage('Backup file downloaded.');
  };

  const doImport = async (file: File) => {
    setBusy('restore');
    try {
      const text = await file.text();
      const backup = JSON.parse(text);
      if (!backup || backup.version !== 1) throw new Error('bad file');
      await importBackup(backup, false); // merge, never wipe existing data first
      setMessage('Backup merged into your data. Reloading…');
      setTimeout(() => window.location.reload(), 800);
    } catch {
      setMessage('That file could not be read as a MedTrack backup.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-extrabold tracking-tight">Settings</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">Your study plan, subjects and data — all stored on this device.</p>
      </header>

      <section className="card space-y-4 p-5">
        <h2 className="font-bold">Study plan</h2>
        <div>
          <label className="label">NEET-PG exam date</label>
          <input type="date" className="input" value={settings.targetExamDate}
            onChange={(e) => update({ targetExamDate: e.target.value })} />
        </div>
        <div>
          <label className="label">Study hours per day: {settings.studyHoursPerDay}h</label>
          <input type="range" min={2} max={14} value={settings.studyHoursPerDay}
            onChange={(e) => update({ studyHoursPerDay: Number(e.target.value) })} className="w-full accent-teal-600" />
        </div>
        <div>
          <label className="label">MCQs per day: {settings.mcqsPerDay}</label>
          <input type="range" min={0} max={200} step={10} value={settings.mcqsPerDay}
            onChange={(e) => update({ mcqsPerDay: Number(e.target.value) })} className="w-full accent-teal-600" />
        </div>
        <div>
          <label className="label">Revise every {settings.revisionFrequency} days</label>
          <input type="range" min={1} max={7} value={settings.revisionFrequency}
            onChange={(e) => update({ revisionFrequency: Number(e.target.value) })} className="w-full accent-teal-600" />
        </div>
        <div>
          <label className="label">Lighter days</label>
          <div className="flex flex-wrap gap-1.5">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => (
              <button key={d} onClick={() => toggleLightDay(i)}
                className={`chip border ${settings.lightDays.includes(i) ? 'border-teal-600 bg-teal-600 text-white' : 'border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'}`}>
                {d}
              </button>
            ))}
          </div>
        </div>
        <button className="btn-primary w-full" onClick={() => regenerateSchedule()}>
          <Wand2 size={16} /> Rebuild schedule from today
        </button>
        <p className="text-xs text-slate-400">
          Rebuilding keeps every completed task and refills the coming days from your pending lectures.
        </p>
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="font-bold">Focus mode &amp; rewards</h2>
        <div>
          <label className="label">Focus minutes needed for a reward: {settings.focus.studyMinutes} min</label>
          <input type="range" min={15} max={180} step={5} value={settings.focus.studyMinutes}
            onChange={(e) => update({ focus: { ...settings.focus, studyMinutes: Number(e.target.value) } })} className="w-full accent-teal-600" />
        </div>
        <div>
          <label className="label">Reward break duration: {settings.focus.breakMinutes} min</label>
          <input type="range" min={5} max={60} step={5} value={settings.focus.breakMinutes}
            onChange={(e) => update({ focus: { ...settings.focus, breakMinutes: Number(e.target.value) } })} className="w-full accent-teal-600" />
        </div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" checked={settings.focus.strictMode}
            onChange={(e) => update({ focus: { ...settings.focus, strictMode: e.target.checked } })} className="mt-1 h-4 w-4 accent-teal-600" />
          <span><strong>Strict focus mode</strong><span className="block text-slate-500">Hides the pause button. It cannot lock Android, block other apps or stop Android from terminating the browser.</span></span>
        </label>
      </section>

      <section className="card space-y-3 p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">Subjects ({subjects.length})</h2>
          <button className="btn-secondary px-3 py-1.5 text-xs" onClick={() => setAddSubj(true)}>
            <span className="text-base leading-none">+</span> Add
          </button>
        </div>
        <ul className="space-y-1.5">
          {subjects.map((s) => (
            <li key={s.id} className="flex items-center gap-2">
              <input type="color" value={s.color} onChange={(e) => updateSubject({ ...s, color: e.target.value })}
                className="h-8 w-8 shrink-0 cursor-pointer rounded-lg border border-slate-200 bg-transparent dark:border-slate-700" title="Subject colour" />
              <input className="input flex-1 py-1.5" value={s.name}
                onChange={(e) => updateSubject({ ...s, name: e.target.value })} />
              <button className="btn-ghost p-1.5 text-slate-400 hover:text-rose-500" aria-label={`Delete ${s.name}`}
                onClick={() => { if (confirm(`Delete ${s.name} with all its lectures and tasks?`)) deleteSubject(s.id); }}>
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="font-bold">Appearance</h2>
        <div className="flex gap-2">
          <button className={`btn-secondary flex-1 ${settings.theme === 'light' ? 'ring-2 ring-teal-500' : ''}`}
            onClick={() => update({ theme: 'light' })}>
            <Sun size={16} /> Light
          </button>
          <button className={`btn-secondary flex-1 ${settings.theme === 'dark' ? 'ring-2 ring-teal-500' : ''}`}
            onClick={() => update({ theme: 'dark' })}>
            <Moon size={16} /> Dark
          </button>
        </div>
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="font-bold">Backup &amp; restore</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          All data lives in this browser. Download regular backups so you never lose progress. Restoring a backup merges it with what is on this device — nothing is deleted.
        </p>
        <div className="flex gap-2">
          <button className="btn-secondary flex-1" onClick={doExport}>
            <Download size={16} /> Backup
          </button>
          <button className="btn-secondary flex-1" disabled={busy === 'restore'}
            onClick={() => fileRef.current?.click()}>
            <Upload size={16} /> {busy === 'restore' ? 'Merging…' : 'Restore'}
          </button>
          <input ref={fileRef} type="file" accept="application/json" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) doImport(f); e.target.value = ''; }} />
        </div>
        <button className="btn-danger w-full" onClick={() => {
          if (confirm('Delete ALL MedTrack data, including subjects, lectures, imported notes, AI results, alarms, rewards and settings? This cannot be undone. Export a backup first.')) {
            wipeAllData().then(() => window.location.reload());
          }
        }}>
          <RotateCcw size={16} /> Reset all data
        </button>
      </section>

      {message && (
        <div className="card border-teal-300 bg-teal-50 p-4 text-sm font-medium text-teal-700 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300">
          {message}
        </div>
      )}

      <AddSubjectModal open={addSubj} onClose={() => setAddSubj(false)} onAdd={addSubject} />
    </div>
  );
}

function AddSubjectModal({
  open, onClose, onAdd,
}: {
  open: boolean;
  onClose: () => void;
  onAdd: (name: string, color: string, examWeight: number) => Promise<Subject>;
}) {
  const [name, setName] = useState('');
  const [color, setColor] = useState('#0ea5e9');
  const [weight, setWeight] = useState(3);
  if (!open) return null;

  return (
    <Modal open={open} onClose={onClose} title="Add subject">
      <div className="space-y-3">
        <div>
          <label className="label">Subject name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Medicine" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Colour</label>
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)}
              className="h-10 w-full cursor-pointer rounded-xl border border-slate-200 dark:border-slate-700" />
          </div>
          <div>
            <label className="label">Exam weight: {weight}</label>
            <input type="range" min={1} max={5} value={weight} onChange={(e) => setWeight(Number(e.target.value))} className="mt-2 w-full accent-teal-600" />
          </div>
        </div>
        <button className="btn-primary w-full" disabled={!name.trim()}
          onClick={async () => { await onAdd(name.trim(), color, weight); setName(''); onClose(); }}>
          Add subject
        </button>
      </div>
    </Modal>
  );
}
