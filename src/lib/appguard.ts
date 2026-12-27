import { registerPlugin } from '@capacitor/core';

// Web bridge to the native Android AppGuard plugin.
// In a browser (non-Android) every call resolves with a safe "unavailable"
// result so the existing PWA keeps working unchanged.

export interface AppGuardStatus {
  isNative: boolean;
  usageAccessGranted: boolean;
  accessibilityServiceEnabled: boolean;
  enforcementEnabled: boolean;
  focusModeActive: boolean;
  emergencyOverrideUntil: number;
  blockedAppCount: number;
  activeScheduleCount: number;
}

export interface RestrictedApp {
  packageName: string;
  enabled: boolean;
  dailyLimitMinutes: number;
}

export interface ScheduleRule {
  id: string;
  label: string;
  enabled: boolean;
  daysOfWeek: string; // "1,2,3" (1=Mon..7=Sun)
  startMinute: number;
  endMinute: number;
  packageName: string; // "*" = all restricted apps
}

export interface UsageApp {
  packageName: string;
  appLabel: string;
  minutes: number;
}

export interface UsageToday {
  permissionGranted: boolean;
  totalMinutes: number;
  apps: UsageApp[];
}

interface PluginLike {
  getStatus: (o: Record<string, never>) => Promise<AppGuardStatus>;
  openUsageAccessSettings: (o: Record<string, never>) => Promise<void>;
  openAccessibilitySettings: (o: Record<string, never>) => Promise<void>;
  setEnforcementEnabled: (o: { enabled: boolean }) => Promise<void>;
  setFocusMode: (o: { active: boolean }) => Promise<void>;
  requestEmergencyOverride: (o: { minutes: number }) => Promise<{ until: number }>;
  setAppRestricted: (o: { packageName: string; restricted: boolean; dailyLimitMinutes: number }) => Promise<void>;
  getRestrictedApps: (o: Record<string, never>) => Promise<{ apps: RestrictedApp[] }>;
  saveSchedule: (o: ScheduleRule) => Promise<void>;
  deleteSchedule: (o: { id: string }) => Promise<void>;
  getSchedules: (o: Record<string, never>) => Promise<{ schedules: ScheduleRule[] }>;
  grantTemporaryAllowance: (o: { packageName: string; minutes: number }) => Promise<void>;
  getUsageToday: (o: Record<string, never>) => Promise<UsageToday>;
}

const nativeAppGuard = registerPlugin<PluginLike>('AppGuard');

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

function getPlugin(): PluginLike | null {
  return isNativeAndroid() ? nativeAppGuard : null;
}

export function isNativeAndroid(): boolean {
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  return cap?.isNativePlatform?.() === true && cap?.getPlatform?.() === 'android';
}

const OFFLINE_STATUS: AppGuardStatus = {
  isNative: false,
  usageAccessGranted: false,
  accessibilityServiceEnabled: false,
  enforcementEnabled: false,
  focusModeActive: false,
  emergencyOverrideUntil: 0,
  blockedAppCount: 0,
  activeScheduleCount: 0,
};

export const appGuard = {
  async getStatus(): Promise<AppGuardStatus> {
    const p = getPlugin();
    if (!p) return OFFLINE_STATUS;
    try {
      return await p.getStatus({});
    } catch {
      return OFFLINE_STATUS;
    }
  },

  async openUsageAccessSettings(): Promise<void> {
    await getPlugin()?.openUsageAccessSettings({}).catch(() => undefined);
  },

  async openAccessibilitySettings(): Promise<void> {
    await getPlugin()?.openAccessibilitySettings({}).catch(() => undefined);
  },

  async setEnforcementEnabled(enabled: boolean): Promise<void> {
    await getPlugin()?.setEnforcementEnabled({ enabled }).catch(() => undefined);
  },

  async setFocusMode(active: boolean): Promise<void> {
    await getPlugin()?.setFocusMode({ active }).catch(() => undefined);
  },

  async requestEmergencyOverride(minutes = 15): Promise<number> {
    const r = await getPlugin()?.requestEmergencyOverride({ minutes });
    return r?.until ?? 0;
  },

  async setAppRestricted(packageName: string, restricted: boolean, dailyLimitMinutes = 0): Promise<void> {
    await getPlugin()
      ?.setAppRestricted({ packageName, restricted, dailyLimitMinutes })
      .catch(() => undefined);
  },

  async getRestrictedApps(): Promise<RestrictedApp[]> {
    const r = await getPlugin()?.getRestrictedApps({});
    return r?.apps ?? [];
  },

  async saveSchedule(rule: ScheduleRule): Promise<void> {
    await getPlugin()?.saveSchedule(rule).catch(() => undefined);
  },

  async deleteSchedule(id: string): Promise<void> {
    await getPlugin()?.deleteSchedule({ id }).catch(() => undefined);
  },

  async getSchedules(): Promise<ScheduleRule[]> {
    const r = await getPlugin()?.getSchedules({});
    return r?.schedules ?? [];
  },

  async grantTemporaryAllowance(packageName = '*', minutes = 5): Promise<void> {
    await getPlugin()?.grantTemporaryAllowance({ packageName, minutes }).catch(() => undefined);
  },

  async getUsageToday(): Promise<UsageToday> {
    const p = getPlugin();
    if (!p) return { permissionGranted: false, totalMinutes: 0, apps: [] };
    try {
      return await p.getUsageToday({});
    } catch {
      return { permissionGranted: false, totalMinutes: 0, apps: [] };
    }
  },
};
