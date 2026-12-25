import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Coffee, Download, Pause, Play, ShieldCheck, TimerReset } from 'lucide-react';
import { ProgressRing, SectionTitle } from '@/components/ui';
import { useStore } from '@/lib/store';
import { FOCUS_CONFIG, formatClock } from '@/lib/focus';
import { getAll, getRecord, put, remove } from '@/lib/db';
import { formatMinutes, todayLocalISO, uid } from '@/lib/types';
import { downloadCSV } from '@/lib/csv';
import type { ActiveFocus, StudyReward } from '@/lib/types';

function isoDateOf(timestamp: number): string {
  const date = new Date(timestamp);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isoWeekKey(timestamp: number): string {
  const date = new Date(timestamp);
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export default function Focus() {
  const { sessions, logSession, settings } = useStore();
  const [minutes, setMinutes] = useState(settings?.focus.studyMinutes ?? FOCUS_CONFIG.defaultPreset);
  const [active, setActive] = useState<ActiveFocus | null>(null);
  const [remaining, setRemaining] = useState(minutes * 60);
  const [rewards, setRewards] = useState<StudyReward[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const activeRef = useRef<ActiveFocus | null>(null);
  const recoveringRef = useRef(false);
  const completingRef = useRef(false);
  const strictMode = settings?.focus.strictMode ?? true;
  const rewardThreshold = Math.max(1, settings?.focus.studyMinutes ?? 60);
  const rewardDuration = Math.max(1, settings?.focus.breakMinutes ?? 25);

  const persistActive = useCallback(async (next: ActiveFocus | null) => {
    activeRef.current = next;
    setActive(next);
    if (next) {
      const left = next.deadlineAt ? Math.max(0, Math.ceil((next.deadlineAt - Date.now()) / 1000)) : next.remainingSeconds;
      setRemaining(left);
      await put('activeFocus', next);
    } else {
      await remove('activeFocus', 'active');
    }
  }, []);

  const refreshRewards = useCallback(async () => {
    const all = await getAll('rewards');
    all.sort((a, b) => a.milestoneMinutes - b.milestoneMinutes);
    setRewards(all);
  }, []);

  const unlockMilestoneRewards = useCallback(async () => {
    const allSessions = await getAll('studySessions');
    const trackedFocusMinutes = allSessions
      .filter((session) => session.kind === 'focus' && !session.interrupted)
      .reduce((sum, session) => sum + session.minutes, 0);
    const milestones = Math.floor(trackedFocusMinutes / rewardThreshold);
    const existing = await getAll('rewards');
    const existingIds = new Set(existing.map((reward) => reward.id));
    const additions: StudyReward[] = [];
    for (let index = 1; index <= milestones; index++) {
      const id = `focus-reward-${rewardThreshold}-${index}`;
      if (existingIds.has(id)) continue;
      additions.push({
        id,
        milestoneMinutes: rewardThreshold * index,
        durationMinutes: rewardDuration,
        status: 'available',
        createdAt: Date.now(),
      });
    }
    for (const reward of additions) await put('rewards', reward);
    await refreshRewards();
  }, [refreshRewards, rewardDuration, rewardThreshold]);

  const finishFocus = useCallback(async (focus: ActiveFocus) => {
    if (completingRef.current) return;
    completingRef.current = true;
    try {
      const now = Date.now();
      const elapsed = Math.min(
        focus.durationSeconds * 1000,
        focus.elapsedBeforeSegmentMs + (focus.segmentStartedAt ? Math.max(0, now - focus.segmentStartedAt) : 0),
      );
      const loggedMinutes = Math.max(1, Math.round(elapsed / 60000));
      if (focus.startedAt) {
        await logSession({
          id: focus.sessionId ?? `focus-${focus.startedAt}`,
          startAt: focus.startedAt,
          endAt: now,
          minutes: loggedMinutes,
          kind: 'focus',
          interrupted: false,
          taskId: null,
          subjectId: null,
        });
      }
      await persistActive(null);
      await unlockMilestoneRewards();
    } finally {
      completingRef.current = false;
    }
  }, [logSession, persistActive, unlockMilestoneRewards]);

  const finishBreak = useCallback(async (breakState: ActiveFocus) => {
    if (completingRef.current) return;
    completingRef.current = true;
    try {
      const now = Date.now();
      const elapsed = Math.min(
        breakState.durationSeconds * 1000,
        breakState.elapsedBeforeSegmentMs + (breakState.segmentStartedAt ? Math.max(0, now - breakState.segmentStartedAt) : 0),
      );
      if (breakState.startedAt) {
        await logSession({
          id: breakState.sessionId ?? `break-${breakState.startedAt}`,
          startAt: breakState.startedAt,
          endAt: now,
          minutes: Math.max(1, Math.round(elapsed / 60000)),
          kind: 'break',
          interrupted: false,
          taskId: null,
          subjectId: null,
        });
      }
      if (breakState.rewardId) {
        const reward = await getRecord('rewards', breakState.rewardId);
        if (reward) {
          await put('rewards', { ...reward, status: 'used', usedAt: now });
          await refreshRewards();
        }
      }
      await persistActive(null);
    } finally {
      completingRef.current = false;
    }
  }, [logSession, persistActive, refreshRewards]);

  const recoverStaleSession = useCallback(async (saved: ActiveFocus) => {
    if (recoveringRef.current) return;
    recoveringRef.current = true;
    try {
      const verifiedUntil = saved.updatedAt || saved.startedAt || Date.now();
      if (saved.phase === 'focus' && saved.startedAt) {
        const verifiedMinutes = Math.max(0, Math.floor((verifiedUntil - saved.startedAt) / 60000));
        if (verifiedMinutes > 0) {
          await logSession({ id: saved.sessionId ?? `focus-${saved.startedAt}`, startAt: saved.startedAt, endAt: verifiedUntil, minutes: verifiedMinutes, kind: 'focus', interrupted: true, taskId: null, subjectId: null });
        }
      }
      if ((saved.phase === 'break' || saved.phase === 'paused-break') && saved.rewardId) {
        const reward = await getRecord('rewards', saved.rewardId);
        if (reward) await put('rewards', { ...reward, status: 'available', usedAt: null });
      }
      await remove('activeFocus', 'active');
      activeRef.current = null;
      setActive(null);
      await refreshRewards();
    } finally {
      recoveringRef.current = false;
    }
  }, [logSession, refreshRewards]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [saved, savedRewards] = await Promise.all([
          getRecord('activeFocus', 'active'),
          getAll('rewards'),
        ]);
        if (cancelled) return;
        savedRewards.sort((a, b) => a.milestoneMinutes - b.milestoneMinutes);
        setRewards(savedRewards);
        if (saved) {
          // A long gap with no saved heartbeat means Android/browser suspended or
          // killed the app. Count only until the last heartbeat and do not award a break.
          const stale = (saved.phase === 'focus' || saved.phase === 'break') && Date.now() - saved.updatedAt > 45000;
          if (stale) {
            await recoverStaleSession(saved);
            await unlockMilestoneRewards();
            return;
          }
          const left = saved.deadlineAt
            ? Math.max(0, Math.ceil((saved.deadlineAt - Date.now()) / 1000))
            : saved.remainingSeconds;
          if (left <= 0) {
            if (saved.phase === 'focus') await finishFocus(saved);
            else if (saved.phase === 'break') await finishBreak(saved);
          } else {
            const restored = { ...saved, remainingSeconds: left };
            activeRef.current = restored;
            setActive(restored);
            setRemaining(left);
          }
        } else {
          // Repair the rare case where a break reward was marked in progress but
          // the active timer record was not committed (e.g. app closed mid-start).
          const orphaned = savedRewards.filter((reward) => reward.status === 'in_progress');
          for (const reward of orphaned) await put('rewards', { ...reward, status: 'available', usedAt: null });
          if (orphaned.length) setRewards((prev) => prev.map((reward) =>
            orphaned.some((item) => item.id === reward.id) ? { ...reward, status: 'available', usedAt: null } : reward,
          ));
          await unlockMilestoneRewards();
        }
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => { cancelled = true; };
  }, [finishBreak, finishFocus, recoverStaleSession, unlockMilestoneRewards]);

  useEffect(() => {
    if (!active || (active.phase !== 'focus' && active.phase !== 'break')) return;
    const tick = () => {
      const latest = activeRef.current;
      if (!latest?.deadlineAt) return;
      const now = Date.now();
      if (now - latest.updatedAt > 45000) {
        void recoverStaleSession(latest);
        return;
      }
      if (now - latest.updatedAt >= 10000) {
        const heartbeat = { ...latest, updatedAt: now };
        activeRef.current = heartbeat;
        setActive(heartbeat);
        void put('activeFocus', heartbeat);
      }
      const left = Math.max(0, Math.ceil((latest.deadlineAt - now) / 1000));
      setRemaining(left);
      if (left <= 0) {
        if (latest.phase === 'focus') void finishFocus(latest);
        else void finishBreak(latest);
      }
    };
    tick();
    const interval = window.setInterval(tick, 500);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [active?.phase, active?.deadlineAt, finishBreak, finishFocus, recoverStaleSession]);

  const startFocus = async () => {
    const now = Date.now();
    const totalSeconds = minutes * 60;
    const next: ActiveFocus = {
      id: 'active',
      phase: 'focus',
      durationSeconds: totalSeconds,
      remainingSeconds: totalSeconds,
      deadlineAt: now + totalSeconds * 1000,
      startedAt: now,
      segmentStartedAt: now,
      elapsedBeforeSegmentMs: 0,
      rewardId: null,
      sessionId: uid(),
      updatedAt: now,
    };
    await persistActive(next);
  };

  const pause = async () => {
    const current = activeRef.current;
    if (!current || (current.phase !== 'focus' && current.phase !== 'break')) return;
    const now = Date.now();
    const remainingSeconds = current.deadlineAt ? Math.max(0, Math.ceil((current.deadlineAt - now) / 1000)) : current.remainingSeconds;
    const elapsedMs = current.segmentStartedAt ? Math.max(0, now - current.segmentStartedAt) : 0;
    const next: ActiveFocus = {
      ...current,
      phase: current.phase === 'focus' ? 'paused-focus' : 'paused-break',
      remainingSeconds,
      deadlineAt: null,
      segmentStartedAt: null,
      elapsedBeforeSegmentMs: current.elapsedBeforeSegmentMs + elapsedMs,
      updatedAt: now,
    };
    await persistActive(next);
  };

  const resume = async () => {
    const current = activeRef.current;
    if (!current || (current.phase !== 'paused-focus' && current.phase !== 'paused-break')) return;
    const now = Date.now();
    await persistActive({
      ...current,
      phase: current.phase === 'paused-focus' ? 'focus' : 'break',
      deadlineAt: now + current.remainingSeconds * 1000,
      segmentStartedAt: now,
      updatedAt: now,
    });
  };

  const endEarly = async () => {
    const current = activeRef.current;
    if (!current) return;
    if (!window.confirm('End this session now? It will be saved as interrupted and will not unlock a reward.')) return;
    if (current.phase === 'focus' || current.phase === 'paused-focus') {
      const now = Date.now();
      const elapsed = current.elapsedBeforeSegmentMs + (current.segmentStartedAt ? Math.max(0, now - current.segmentStartedAt) : 0);
      const loggedMinutes = Math.floor(elapsed / 60000);
      if (current.startedAt && loggedMinutes > 0) {
        await logSession({ id: current.sessionId ?? `focus-${current.startedAt}`, startAt: current.startedAt, endAt: now, minutes: loggedMinutes, kind: 'focus', interrupted: true, taskId: null, subjectId: null });
      }
    } else if (current.rewardId) {
      const reward = await getRecord('rewards', current.rewardId);
      if (reward) {
        await put('rewards', { ...reward, status: 'available', usedAt: null });
        await refreshRewards();
      }
    }
    await persistActive(null);
  };

  const startRewardBreak = async (reward: StudyReward) => {
    if (activeRef.current || reward.status !== 'available') return;
    const now = Date.now();
    const updated = { ...reward, status: 'in_progress' as const };
    await put('rewards', updated);
    await refreshRewards();
    const totalSeconds = reward.durationMinutes * 60;
    await persistActive({
      id: 'active',
      phase: 'break',
      durationSeconds: totalSeconds,
      remainingSeconds: totalSeconds,
      deadlineAt: now + totalSeconds * 1000,
      startedAt: now,
      segmentStartedAt: now,
      elapsedBeforeSegmentMs: 0,
      rewardId: reward.id,
      sessionId: uid(),
      updatedAt: now,
    });
  };

  const chooseMinutes = (value: number) => {
    if (activeRef.current) return;
    setMinutes(value);
    setRemaining(value * 60);
  };

  const today = todayLocalISO();
  const focusSessions = useMemo(() => sessions.filter((session) => session.kind === 'focus'), [sessions]);
  const reportRows = useMemo(() => {
    const daily = new Map<string, number>();
    const weekly = new Map<string, number>();
    const monthly = new Map<string, number>();
    for (const session of focusSessions) {
      const date = isoDateOf(session.startAt);
      daily.set(date, (daily.get(date) ?? 0) + session.minutes);
      const week = isoWeekKey(session.startAt);
      weekly.set(week, (weekly.get(week) ?? 0) + session.minutes);
      const month = date.slice(0, 7);
      monthly.set(month, (monthly.get(month) ?? 0) + session.minutes);
    }
    const sort = (map: Map<string, number>) => [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    return { daily: sort(daily), weekly: sort(weekly), monthly: sort(monthly) };
  }, [focusSessions]);

  const totalMinutes = focusSessions.filter((session) => !session.interrupted).reduce((sum, session) => sum + session.minutes, 0);
  const todayMinutes = reportRows.daily.find(([date]) => date === today)?.[1] ?? 0;
  const currentPhase = active?.phase ?? 'idle';
  const isPaused = currentPhase === 'paused-focus' || currentPhase === 'paused-break';
  const isBreak = currentPhase === 'break' || currentPhase === 'paused-break';
  const isRunning = currentPhase === 'focus' || currentPhase === 'break';
  const progress = active ? Math.max(0, Math.min(100, ((active.durationSeconds - remaining) / active.durationSeconds) * 100)) : 0;
  const availableRewards = rewards.filter((reward) => reward.status === 'available');

  if (!hydrated) return <div className="card p-6 text-center text-base text-slate-500">Restoring focus session…</div>;

  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">Deep work</p>
        <h1 className="text-2xl font-extrabold tracking-tight">Focus Mode</h1>
        <p className="text-base text-slate-500 dark:text-slate-400">Sessions are saved locally and can resume after reopening the app.</p>
      </header>

      <section className="card flex flex-col items-center gap-4 p-6">
        <ProgressRing
          percent={progress}
          size={210}
          stroke={15}
          label={<span className="text-3xl font-extrabold tabular-nums">{formatClock(remaining)}</span>}
          sub={isBreak ? 'reward break' : currentPhase === 'paused-focus' ? 'paused focus' : currentPhase === 'focus' ? 'studying' : 'ready'}
        />
        {!active && <div className="flex flex-wrap justify-center gap-2">{FOCUS_CONFIG.presets.map((preset) => (
          <button key={preset} className={`btn-secondary px-4 ${minutes === preset ? 'ring-2 ring-teal-500' : ''}`} onClick={() => chooseMinutes(preset)}>{preset} min</button>
        ))}</div>}
        {!active && <p className="text-sm text-slate-500">Reward unlock: {rewardThreshold} completed focus minutes → {rewardDuration}-minute break.</p>}

        {!active && <button className="btn-primary" onClick={() => void startFocus()}><Play size={17} /> Start {minutes}-minute session</button>}
        {isRunning && !strictMode && <button className="btn-secondary" onClick={() => void pause()}><Pause size={17} /> Pause</button>}
        {isPaused && <button className="btn-primary" onClick={() => void resume()}><Play size={17} /> Resume</button>}
        {active && <button className="btn-danger" onClick={() => void endEarly()}><TimerReset size={17} /> End early</button>}
        {isBreak && <p className="flex items-center gap-2 text-sm text-sky-600 dark:text-sky-400"><Coffee size={16} /> Reward break is running. It will be marked used when its timer ends.</p>}
        {strictMode && active?.phase === 'focus' && <p className="text-sm text-amber-600 dark:text-amber-400">Strict mode: pause is disabled inside MedTrack. Android cannot be prevented from closing or switching away from the app.</p>}
      </section>

      <section className="card space-y-3 p-4">
        <div className="flex items-center gap-2"><ShieldCheck size={19} className="text-teal-600" /><h2 className="font-bold">Study rewards</h2></div>
        <p className="text-sm text-slate-500 dark:text-slate-400">Completed, non-interrupted timer sessions unlock break rewards. This records timer completion; it cannot verify that you were continuously studying.</p>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800"><p className="text-xl font-extrabold">{rewards.length}</p><p className="text-xs text-slate-500">Earned</p></div>
          <div className="rounded-xl bg-emerald-50 p-3 dark:bg-emerald-950/30"><p className="text-xl font-extrabold text-emerald-700 dark:text-emerald-300">{availableRewards.length}</p><p className="text-xs text-slate-500">Unused</p></div>
          <div className="rounded-xl bg-sky-50 p-3 dark:bg-sky-950/30"><p className="text-xl font-extrabold text-sky-700 dark:text-sky-300">{rewards.filter((reward) => reward.status === 'used').length}</p><p className="text-xs text-slate-500">Used</p></div>
        </div>
        {availableRewards.length ? <div className="space-y-2">{availableRewards.map((reward) => (
          <div key={reward.id} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <div className="min-w-0 flex-1"><p className="font-semibold">{reward.durationMinutes}-minute break</p><p className="text-xs text-slate-500">Unlocked at {reward.milestoneMinutes} completed focus minutes</p></div>
            <button className="btn-primary px-3 py-2 text-sm" disabled={!!active} onClick={() => void startRewardBreak(reward)}>Use reward</button>
          </div>
        ))}</div> : <p className="text-sm text-slate-500">No unused rewards yet. Complete a full focus session to build study time toward the next reward.</p>}
        {rewards.filter((reward) => reward.status === 'in_progress').length > 0 && <p className="text-sm text-amber-600">A break reward is currently in progress.</p>}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <SectionTitle>Study reports</SectionTitle>
          <button className="btn-secondary px-3 py-2 text-xs" onClick={() => downloadCSV(`medtrack-study-hours-${todayLocalISO()}.csv`, [
            ['Period', 'Date / week / month', 'Focus minutes'],
            ...reportRows.daily.map(([label, value]) => ['Daily', label, value]),
            ...reportRows.weekly.map(([label, value]) => ['Weekly', label, value]),
            ...reportRows.monthly.map(([label, value]) => ['Monthly', label, value]),
          ])}><Download size={14} /> Export CSV</button>
        </div>
        <div className="card mb-3 p-4"><p className="text-sm text-slate-500">Today</p><p className="text-2xl font-extrabold">{formatMinutes(todayMinutes)}</p><p className="text-sm text-slate-500">All-time completed focus: {formatMinutes(totalMinutes)}</p></div>
        <ReportTable title="Daily · last 7 records" rows={reportRows.daily.slice(0, 7)} />
        <ReportTable title="Weekly · last 6 records" rows={reportRows.weekly.slice(0, 6)} />
        <ReportTable title="Monthly · last 6 records" rows={reportRows.monthly.slice(0, 6)} />
      </section>
    </div>
  );
}

function ReportTable({ title, rows }: { title: string; rows: [string, number][] }) {
  if (!rows.length) return null;
  return <div className="card mb-3 p-4"><p className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-400">{title}</p><ul className="space-y-1.5">{rows.map(([label, mins]) => <li key={label} className="flex items-center justify-between gap-3 text-sm"><span className="text-slate-600 dark:text-slate-300">{label}</span><span className="font-semibold">{formatMinutes(mins)}</span></li>)}</ul></div>;
}
