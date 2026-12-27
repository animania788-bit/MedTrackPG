import { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  ShieldOff,
  Info,
  Lock,
  Timer,
  X,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import {
  appGuard,
  isNativeAndroid,
  type AppGuardStatus,
  type RestrictedApp,
  type ScheduleRule,
  type UsageToday,
} from '@/lib/appguard';
import { SectionTitle, Modal, EmptyState } from '@/components/ui';
import { formatMinutes } from '@/lib/types';

const DAYS = [
  { value: 1, label: 'M' },
  { value: 2, label: 'T' },
  { value: 3, label: 'W' },
  { value: 4, label: 'T' },
  { value: 5, label: 'F' },
  { value: 6, label: 'S' },
  { value: 7, label: 'S' },
];

const DAY_LABELS: Record<number, string> = {
  1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat', 7: 'Sun',
};

function minutesToTime(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export default function AppBlocker() {
  const [status, setStatus] = useState<AppGuardStatus | null>(null);
  const [usage, setUsage] = useState<UsageToday | null>(null);
  const [restricted, setRestricted] = useState<RestrictedApp[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRule[]>([]);
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ScheduleRule | null>(null);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dailyLimitDrafts, setDailyLimitDrafts] = useState<Record<string, string>>({});

  const native = isNativeAndroid();

  const refresh = useCallback(async () => {
    const [s, apps, scheds] = await Promise.all([
      appGuard.getStatus(),
      appGuard.getRestrictedApps(),
      appGuard.getSchedules(),
    ]);
    setStatus(s);
    setRestricted(apps);
    setSchedules(scheds);
  }, []);

  const loadUsage = useCallback(async () => {
    const u = await appGuard.getUsageToday();
    setUsage(u);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void refresh();
      void loadUsage();
    };
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [loadUsage, refresh]);

  useEffect(() => {
    loadUsage();
  }, [loadUsage, status?.usageAccessGranted]);

  const toggleEnforcement = async () => {
    if (!status) return;
    setBusy(true);
    await appGuard.setEnforcementEnabled(!status.enforcementEnabled);
    await refresh();
    setBusy(false);
  };

  const toggleRestrict = async (pkg: string, currently: boolean, dailyLimitMinutes: number) => {
    setBusy(true);
    await appGuard.setAppRestricted(pkg, !currently, Math.max(0, Math.min(1440, Math.floor(dailyLimitMinutes) || 0)));
    await refresh();
    setBusy(false);
  };

  const startFocusBlocking = async () => {
    setBusy(true);
    await appGuard.setFocusMode(true);
    await refresh();
    setBusy(false);
  };

  const stopFocusBlocking = async () => {
    setBusy(true);
    await appGuard.setFocusMode(false);
    await refresh();
    setBusy(false);
  };

  const emergencyOverride = async () => {
    setBusy(true);
    await appGuard.requestEmergencyOverride(15);
    await refresh();
    setBusy(false);
  };

  const saveSchedule = async (rule: ScheduleRule) => {
    setBusy(true);
    await appGuard.saveSchedule(rule);
    await refresh();
    setBusy(false);
    setShowScheduleForm(false);
    setEditingSchedule(null);
  };

  const removeSchedule = async (id: string) => {
    setBusy(true);
    await appGuard.deleteSchedule(id);
    await refresh();
    setBusy(false);
  };

  const grantAllowance = async () => {
    setBusy(true);
    await appGuard.grantTemporaryAllowance('*', 5);
    await refresh();
    setBusy(false);
  };

  if (!status) {
    return <div className="py-16 text-center text-sm text-slate-400">Loading App Blocker…</div>;
  }

  const usageApps = usage?.apps ?? [];
  const restrictedSet = new Set(restricted.filter((r) => r.enabled).map((r) => r.packageName));
  const enforcementOn = status.enforcementEnabled;
  const fullyArmed = native && status.usageAccessGranted && status.accessibilityServiceEnabled && enforcementOn;

  return (
    <div className="space-y-5">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">App Blocker</p>
        <h1 className="text-2xl font-extrabold tracking-tight">Native app blocking</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {native
            ? 'Backed by Android system services. All data stays on this device.'
            : 'Android enforcement is not available in this browser. The web PWA keeps working without it.'}
        </p>
      </header>

      {!native && (
        <div className="card flex items-start gap-3 border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-800 dark:bg-amber-950/40">
          <Info className="mt-0.5 shrink-0 text-amber-500" size={18} />
          <div className="text-amber-900 dark:text-amber-200">
            <p className="font-semibold">Browser / PWA build</p>
            <p className="mt-1">
              A website cannot monitor or block other Android apps — that requires the installed Android app.
              Install the Android build of MedTrack PG to enable this feature. Nothing is being monitored or
              blocked in the browser.
            </p>
          </div>
        </div>
      )}

      {native && (
        <>
          {/* Permission setup */}
          <section className="card space-y-3 p-4">
            <SectionTitle>Setup & permissions</SectionTitle>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              MedTrack PG needs two Android permissions. Both are optional and can be revoked at any time in
              Android settings. The app never hides their status from you.
            </p>
            <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <div className="min-w-0">
                <p className="text-sm font-semibold">Usage access</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Lets the app show your screen-time statistics. Read-only, on-device.
                </p>
              </div>
              {status.usageAccessGranted ? (
                <span className="chip inline-flex items-center gap-1 bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400">
                  <CheckCircle2 size={13} /> Granted
                </span>
              ) : (
                <button className="btn-secondary shrink-0 px-3 py-2 text-xs" onClick={() => appGuard.openUsageAccessSettings()}>
                  Open settings
                </button>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <div className="min-w-0">
                <p className="text-sm font-semibold">Accessibility service</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Lets the app detect when a restricted app opens and show the blocking screen. It never reads
                  screen content or keystrokes.
                </p>
              </div>
              {status.accessibilityServiceEnabled ? (
                <span className="chip inline-flex items-center gap-1 bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400">
                  <CheckCircle2 size={13} /> Enabled
                </span>
              ) : (
                <button className="btn-secondary shrink-0 px-3 py-2 text-xs" onClick={() => appGuard.openAccessibilitySettings()}>
                  Open settings
                </button>
              )}
            </div>
          </section>

          {/* Enforcement status */}
          <section className="card space-y-3 p-4">
            <SectionTitle>Blocking status</SectionTitle>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {fullyArmed ? (
                  <ShieldCheck className="text-emerald-500" size={22} />
                ) : (
                  <ShieldOff className="text-slate-400" size={22} />
                )}
                <div>
                  <p className="text-sm font-semibold">
                    {fullyArmed
                      ? 'Enforcement active'
                      : enforcementOn
                        ? 'Enabled — permissions missing'
                        : 'Enforcement off'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {fullyArmed
                      ? `${status.blockedAppCount} app${status.blockedAppCount === 1 ? '' : 's'} restricted`
                      : 'Turn on after granting both permissions above.'}
                  </p>
                </div>
              </div>
              <button
                className={`btn-${enforcementOn ? 'secondary' : 'primary'} px-4 py-2 text-xs`}
                disabled={busy}
                onClick={toggleEnforcement}
              >
                {enforcementOn ? 'Turn off' : 'Turn on'}
              </button>
            </div>
            {enforcementOn && (!status.usageAccessGranted || !status.accessibilityServiceEnabled) && (
              <div className="flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                <AlertTriangle size={15} className="shrink-0" />
                Blocking is NOT working right now: both permissions above must be granted. The app will not
                claim blocking is active when it is not.
              </div>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              {status.focusModeActive ? (
                <button className="btn-secondary px-3 py-2 text-xs" disabled={busy} onClick={stopFocusBlocking}>
                  <X size={14} className="inline" /> Stop focus blocking
                </button>
              ) : (
                <button className="btn-secondary px-3 py-2 text-xs" disabled={busy} onClick={startFocusBlocking}>
                  <Lock size={14} className="inline" /> Block during focus
                </button>
              )}
              <button className="btn-secondary px-3 py-2 text-xs" disabled={busy} onClick={grantAllowance}>
                <Timer size={14} className="inline" /> Allow 5 min
              </button>
              <button className="btn-secondary px-3 py-2 text-xs" disabled={busy} onClick={emergencyOverride}>
                <ShieldOff size={14} className="inline" /> Emergency 15 min
              </button>
            </div>
          </section>
        </>
      )}

      {/* Screen time (web shows empty state) */}
      <section className="card space-y-3 p-4">
        <SectionTitle>Screen time today</SectionTitle>
        {!native || !(usage?.permissionGranted ?? false) ? (
          <EmptyState
            icon={<Info size={28} />}
            title={native ? 'Usage access not granted' : 'Screen-time stats need the Android app'}
            hint={
              native
                ? 'Grant usage access above to see per-app usage here.'
                : 'On Android, this shows per-app foreground time tracked on-device.'
            }
          />
        ) : (
          <>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Total tracked: <span className="font-bold text-slate-700 dark:text-slate-200">{formatMinutes(usage?.totalMinutes ?? 0)}</span>
            </p>
            {usageApps.length === 0 ? (
              <p className="text-sm text-slate-400">No usage recorded yet today.</p>
            ) : (
              <ul className="space-y-1.5">
                {usageApps
                  .slice()
                  .sort((a, b) => b.minutes - a.minutes)
                  .slice(0, 15)
                  .map((app) => (
                    <li key={app.packageName} className="flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate">{app.appLabel}</span>
                      <span className="tabular-nums text-slate-500">{formatMinutes(app.minutes)}</span>
                    </li>
                  ))}
              </ul>
            )}
          </>
        )}
      </section>

      {/* Restricted apps list (from usage apps) */}
      {native && usage?.permissionGranted && (
        <section className="card space-y-3 p-4">
          <SectionTitle>Apps you can restrict</SectionTitle>
          {usageApps.length === 0 ? (
            <p className="text-sm text-slate-400">Open some apps first — the list fills in from real usage.</p>
          ) : (
            <ul className="space-y-1.5">
              {usageApps
                .slice()
                .sort((a, b) => b.minutes - a.minutes)
                .map((app) => {
                  const currentRestriction = restricted.find((r) => r.packageName === app.packageName);
                  const isRestricted = restrictedSet.has(app.packageName);
                  const limitDraft = dailyLimitDrafts[app.packageName] ?? String(currentRestriction?.dailyLimitMinutes ?? 0);
                  return (
                    <li
                      key={app.packageName}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{app.appLabel}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{formatMinutes(app.minutes)} today</p>
                        <label className="mt-2 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          Daily limit (minutes; 0 = none)
                          <input
                            aria-label={`Daily limit for ${app.appLabel} in minutes`}
                            className="input w-20 px-2 py-1 text-xs"
                            type="number"
                            min="0"
                            max="1440"
                            step="1"
                            value={limitDraft}
                            onChange={(event) => setDailyLimitDrafts((prev) => ({ ...prev, [app.packageName]: event.target.value }))}
                          />
                        </label>
                      </div>
                      <button
                        className={`btn-${isRestricted ? 'secondary' : 'primary'} shrink-0 px-3 py-2 text-xs`}
                        disabled={busy}
                        onClick={() => toggleRestrict(app.packageName, isRestricted, Number(limitDraft))}
                      >
                        {isRestricted ? 'Unrestrict' : 'Restrict'}
                      </button>
                    </li>
                  );
                })}
            </ul>
          )}
        </section>
      )}

      {/* Schedules */}
      <section className="card space-y-3 p-4">
        <div className="flex items-center justify-between">
          <SectionTitle>Schedules</SectionTitle>
          {native && (
            <button
              className="btn-primary px-3 py-2 text-xs"
              onClick={() => {
                setEditingSchedule(null);
                setShowScheduleForm(true);
              }}
            >
              <Plus size={14} className="inline" /> Add
            </button>
          )}
        </div>
        {schedules.length === 0 ? (
          <p className="text-sm text-slate-400">No schedules. Restrictions apply at all times unless a schedule exists.</p>
        ) : (
          <ul className="space-y-2">
            {schedules.map((s) => (
              <li key={s.id} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{s.label}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {minutesToTime(s.startMinute)}–{minutesToTime(s.endMinute)} ·{' '}
                      {s.daysOfWeek
                        .split(',')
                        .map((d) => DAY_LABELS[Number(d)] ?? d)
                        .join(' ')}
                    </p>
                  </div>
                  <button
                    className="btn-ghost shrink-0 text-rose-500"
                    disabled={busy}
                    onClick={() => removeSchedule(s.id)}
                    aria-label="Delete schedule"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Privacy */}
      <section className="card space-y-2 p-4">
        <SectionTitle>Privacy</SectionTitle>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          All usage and blocking data is stored only on this device. Nothing is uploaded, synced or shared.
          No account is needed. Emergency and essential apps (phone, contacts, settings) can never be blocked.
          You can revoke both permissions at any time in Android settings, and this page always shows the real
          permission state.
        </p>
        <button className="btn-ghost self-start px-0 text-xs font-semibold text-teal-600 dark:text-teal-400" onClick={() => setShowPrivacy(true)}>
          How this works in detail
        </button>
      </section>

      {/* Schedule form modal */}
      {showScheduleForm && (
        <ScheduleForm
          initial={editingSchedule}
          onSave={saveSchedule}
          onClose={() => {
            setShowScheduleForm(false);
            setEditingSchedule(null);
          }}
        />
      )}

      {/* Privacy detail modal */}
      <Modal open={showPrivacy} onClose={() => setShowPrivacy(false)} title="How App Blocker works">
        <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
          <p>
            <strong>Usage monitoring.</strong> With your permission, Android reports which apps were in the
            foreground and for how long. MedTrack PG stores minute totals on the device only.
          </p>
          <p>
            <strong>Blocking.</strong> With the accessibility permission, the app is notified when another app
            comes to the foreground. If that app is restricted and a rule applies (restriction list, focus
            mode, schedule, or daily limit), a full-screen blocking message appears.
          </p>
          <p>
            <strong>What is never done.</strong> The service never reads screen content, never records
            keystrokes, never transmits data off the device, and never hides its own status from you.
          </p>
          <p>
            <strong>Emergency apps.</strong> The phone dialer, contacts, settings and the system UI can never
            be restricted, so you can always call for help.
          </p>
        </div>
      </Modal>
    </div>
  );
}

function ScheduleForm({
  initial,
  onSave,
  onClose,
}: {
  initial: ScheduleRule | null;
  onSave: (rule: ScheduleRule) => void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState(initial?.label ?? '');
  const [days, setDays] = useState<number[]>(
    initial ? initial.daysOfWeek.split(',').map(Number).filter(Boolean) : [1, 2, 3, 4, 5, 6, 7],
  );
  const [start, setStart] = useState(minutesToTime(initial?.startMinute ?? 8 * 60));
  const [end, setEnd] = useState(minutesToTime(initial?.endMinute ?? 22 * 60));

  const toMinutes = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };

  return (
    <Modal open onClose={onClose} title={initial ? 'Edit schedule' : 'New schedule'}>
      <div className="space-y-4">
        <label className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Name</span>
          <input
            className="input mt-1 w-full"
            value={label}
            placeholder="Evening study"
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <div>
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Days</span>
          <div className="mt-1 flex gap-1.5">
            {DAYS.map((d) => {
              const active = days.includes(d.value);
              return (
                <button
                  key={d.value}
                  className={`h-9 w-9 rounded-full text-xs font-bold transition-colors ${
                    active
                      ? 'bg-teal-600 text-white'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                  onClick={() => setDays((prev) => (active ? prev.filter((x) => x !== d.value) : [...prev, d.value]))}
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">From</span>
            <input type="time" className="input mt-1 w-full" value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">To</span>
            <input type="time" className="input mt-1 w-full" value={end} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>
        <button
          className="btn-primary w-full"
          onClick={() =>
            onSave({
              id: initial?.id ?? `sched-${Date.now().toString(36)}`,
              label: label.trim() || 'Schedule',
              enabled: true,
              daysOfWeek: (days.length ? days : [1, 2, 3, 4, 5, 6, 7]).sort().join(','),
              startMinute: toMinutes(start),
              endMinute: toMinutes(end),
              packageName: '*',
            })
          }
        >
          Save schedule
        </button>
      </div>
    </Modal>
  );
}
