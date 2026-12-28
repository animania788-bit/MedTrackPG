import { useEffect, useMemo, useState } from 'react';
import {
  Brain, CalendarDays, BellRing, Focus as FocusIcon, LayoutDashboard,
  PlayCircle, Settings as SettingsIcon, ShieldOff, Video, BookOpenCheck,
  Grid3X3, Stethoscope, X,
} from 'lucide-react';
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

const TABS: { id: Tab; label: string; icon: typeof LayoutDashboard; description: string }[] = [
  { id: 'dashboard', label: 'Home', icon: LayoutDashboard, description: 'Daily progress and study overview' },
  { id: 'schedule', label: 'Plan', icon: CalendarDays, description: 'Your daily study schedule' },
  { id: 'lectures', label: 'Lectures', icon: Video, description: 'Lecture library and progress' },
  { id: 'focus', label: 'Focus', icon: FocusIcon, description: 'Focused study timer' },
  { id: 'ai', label: 'AI Study', icon: Brain, description: 'AI-assisted study tools' },
  { id: 'alarms', label: 'Alarms', icon: BellRing, description: 'Study reminders' },
  { id: 'blocker', label: 'App Blocker', icon: ShieldOff, description: 'Distraction controls' },
  { id: 'qbank', label: 'Question Bank', icon: BookOpenCheck, description: 'MCQs, PYQs and explanations' },
  { id: 'settings', label: 'Settings', icon: SettingsIcon, description: 'App preferences and data' },
];

const PRIMARY_TABS: Tab[] = ['dashboard', 'schedule', 'qbank', 'lectures'];

function Shell() {
  const { ready, loadError, settings, tasks, regenerateSchedule } = useStore();
  const [tab, setTab] = useState<Tab>('dashboard');
  const [moreOpen, setMoreOpen] = useState(false);

  const openTab = (next: Tab) => {
    setTab(next);
    setMoreOpen(false);
  };

  useEffect(() => {
    if (settings) applyTheme(settings.theme);
  }, [settings?.theme]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready || !settings?.onboardingDone) return;
    regenerateSchedule();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, settings?.onboardingDone]);

  const today = todayLocalISO();
  const todayTasks = useMemo(() => tasks.filter((t) => t.date === today), [tasks, today]);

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

  if (!settings?.onboardingDone) return <Onboarding />;

  const moreTabs = TABS.filter(({ id }) => !PRIMARY_TABS.includes(id));
  const currentLabel = TABS.find((item) => item.id === tab)?.label ?? 'Home';

  return (
    <div className="mx-auto flex min-h-screen max-w-5xl flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-slate-100/90 px-4 py-3 backdrop-blur-xl dark:border-slate-800/80 dark:bg-slate-950/90">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-500 to-cyan-600 text-white shadow-md shadow-teal-600/20">
              <Stethoscope size={21} strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold tracking-tight text-slate-900 dark:text-white">MedTrack PG</p>
              <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">MBBS • NEET-PG study workspace</p>
            </div>
          </div>
          <div className="rounded-full border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-700 dark:border-teal-900 dark:bg-teal-950/60 dark:text-teal-300">
            {currentLabel}
          </div>
        </div>
      </header>

      <main className="flex-1 p-4 pb-28 pt-5">
        {tab === 'dashboard' && <Dashboard todayTasks={todayTasks} onOpenSchedule={() => openTab('schedule')} onOpenQuestionBank={() => openTab('qbank')} onOpenFocus={() => openTab('focus')} onOpenAIStudy={() => openTab('ai')} />}
        {tab === 'schedule' && <MySchedule />}
        {tab === 'lectures' && <Lectures />}
        {tab === 'focus' && <Focus />}
        {tab === 'ai' && <AIStudy />}
        {tab === 'alarms' && <Alarms />}
        {tab === 'blocker' && <AppBlocker />}
        {tab === 'qbank' && <QuestionBank />}
        {tab === 'settings' && <SettingsPage />}
      </main>

      <nav aria-label="Main navigation" className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/80 bg-white/95 shadow-[0_-8px_30px_rgba(15,23,42,0.06)] backdrop-blur-xl dark:border-slate-800/80 dark:bg-slate-900/95">
        {moreOpen && (
          <div className="absolute inset-x-3 bottom-full mb-3 rounded-3xl border border-slate-200 bg-white/95 p-3 shadow-2xl shadow-slate-900/15 backdrop-blur-xl dark:border-slate-700 dark:bg-slate-900/95">
            <div className="mb-2 flex items-center justify-between px-1">
              <div>
                <p className="text-sm font-extrabold text-slate-900 dark:text-white">More tools</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Your study utilities and preferences</p>
              </div>
              <button onClick={() => setMoreOpen(false)} aria-label="Close menu" className="rounded-full p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {moreTabs.map(({ id, label, icon: Icon, description }) => {
                const active = tab === id;
                return (
                  <button key={id} onClick={() => openTab(id)} className={`flex min-w-0 items-center gap-3 rounded-2xl border p-3 text-left transition-all active:scale-[0.98] ${active ? 'border-teal-300 bg-teal-50 dark:border-teal-800 dark:bg-teal-950/50' : 'border-slate-100 bg-slate-50 hover:border-teal-200 hover:bg-teal-50/70 dark:border-slate-800 dark:bg-slate-800/70 dark:hover:border-teal-900'}`}>
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${active ? 'bg-teal-600 text-white' : 'bg-white text-slate-600 shadow-sm dark:bg-slate-700 dark:text-slate-200'}`}>
                      <Icon size={19} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-bold text-slate-800 dark:text-slate-100">{label}</span>
                      <span className="mt-0.5 block line-clamp-2 text-[10px] leading-snug text-slate-500 dark:text-slate-400">{description}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="mx-auto grid max-w-5xl grid-cols-5 px-2 pt-2">
          {PRIMARY_TABS.map((id) => {
            const item = TABS.find((entry) => entry.id === id)!;
            const Icon = item.icon;
            const active = tab === id;
            return (
              <button key={id} onClick={() => openTab(id)} aria-current={active ? 'page' : undefined} className={`flex min-w-0 flex-col items-center gap-1 rounded-2xl px-1 pb-2 pt-1 text-[10px] font-bold transition-all active:scale-95 ${active ? 'text-teal-700 dark:text-teal-300' : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'}`}>
                <span className={`flex h-8 w-12 items-center justify-center rounded-2xl transition-all ${active ? 'bg-teal-100 dark:bg-teal-900/60' : ''}`}>
                  <Icon size={21} strokeWidth={active ? 2.5 : 2} />
                </span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
          <button onClick={() => setMoreOpen((value) => !value)} aria-expanded={moreOpen} aria-label="More study tools" className={`flex min-w-0 flex-col items-center gap-1 rounded-2xl px-1 pb-2 pt-1 text-[10px] font-bold transition-all active:scale-95 ${moreOpen || moreTabs.some((item) => item.id === tab) ? 'text-teal-700 dark:text-teal-300' : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'}`}>
            <span className={`flex h-8 w-12 items-center justify-center rounded-2xl ${moreOpen || moreTabs.some((item) => item.id === tab) ? 'bg-teal-100 dark:bg-teal-900/60' : ''}`}>
              {moreOpen ? <X size={21} /> : <Grid3X3 size={21} />}
            </span>
            <span>More</span>
          </button>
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
