# Project memory

## Product intent & audience

- MedTrackPG: medication tracking PWA with a new Android-native App Usage Monitor / App Blocker feature (Capacitor).
- Users want device self-control: per-app restrictions, Focus Mode, schedules, daily limits, temporary allowances, emergency override.
- Hard privacy stance: local-only storage (IndexedDB on web, Room/SQLite on device), no paid APIs or subscriptions, no data transmission.

## Brand personality & voice

- Honest about limitations: reports revoked permissions truthfully rather than claiming enforcement is active; never claims untested features work.
- Plain-language privacy explanations in UI.

## Visual design & UX direction

- React tabbed layout; new "Blocker" tab added alongside existing tabs.
- Blocker tab contains: setup/permission controls, per-app screen-time list, restrict/unrestrict toggles, schedule editor, dashboard stat cards (screen time today, focus sessions, time saved, blocking status).
- Existing web UI/functionality must remain untouched; native code paths are additive so browser/PWA behavior is unchanged.

## Decisions, constraints & rationale

- Stack: Vite + React (Netlify-deployed PWA) + Capacitor Android (Kotlin).
- Native is authoritative for enforcement: Room/SQLite holds restrictions, schedules, usage records, allowances, enforcement state; JavaScript timers are never trusted for blocking.
- Blocking via AccessibilityService with full-screen blocking screen; UsageStatsManager for usage monitoring (requires usage-access permission).
- Protected apps that can never be blocked: phone, contacts, settings, system UI.
- Recovery handling: boot-completed receiver restores state; process restart and permission-loss handled by honest status reporting.
- Capacitor bridge module `appguard.ts` exposes plugin (status, permissions, restrictions, schedules, allowances, emergency override, monitoring).
- Emergency override turns blocking off for 15 minutes; temporary allowances last 5 minutes.
- Web toolchain verified: typecheck pass, lint pass (two pre-existing warnings in untouched files), production build pass.
- No Android SDK/Java in dev environment — Android compilation/runtime unverifiable here; requirements documented in README (APK build, permission flows, actual blocking, reboot recovery, daily limits).

## Open questions & assumptions

- Android blocker built but unverified: needs physical-device testing before being trusted.
- Assume prior completed work (Capacitor scaffolding, native DB, plugin, AccessibilityService, bridge, Blocker tab) is in the repo and functional; verify on next inspection.