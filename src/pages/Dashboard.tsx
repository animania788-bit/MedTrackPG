import { useEffect, useMemo, useState } from 'react';
import {
  AlarmClock,
  Brain,
  Download,
  CheckCircle2,
  Circle,
  Clock,
  Flame,
  ListChecks,
  Play,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Timer,
} from 'lucide-react';
import { useStore } from '@/lib/store';
import { getAll } from '@/lib/db';
import { appGuard, isNativeAndroid, type AppGuardStatus, type UsageToday } from '@/lib/appguard';
import type { GeneratedMCQ } from '@/lib/types';
import { ProgressRing, SectionTitle, StatCard, EmptyState } from '@/components/ui';
import { daysBetween, formatMinutes, todayLocalISO } from '@/lib/types';
import type { ScheduleTask } from '@/lib/types';
import { downloadCSV } from '@/lib/csv';

const TYPE_META: Record<ScheduleTask['type'], { icon: typeof Play; label: string }> = {
  lecture: { icon: Play, label: 'Lecture' },
  mcq: { icon: ListChecks, label: 'MCQs' },
  revision: { icon: RefreshCw, label: 'Revision' },
  anki: { icon: Brain, label: 'Flashcards' },
};

export default function Dashboard({ todayTasks, onOpenSchedule, onOpenQuestionBank, onOpenFocus, onOpenAIStudy }: { todayTasks: ScheduleTask[]; onOpenSchedule: () => void; onOpenQuestionBank: () => void; onOpenFocus: () => void; onOpenAIStudy: () => void }) {
  const { subjects, lectures, sessions, settings, completeTask, postponeTask } = useStore();
  const [savedMCQs, setSavedMCQs] = useState<GeneratedMCQ[]>([]);
  const [guardStatus, setGuardStatus] = useState<AppGuardStatus | null>(null);
  const [usage, setUsage] = useState<UsageToday | null>(null);
  const native = isNativeAndroid();

  useEffect(() => {
    let active = true;
    appGuard.getStatus().then((s) => { if (active) setGuardStatus(s); }).catch(() => undefined);
    appGuard.getUsageToday().then((u) => { if (active) setUsage(u); }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    getAll('generatedMCQs').then((items) => { if (active) setSavedMCQs(items); }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const stats = useMemo(() => {
    const done = todayTasks.filter((t) => t.status === 'done');
    const pending = todayTasks.filter((t) => t.status === 'pending');
    const mcqTarget = todayTasks.reduce((a, t) => a + (t.mcqTarget ?? 0), 0);
    const todayMinutes = todayTasks.reduce((a, t) => a + t.durationMinutes, 0);
    const doneMinutes = done.reduce((a, t) => a + t.durationMinutes, 0);
    const today = todayLocalISO();
    const studiedToday = sessions
      .filter((s) => s.kind === 'focus' && new Date(s.startAt).toDateString() === new Date().toDateString())
      .reduce((a, s) => a + s.minutes, 0);

    // streak: consecutive days (ending today/yesterday) with >=1 done task
    const doneDates = new Set(
      sessions.filter((s) => s.kind === 'focus' && !s.interrupted).map((s) => new Date(s.startAt).toDateString()),
    );
    let streak = 0;
    const cur = new Date();
    if (!doneDates.has(cur.toDateString())) cur.setDate(cur.getDate() - 1);
    while (doneDates.has(cur.toDateString())) {
      streak++;
      cur.setDate(cur.getDate() - 1);
    }

    const percent = todayTasks.length ? Math.round((done.length / todayTasks.length) * 100) : 0;
    const completedLectures = lectures.filter((l) => l.status === 'completed').length;
    const nextTask = pending[0];
    const weeklyStudy = Array.from({ length: 7 }, (_, index) => {
      const date = new Date();
      date.setHours(0, 0, 0, 0);
      date.setDate(date.getDate() - (6 - index));
      const minutes = sessions.filter((session) => {
        const start = new Date(session.startAt);
        return session.kind === 'focus' && start.toDateString() === date.toDateString() && !session.interrupted;
      }).reduce((sum, session) => sum + session.minutes, 0);
      return { label: date.toLocaleDateString(undefined, { weekday: 'short' }), minutes };
    });
    return {
      done, pending, mcqTarget, todayMinutes, doneMinutes, studiedToday,
      streak, percent, completedLectures, nextTask,
      totalLectures: lectures.length,
      daysLeft: settings ? Math.max(0, daysBetween(today, settings.targetExamDate)) : 0,
      dailyTargetMinutes: settings ? settings.studyHoursPerDay * 60 : 0,
      weeklyStudy,
    };
  }, [todayTasks, sessions, lectures, settings]);

  const subjectProgress = useMemo(() => subjects.map((subject) => {
    const rows = lectures.filter((lecture) => lecture.subjectId === subject.id);
    const completed = rows.filter((lecture) => lecture.status === 'completed').length;
    return { id: subject.id, name: subject.name, color: subject.color, total: rows.length, completed, percent: rows.length ? Math.round((completed / rows.length) * 100) : 0 };
  }).filter((subject) => subject.total > 0).sort((a, b) => a.name.localeCompare(b.name)), [subjects, lectures]);

  const mcqAttempts = savedMCQs.reduce((sum, item) => sum + (item.attemptCount ?? 0), 0);
  const mcqCorrect = savedMCQs.reduce((sum, item) => sum + (item.correctCount ?? 0), 0);
  const mcqAccuracy = mcqAttempts ? Math.round((mcqCorrect / mcqAttempts) * 100) : 0;
  const maxWeeklyMinutes = Math.max(60, ...stats.weeklyStudy.map((day) => day.minutes));
  const focusSessionsToday = sessions.filter(
    (s) => s.kind === 'focus' && !s.interrupted && new Date(s.startAt).toDateString() === new Date().toDateString(),
  ).length;
  const blockerArmed = !!(guardStatus?.enforcementEnabled && guardStatus?.usageAccessGranted && guardStatus?.accessibilityServiceEnabled);

  if (!settings) return null;

  const totalDone = stats.done.length;
  const examDate = settings.targetExamDate;

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}
          </p>
          <h1 className="text-2xl font-extrabold tracking-tight">
            {stats.percent === 100 ? 'Target smashed. Rest up.' : totalDone > 0 ? "You're on track — keep going" : "Let's get today done"}
          </h1>
        </div>
        <div className="flex flex-col items-center rounded-2xl bg-rose-50 px-3 py-2 text-center dark:bg-rose-950/40">
          <span className="text-[10px] font-bold uppercase tracking-wide text-rose-500">Exam in</span>
          <span className="text-xl font-extrabold text-rose-600 dark:text-rose-400">{stats.daysLeft}</span>
          <span className="text-[10px] font-medium text-rose-400">days</span>
        </div>
      </header>

      <section aria-label="Quick study actions" className="grid grid-cols-3 gap-2">
        <button onClick={onOpenQuestionBank} className="group flex min-w-0 flex-col items-start gap-2 rounded-2xl border border-teal-100 bg-gradient-to-br from-teal-50 to-white p-3 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-teal-300 hover:shadow-md active:scale-[0.98] dark:border-teal-900/70 dark:from-teal-950/60 dark:to-slate-900">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm"><ListChecks size={19} /></span>
          <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">Practice MCQs</span>
          <span className="text-[10px] leading-tight text-slate-500 dark:text-slate-400">Question bank</span>
        </button>
        <button onClick={onOpenFocus} className="group flex min-w-0 flex-col items-start gap-2 rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50 to-white p-3 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md active:scale-[0.98] dark:border-sky-900/70 dark:from-sky-950/50 dark:to-slate-900">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-600 text-white shadow-sm"><Timer size={19} /></span>
          <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">Focus now</span>
          <span className="text-[10px] leading-tight text-slate-500 dark:text-slate-400">Start a session</span>
        </button>
        <button onClick={onOpenAIStudy} className="group flex min-w-0 flex-col items-start gap-2 rounded-2xl border border-violet-100 bg-gradient-to-br from-violet-50 to-white p-3 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-violet-300 hover:shadow-md active:scale-[0.98] dark:border-violet-900/70 dark:from-violet-950/50 dark:to-slate-900">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-600 text-white shadow-sm"><Sparkles size={19} /></span>
          <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">AI Study</span>
          <span className="text-[10px] leading-tight text-slate-500 dark:text-slate-400">Study tools</span>
        </button>
      </section>

      {/* Progress ring + hours */}
      <div className="card flex items-center gap-5 p-5">
        <ProgressRing
          percent={stats.percent}
          label={stats.percent === 100 ? <CheckCircle2 size={26} className="text-teal-500" /> : undefined}
          sub="today"
        />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-semibold">Study time</span>
            <span className="text-sm font-bold tabular-nums text-teal-600 dark:text-teal-400">
              {formatMinutes(stats.studiedToday)} / {formatMinutes(stats.dailyTargetMinutes)}
            </span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-400 transition-all duration-700"
              style={{ width: `${Math.min(100, (stats.studiedToday / Math.max(1, stats.dailyTargetMinutes)) * 100)}%` }}
            />
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Flame size={13} className="text-amber-500" /> {stats.streak} day streak
            </span>
            <span className="inline-flex items-center gap-1">
              <ListChecks size={13} /> {stats.mcqTarget} MCQs planned
            </span>
          </div>
        </div>
      </div>

      {/* START STUDYING NOW */}
      {stats.nextTask ? (
        <button
          onClick={onOpenSchedule}
          className="group relative w-full overflow-hidden rounded-2xl bg-teal-600 p-5 text-left text-white shadow-lg shadow-teal-600/20 transition-all hover:bg-teal-500 active:scale-[0.99]"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-widest text-teal-200">Up next · open schedule</p>
              <p className="truncate text-lg font-bold">{stats.nextTask.title}</p>
              <p className="text-sm text-teal-100">
                {TYPE_META[stats.nextTask.type].label} · {formatMinutes(stats.nextTask.durationMinutes)}
              </p>
            </div>
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/15 backdrop-blur transition-transform group-hover:scale-105">
              <Play size={26} fill="currentColor" />
            </div>
          </div>
        </button>
      ) : (
        <div className="card flex items-center gap-3 border-emerald-300 bg-emerald-50 p-5 dark:border-emerald-800 dark:bg-emerald-950/40">
          <CheckCircle2 className="shrink-0 text-emerald-500" size={28} />
          <div>
            <p className="font-bold text-emerald-700 dark:text-emerald-300">All tasks done for today</p>
            <p className="text-sm text-emerald-600/80 dark:text-emerald-400/80">
              You've earned your rest. Come back tomorrow — your plan is already set.
            </p>
          </div>
        </div>
      )}

      {/* Today's tasks */}
      <section>
        <SectionTitle>Today's plan ({totalDone}/{todayTasks.length})</SectionTitle>
        {todayTasks.length === 0 ? (
          <EmptyState
            icon={<Sparkles size={32} />}
            title="No tasks for today"
            hint="Open Settings and tap 'Rebuild schedule' to plan your pending lectures."
          />
        ) : (
          <ul className="space-y-2">
            {todayTasks.map((t) => {
              const Icon = t.status === 'done' ? CheckCircle2 : Circle;
              const subj = subjects.find((s) => s.id === t.subjectId);
              return (
                <li key={t.id} className={`card flex items-center gap-3 p-3.5 transition-opacity ${t.status === 'done' ? 'opacity-55' : ''}`}>
                  <button
                    onClick={() => (t.status === 'done' ? undefined : completeTask(t.id))}
                    aria-label={t.status === 'done' ? 'Completed' : 'Mark done'}
                    className="shrink-0"
                  >
                    <Icon
                      size={24}
                      className={t.status === 'done' ? 'text-emerald-500' : 'text-slate-300 hover:text-teal-500 dark:text-slate-600'}
                    />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={`truncate text-sm font-semibold ${t.status === 'done' ? 'line-through' : ''}`}>{t.title}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1"><TypeIcon name={t.type} />{formatMinutes(t.durationMinutes)}</span>
                      {subj && <span className="chip" style={{ backgroundColor: `${subj.color}1a`, color: subj.color }}>{subj.name}</span>}
                      {(t.postponeCount ?? 0) > 0 && (
                        <span className="chip bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400">
                          postponed ×{t.postponeCount}
                        </span>
                      )}
                    </div>
                  </div>
                  {t.status === 'pending' && (
                    <button onClick={() => postponeTask(t.id)} className="btn-ghost shrink-0 text-xs" title="Push to tomorrow">
                      postpone
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card space-y-3 p-4">
        <SectionTitle>Weekly focused study</SectionTitle>
        <div className="flex h-28 items-end gap-2">
          {stats.weeklyStudy.map((day) => (
            <div key={day.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <span className="text-[10px] tabular-nums text-slate-400">{day.minutes ? `${Math.round(day.minutes / 60 * 10) / 10}h` : '—'}</span>
              <div className="w-full rounded-t-md bg-teal-500/85" style={{ height: `${Math.max(day.minutes ? 5 : 2, (day.minutes / maxWeeklyMinutes) * 76)}px` }} />
              <span className="text-[10px] font-medium text-slate-400">{day.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Quick stats */}
      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <SectionTitle>Overview</SectionTitle>
          <button className="btn-secondary px-3 py-2 text-xs" onClick={() => downloadCSV(`medtrack-report-${todayLocalISO()}.csv`, [
            ['Metric', 'Value'],
            ['Focus minutes today', stats.studiedToday],
            ['Daily study target minutes', stats.dailyTargetMinutes],
            ['Completed lectures', stats.completedLectures],
            ['Total lectures', stats.totalLectures],
            ['MCQ attempts', mcqAttempts],
            ['MCQ correct answers', mcqCorrect],
            ['MCQ accuracy percent', mcqAccuracy],
            ['Revisions completed today', todayTasks.filter((task) => task.type === 'revision' && task.status === 'done').length],
            ['Revisions planned today', todayTasks.filter((task) => task.type === 'revision').length],
            [],
            ['Subject', 'Completed lectures', 'Total lectures', 'Progress percent'],
            ...subjectProgress.map((subject) => [subject.name, subject.completed, subject.total, subject.percent]),
            [],
            ['Weekday', 'Focus minutes'],
            ...stats.weeklyStudy.map((day) => [day.label, day.minutes]),
          ])}><Download size={14} /> Export report</button>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard label="Lectures done" value={`${stats.completedLectures}/${stats.totalLectures}`} icon={<Play size={18} />} />
          <StatCard label="Lectures left" value={stats.totalLectures - stats.completedLectures} icon={<Clock size={18} />} tone="warning" />
          <StatCard label="Today's tasks" value={`${totalDone}/${todayTasks.length}`} icon={<CheckCircle2 size={18} />} tone="success" />
          <StatCard label="Day target" value={formatMinutes(stats.todayMinutes)} icon={<AlarmClock size={18} />} />
          <StatCard label="MCQs attempted" value={mcqAttempts} icon={<ListChecks size={18} />} />
          <StatCard label="MCQ accuracy" value={`${mcqAccuracy}%`} icon={<CheckCircle2 size={18} />} tone={mcqAccuracy >= 70 ? 'success' : 'default'} />
          <StatCard
            label="Screen time today"
            value={native && usage?.permissionGranted ? formatMinutes(usage.totalMinutes) : '—'}
            icon={<Timer size={18} />}
          />
          <StatCard label="Focus sessions" value={focusSessionsToday} icon={<Flame size={18} />} />
          <StatCard
            label="Time saved"
            value={formatMinutes(stats.studiedToday)}
            icon={<Sparkles size={18} />}
            tone="success"
          />
          <StatCard
            label="Blocking"
            value={native ? (blockerArmed ? 'Active' : guardStatus?.enforcementEnabled ? 'Permissions needed' : 'Off') : 'N/A'}
            icon={blockerArmed ? <ShieldCheck size={18} /> : <ShieldOff size={18} />}
            tone={blockerArmed ? 'success' : 'default'}
          />
        </div>
      </section>

      {subjectProgress.length > 0 && <section className="card space-y-3 p-4">
        <SectionTitle>Subject-wise lecture progress</SectionTitle>
        {subjectProgress.map((subject) => <div key={subject.id} className="space-y-1.5">
          <div className="flex items-center justify-between gap-3 text-sm"><span className="font-medium">{subject.name}</span><span className="tabular-nums text-slate-500">{subject.completed}/{subject.total} · {subject.percent}%</span></div>
          <div className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full" style={{ width: `${subject.percent}%`, backgroundColor: subject.color }} /></div>
        </div>)}
      </section>}

      <p className="pb-2 text-center text-xs text-slate-400">
        Exam: {new Date(examDate + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}
        {native
          ? ' · Screen time and blocking run natively on this device; data never leaves it.'
          : ' · Screen-time and app-blocking stats appear when the Android app is installed.'}
      </p>
    </div>
  );
}

function TypeIcon({ name }: { name: ScheduleTask['type'] }) {
  const Icon = TYPE_META[name].icon;
  return <Icon size={13} />;
}
