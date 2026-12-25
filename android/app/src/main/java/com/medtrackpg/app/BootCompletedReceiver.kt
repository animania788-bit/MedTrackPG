package com.medtrackpg.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Restores native enforcement state after device reboot. The enforcement
 * database (Room/SQLite) survives reboot on its own; this receiver's job is
 * only to make sure nothing else is needed and to re-prune stale allowances.
 */
class BootCompletedReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED &&
            intent.action != Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            return
        }
        val db = EnforcementDatabase.get(context)
        val state = db.enforcementStateDao().get() ?: return
        if (!state.enforcementEnabled) return
        // Prune expired allowances so enforcement resumes from a clean state.
        db.allowanceDao().pruneExpired(System.currentTimeMillis())
        // The accessibility service is re-bound by Android automatically after
        // reboot if it was enabled in system settings. If it was not, the app
        // UI will show "accessibility disabled" on next open and the user is
        // asked to re-enable it - we never silently assume enforcement works.
    }
}
