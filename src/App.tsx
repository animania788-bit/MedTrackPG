import { useEffect, useMemo, useState } from 'react';
import { Brain, CalendarDays, BellRing, Focus as FocusIcon, LayoutDashboard, PlayCircle, Settings as SettingsIcon, ShieldOff, Video, BookOpenCheck } from 'lucide-react';
import { StoreProvider, useStore } from '@/lib/store';
import { applyTheme } from '@/lib/theme';
import Onboarding from '@/components/Onboarding';
import Dashboard from '@/pages/Dashboard';
import MySchedule from '@/pages/MySchedule';
import Lectures from '@/pages/Lectures';
import SettingsPage from '@/pages/Settings';
import AIStudy from '@/pages/AIStudy';
import Focus from '@/pages/Focus';
import Alarms from '@/pages/Alarms';
import AppBlocker from '@/pages/AppBlocker';
import QuestionBank from '@/pages/QuestionBank';
import { todayLocalISO } from '@/lib/types';
import { loadAlarms, startAlarmLoop } from '@/lib/alarm';
import type { Alarm } from '@/lib/types';

type Tab = 'dashboard' | 'schedule' | 'lectures' | 'ai' | 'focus' | 'alarms' | 'blocker' | 'qbank' | 'settings';

const TABS: { id: Tab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'schedule', label: 'Schedule', icon: CalendarDays },
  { id: 'lectures', label: 'Lectures', icon: Video },
  { id: 'focus', label: 'Focus', icon: FocusIcon },
  { id: 'ai', label: 'AI Study', icon: Brain },
  { id: 'alarms', label: 'Alarms', icon: BellRing },
  { id: 'blocker', label: 'Blocker', icon: ShieldOff },
  { id: 'qbank', label: 'QBank', icon: BookOpenCheck },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];

function Shell() {
  const { ready, loadError, settings, tasks, regenerateSchedule } = useStore();
  const [tab, setTab] = useState<Tab>('dashboard');

  // Apply theme whenever it changes
  useEffect(() => {
    if (settings) applyTheme(settings.theme);
  }, [settings?.theme]); // eslint-disable-line react-hooks/exhaustive-deps

  // Daily redistribution: when the day changes or app opens, roll missed tasks forward
  // and fill newly visible days. Runs once per app open.
  useEffect(() => {
    if (!ready || !settings?.onboardingDone) return;
    regenerateSchedule();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, settings?.onboardingDone]);

  const today = todayLocalISO();
  const todayTasks = useMemo(() => tasks.filter((t) => t.date === today), [tasks, today]);

  // Keep reminder polling alive while the user navigates between app sections.
  // It still cannot guarantee delivery after Android closes/suspends the PWA.
  useEffect(() => {
    const stop = startAlarmLoop(
      async () => (await loadAlarms()).filter((alarm) => alarm.enabled),
      (alarm: Alarm) => window.dispatchEvent(new CustomEvent<Alarm>('medtrack:alarm-fired', { detail: alarm })),
    );
    return stop;
  }, []);

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex items-center gap-2 text-slate-400">
          <PlayCircle size={20} className="animate-pulse" />
          <span className="text-sm font-medium">Loading MedTrack PG…</span>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-2xl font-extrabold">MedTrack PG could not open its database</h1>
        <p className="text-base text-slate-500">Your saved data has not been intentionally deleted. Close other MedTrack tabs, then reload the app. Database error: {loadError}</p>
        <button className="btn-primary" onClick={() => window.location.reload()}>Reload application</button>
      </div>
    );
  }

  if (!settings?.onboardingDone) {
    return <Onboarding />;
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-5xl flex-col">
      <main className="flex-1 p-4 pb-24">
        {tab === 'dashboard' && <Dashboard todayTasks={todayTasks} onOpenSchedule={() => setTab('schedule')} />}
        {tab === 'schedule' && <MySchedule />}
        {tab === 'lectures' && <Lectures />}
        {tab === 'focus' && <Focus />}
        {tab === 'ai' && <AIStudy />}
        {tab === 'alarms' && <Alarms />}
        {tab === 'blocker' && <AppBlocker />}
        {tab === 'qbank' && <QuestionBank />}
        {tab === 'settings' && <SettingsPage />}
      </main>

      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-5xl">
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold transition-colors ${
                  active ? 'text-teal-600 dark:text-teal-400' : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'
                }`}
              >
                <Icon size={22} strokeWidth={active ? 2.4 : 2} />
                {label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
