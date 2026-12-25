import { useState } from 'react';
import { CalendarClock, Check, ClipboardList, Sparkles } from 'lucide-react';
import { useStore } from '@/lib/store';
import { DEFAULT_SUBJECTS } from '@/lib/scheduler';
import { addDays, toISODate } from '@/lib/types';
import type { Subject } from '@/lib/types';

const QUICK_PLANS = [
  { id: 'full', label: 'Full Marrow/PrepLadder syllabus', lecturesPerSubject: 40, minutes: 60 },
  { id: 'highyield', label: 'High-yield only (clinical subjects)', lecturesPerSubject: 25, minutes: 60 },
  { id: 'custom', label: 'I will add lectures myself', lecturesPerSubject: 0, minutes: 60 },
];

export default function Onboarding() {
  const { settings, saveSettings, addSubject, bulkAddLectures, regenerateSchedule } = useStore();
  const [step, setStep] = useState(0);
  const [examDate, setExamDate] = useState(
    settings?.targetExamDate ?? addDays(toISODate(new Date()), 180),
  );
  const [hours, setHours] = useState(settings?.studyHoursPerDay ?? 8);
  const [mcqs, setMcqs] = useState(settings?.mcqsPerDay ?? 50);
  const [plan, setPlan] = useState(QUICK_PLANS[0]);
  const [selected, setSelected] = useState<string[]>(DEFAULT_SUBJECTS.map((s) => s.name));
  const [busy, setBusy] = useState(false);

  const toggle = (name: string) =>
    setSelected((prev) => (prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]));

  const finish = async () => {
    if (!settings) return;
    setBusy(true);
    try {
      const picked = DEFAULT_SUBJECTS.filter((d) => selected.includes(d.name));
      const created: Subject[] = [];
      for (const p of picked) {
        created.push(await addSubject(p.name, p.color, p.examWeight));
      }
      if (plan.lecturesPerSubject > 0) {
        // Create placeholder lecture entries so the scheduler can plan immediately.
        for (const s of created) {
          const titles = Array.from(
            { length: plan.lecturesPerSubject },
            (_, i) => `${s.name} — Lecture ${i + 1}`,
          );
          await bulkAddLectures(s.id, null, titles);
        }
      }
      await saveSettings({
        ...settings,
        targetExamDate: examDate,
        studyHoursPerDay: hours,
        mcqsPerDay: mcqs,
        onboardingDone: true,
      });
      await regenerateSchedule();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-6 p-5">
      <div className="flex items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-600 text-white">
          <Sparkles size={22} />
        </div>
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">MedTrack PG</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Let's build your study plan</p>
        </div>
      </div>

      <div className="flex gap-1.5">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-teal-500' : 'bg-slate-200 dark:bg-slate-800'}`} />
        ))}
      </div>

      {step === 0 && (
        <div className="card space-y-4 p-5">
          <div className="flex items-center gap-2 text-teal-600 dark:text-teal-400">
            <CalendarClock size={18} />
            <h2 className="font-bold">Your exam and daily commitment</h2>
          </div>
          <div>
            <label className="label">NEET-PG exam date</label>
            <input type="date" className="input" value={examDate} onChange={(e) => setExamDate(e.target.value)} />
          </div>
          <div>
            <label className="label">Study hours per day: {hours}h</label>
            <input type="range" min={2} max={14} value={hours} onChange={(e) => setHours(Number(e.target.value))} className="w-full accent-teal-600" />
          </div>
          <div>
            <label className="label">MCQs per day: {mcqs}</label>
            <input type="range" min={0} max={200} step={10} value={mcqs} onChange={(e) => setMcqs(Number(e.target.value))} className="w-full accent-teal-600" />
          </div>
          <button className="btn-primary w-full" onClick={() => setStep(1)}>Next</button>
        </div>
      )}

      {step === 1 && (
        <div className="card space-y-4 p-5">
          <div className="flex items-center gap-2 text-teal-600 dark:text-teal-400">
            <ClipboardList size={18} />
            <h2 className="font-bold">Which subjects are you studying?</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {DEFAULT_SUBJECTS.map((s) => (
              <button
                key={s.name}
                onClick={() => toggle(s.name)}
                className={`chip border transition-colors ${
                  selected.includes(s.name)
                    ? 'border-teal-600 bg-teal-600 text-white'
                    : 'border-slate-300 bg-transparent text-slate-600 dark:border-slate-700 dark:text-slate-300'
                }`}
              >
                {selected.includes(s.name) && <Check size={12} />}
                {s.name}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button className="btn-secondary flex-1" onClick={() => setStep(0)}>Back</button>
            <button className="btn-primary flex-1" disabled={selected.length === 0} onClick={() => setStep(2)}>Next</button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="card space-y-4 p-5">
          <h2 className="font-bold">Add your lectures now?</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            We can create placeholder lectures you can rename later, or you can add your real lecture list yourself in the Lectures tab.
          </p>
          <div className="space-y-2">
            {QUICK_PLANS.map((p) => (
              <button
                key={p.id}
                onClick={() => setPlan(p)}
                className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors ${
                  plan.id === p.id
                    ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/40'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <span>{p.label}</span>
                {plan.id === p.id && <Check size={16} className="text-teal-600" />}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button className="btn-secondary flex-1" onClick={() => setStep(1)}>Back</button>
            <button className="btn-primary flex-1" disabled={busy} onClick={finish}>
              {busy ? 'Building plan…' : 'Create my plan'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
