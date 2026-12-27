package com.medtrackpg.app

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.content.Context
import android.content.Intent
import android.view.accessibility.AccessibilityEvent

/**
 * Native enforcement authority. Detects foreground package changes through
 * accessibility events and shows a full-screen blocking overlay when a
 * restricted app is launched. Runs independently of the web app and any
 * JavaScript timer.
 */
class BlockingAccessibilityService : AccessibilityService() {

    private val db by lazy { EnforcementDatabase.get(this) }
    private var lastBlockedPackage: String? = null

    override fun onServiceConnected() {
        super.onServiceConnected()
        serviceInfo = AccessibilityServiceInfo().apply {
            eventTypes = AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED
            feedbackType = AccessibilityServiceInfo.FEEDBACK_GENERIC
            flags = AccessibilityServiceInfo.FLAG_INCLUDE_NOT_IMPORTANT_VIEWS
            notificationTimeout = 100
        }
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val pkg = event?.packageName?.toString() ?: return
        if (pkg == packageName) {
            if (event.className?.toString() != BlockingActivity::class.java.name) {
                lastBlockedPackage = null
            }
            return
        }
        // System UI and launcher events are skipped; only real app windows are evaluated
        if (pkg.startsWith("com.android.systemui")) return
        if (pkg.startsWith("com.android.launcher")) {
            lastBlockedPackage = null
            return
        }

        val restricted = enforceable(pkg)
        if (restricted == null) {
            lastBlockedPackage = null
            return
        }
        if (!restricted) {
            lastBlockedPackage = null
            return
        }
        if (pkg == lastBlockedPackage) return
        lastBlockedPackage = pkg
        showBlockingScreen(pkg)
    }

    override fun onInterrupt() {}

    override fun onUnbind(intent: Intent?): Boolean {
        instance = null
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        instance = null
        super.onDestroy()
        // Attempt a self-restart if Android kills the service; the user can
        // also be prompted from the UI when the service is found disabled.
        val restart = Intent(this, BlockingAccessibilityService::class.java)
        try {
            startService(restart)
        } catch (_: Exception) {
            // Accessibility services cannot always be restarted from code;
            // the UI shows the real status so the user can re-enable it.
        }
    }

    /**
     * Returns true when [pkg] must be blocked right now, consulting the
     * native enforcement database (restrictions, schedules, focus mode,
     * allowances, emergency override). Excludes MedTrack itself and the
     * essential system packages (dialer, settings, launcher) from blocking.
     */
    private fun enforceable(pkg: String): Boolean? {
        if (pkg == packageName) return null
        if (ESSENTIAL_PACKAGES.any { pkg.startsWith(it) }) return null
        val state = db.enforcementStateDao().get() ?: return false
        if (!state.enforcementEnabled) return false
        if (state.emergencyOverrideUntil > System.currentTimeMillis()) return false
        val now = System.currentTimeMillis()
        val allowance = db.allowanceDao().all().any {
            (it.packageName == pkg || it.packageName == "*") && it.untilEpochMs > now
        }
        if (allowance) return false
        val restriction = db.appRestrictionDao().byPackage(pkg) ?: return false
        if (!restriction.enabled) return false
        if (restriction.dailyLimitMinutes > 0) {
            val usedToday = getTodayForegroundMinutes(pkg)
            if (usedToday >= restriction.dailyLimitMinutes) return true
        }
        val focusBlocking = state.focusModeActive
        val schedules = db.scheduleDao().all().filter { it.enabled && (it.packageName == "*" || it.packageName == pkg) }
        if (!focusBlocking && schedules.isEmpty()) return true
        if (focusBlocking) return true
        val cal = java.util.Calendar.getInstance()
        val dayOfWeek = ((cal.get(java.util.Calendar.DAY_OF_WEEK) + 5) % 7) + 1
        val minuteOfDay = cal.get(java.util.Calendar.HOUR_OF_DAY) * 60 + cal.get(java.util.Calendar.MINUTE)
        for (s in schedules) {
            val days = s.daysOfWeek.split(',').mapNotNull { it.trim().toIntOrNull() }
            if (dayOfWeek !in days) continue
            val inWindow = if (s.startMinute <= s.endMinute) {
                minuteOfDay in s.startMinute..s.endMinute
            } else {
                minuteOfDay >= s.startMinute || minuteOfDay <= s.endMinute
            }
            if (inWindow) return true
        }
        return false
    }

    private fun getTodayForegroundMinutes(pkg: String): Long {
        val cal = java.util.Calendar.getInstance().apply {
            set(java.util.Calendar.HOUR_OF_DAY, 0)
            set(java.util.Calendar.MINUTE, 0)
            set(java.util.Calendar.SECOND, 0)
            set(java.util.Calendar.MILLISECOND, 0)
        }
        val usm = getSystemService(Context.USAGE_STATS_SERVICE) as? android.app.usage.UsageStatsManager
            ?: return 0
        return try {
            usm.queryAndAggregateUsageStats(cal.timeInMillis, System.currentTimeMillis())
                .firstOrNull { it.key == pkg }?.value?.totalTimeInForeground?.div(60_000) ?: 0
        } catch (_: Exception) {
            0
        }
    }

    private fun showBlockingScreen(pkg: String) {
        val intent = Intent(this, BlockingActivity::class.java)
        intent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS or
                Intent.FLAG_ACTIVITY_NO_ANIMATION,
        )
        intent.putExtra("blockedPackage", pkg)
        startActivity(intent)
    }

    companion object {
        @Volatile var instance: BlockingAccessibilityService? = null
            private set

        // Dialer, contacts, messaging, settings and the launcher are never blocked.
        private val ESSENTIAL_PACKAGES = listOf(
            "com.android.server.telecom",
            "com.android.dialer",
            "com.android.contacts",
            "com.android.settings",
            "com.android.launcher",
            "com.google.android.dialer",
            "com.google.android.contacts",
            "com.google.android.gms",
            "com.android.systemui",
        )
    }
}
