package com.medtrackpg.app

import android.Manifest
import android.app.AppOpsManager
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

@CapacitorPlugin(name = "AppGuard")
class AppGuardPlugin : Plugin() {

    private val db by lazy { EnforcementDatabase.get(context) }
    private val scope = CoroutineScope(Dispatchers.IO)
    private val dayFormat by lazy { SimpleDateFormat("yyyy-MM-dd", Locale.US) }

    // ---------- Status / permissions ----------

    @PluginMethod
    fun getStatus(call: PluginCall) {
        scope.launch {
            val state = db.enforcementStateDao().get()
            val result = JSObject()
            result.put("isNative", true)
            result.put("usageAccessGranted", hasUsageAccess())
            result.put("accessibilityServiceEnabled", isAccessibilityServiceEnabled())
            result.put("enforcementEnabled", state?.enforcementEnabled ?: false)
            result.put("focusModeActive", state?.focusModeActive ?: false)
            result.put(
                "emergencyOverrideUntil",
                state?.emergencyOverrideUntil?.takeIf { it > System.currentTimeMillis() } ?: 0,
            )
            result.put("blockedAppCount", db.appRestrictionDao().enabled().size)
            result.put("activeScheduleCount", db.scheduleDao().all().count { it.enabled })
            call.resolve(result)
        }
    }

    @PluginMethod
    fun openUsageAccessSettings(call: PluginCall) {
        val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        call.resolve()
    }

    @PluginMethod
    fun openAccessibilitySettings(call: PluginCall) {
        val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        call.resolve()
    }

    private fun hasUsageAccess(): Boolean {
        val ops = context.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager ?: return false
        val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ops.unsafeCheckOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                android.os.Process.myUid(),
                context.packageName,
            )
        } else {
            @Suppress("DEPRECATION")
            ops.checkOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                android.os.Process.myUid(),
                context.packageName,
            )
        }
        return mode == AppOpsManager.MODE_ALLOWED
    }

    private fun isAccessibilityServiceEnabled(): Boolean {
        val expected = "$packageName/${BlockingAccessibilityService::class.java.canonicalName}"
        val enabled = Settings.Secure.getString(
            context.contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
        ) ?: return false
        return enabled.split(':').any { it.equals(expected, ignoreCase = true) }
    }

    // ---------- Enforcement state ----------

    @PluginMethod
    fun setEnforcementEnabled(call: PluginCall) {
        val enabled = call.getBoolean("enabled") ?: false
        scope.launch {
            val dao = db.enforcementStateDao()
            val current = dao.get() ?: EnforcementStateEntity(1, false, false, 0, 0)
            dao.upsert(current.copy(enforcementEnabled = enabled, updatedAt = System.currentTimeMillis()))
            call.resolve()
        }
    }

    @PluginMethod
    fun setFocusMode(call: PluginCall) {
        val active = call.getBoolean("active") ?: false
        scope.launch {
            val dao = db.enforcementStateDao()
            val current = dao.get() ?: EnforcementStateEntity(1, true, false, 0, 0)
            dao.upsert(current.copy(focusModeActive = active, updatedAt = System.currentTimeMillis()))
            call.resolve()
        }
    }

    @PluginMethod
    fun requestEmergencyOverride(call: PluginCall) {
        val minutes = (call.getInt("minutes") ?: 15).coerceIn(1, 60)
        scope.launch {
            val dao = db.enforcementStateDao()
            val current = dao.get() ?: EnforcementStateEntity(1, true, false, 0, 0)
            val until = System.currentTimeMillis() + minutes * 60_000L
            dao.upsert(current.copy(emergencyOverrideUntil = until, updatedAt = System.currentTimeMillis()))
            val result = JSObject()
            result.put("until", until)
            call.resolve(result)
        }
    }

    // ---------- App restrictions ----------

    @PluginMethod
    fun setAppRestricted(call: PluginCall) {
        val pkg = call.getString("packageName") ?: return call.reject("packageName required")
        val restricted = call.getBoolean("restricted") ?: return call.reject("restricted required")
        val dailyLimitMinutes = call.getInt("dailyLimitMinutes") ?: 0
        scope.launch {
            if (restricted) {
                db.appRestrictionDao().upsert(
                    AppRestrictionEntity(pkg, true, dailyLimitMinutes, System.currentTimeMillis()),
                )
            } else {
                db.appRestrictionDao().delete(pkg)
            }
            call.resolve()
        }
    }

    @PluginMethod
    fun getRestrictedApps(call: PluginCall) {
        scope.launch {
            val result = JSObject()
            val apps = com.getcapacitor.JSArray()
            for (r in db.appRestrictionDao().all()) {
                val o = JSObject()
                o.put("packageName", r.packageName)
                o.put("enabled", r.enabled)
                o.put("dailyLimitMinutes", r.dailyLimitMinutes)
                apps.put(o)
            }
            result.put("apps", apps)
            call.resolve(result)
        }
    }

    // ---------- Schedules ----------

    @PluginMethod
    fun saveSchedule(call: PluginCall) {
        val id = call.getString("id") ?: return call.reject("id required")
        val schedule = ScheduleEntity(
            id = id,
            label = call.getString("label") ?: "Schedule",
            enabled = call.getBoolean("enabled") ?: true,
            daysOfWeek = call.getString("daysOfWeek") ?: "1,2,3,4,5,6,7",
            startMinute = call.getInt("startMinute") ?: 0,
            endMinute = call.getInt("endMinute") ?: 1439,
            packageName = call.getString("packageName") ?: "*",
            allowOnce = call.getBoolean("allowOnce") ?: false,
        )
        scope.launch {
            db.scheduleDao().upsert(schedule)
            call.resolve()
        }
    }

    @PluginMethod
    fun deleteSchedule(call: PluginCall) {
        val id = call.getString("id") ?: return call.reject("id required")
        scope.launch {
            db.scheduleDao().delete(id)
            call.resolve()
        }
    }

    @PluginMethod
    fun getSchedules(call: PluginCall) {
        scope.launch {
            val result = JSObject()
            val arr = com.getcapacitor.JSArray()
            for (s in db.scheduleDao().all()) {
                val o = JSObject()
                o.put("id", s.id)
                o.put("label", s.label)
                o.put("enabled", s.enabled)
                o.put("daysOfWeek", s.daysOfWeek)
                o.put("startMinute", s.startMinute)
                o.put("endMinute", s.endMinute)
                o.put("packageName", s.packageName)
                arr.put(o)
            }
            result.put("schedules", arr)
            call.resolve(result)
        }
    }

    // ---------- Allowances ----------

    @PluginMethod
    fun grantTemporaryAllowance(call: PluginCall) {
        val minutes = (call.getInt("minutes") ?: 5).coerceIn(1, 60)
        val pkg = call.getString("packageName") ?: "*"
        scope.launch {
            db.allowanceDao().pruneExpired(System.currentTimeMillis())
            db.allowanceDao().upsert(
                AllowanceEntity(
                    id = "${pkg}|${System.currentTimeMillis()}",
                    packageName = pkg,
                    untilEpochMs = System.currentTimeMillis() + minutes * 60_000L,
                    createdAt = System.currentTimeMillis(),
                ),
            )
            call.resolve()
        }
    }

    // ---------- Usage monitoring ----------

    @PluginMethod
    fun getUsageToday(call: PluginCall) {
        scope.launch {
            if (!hasUsageAccess()) {
                val result = JSObject()
                result.put("permissionGranted", false)
                result.put("apps", com.getcapacitor.JSArray())
                call.resolve(result)
                return@launch
            }
            val usm = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
            val calendar = Calendar.getInstance().apply {
                set(Calendar.HOUR_OF_DAY, 0)
                set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }
            val stats = usm.queryAndAggregateUsageStats(calendar.timeInMillis, System.currentTimeMillis())
            val date = dayFormat.format(Date())
            val arr = com.getcapacitor.JSArray()
            var totalMinutes = 0L
            for ((pkg, usage) in stats) {
                if (pkg == context.packageName) continue
                val minutes = usage.totalTimeInForeground / 60_000
                if (minutes <= 0) continue
                val appLabel = try {
                    val pm = context.packageManager
                    pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
                } catch (_: PackageManager.NameNotFoundException) {
                    pkg
                }
                val o = JSObject()
                o.put("packageName", pkg)
                o.put("appLabel", appLabel)
                o.put("minutes", minutes)
                arr.put(o)
                totalMinutes += minutes
                db.usageRecordDao().upsert(
                    UsageRecordEntity("$pkg|$date", pkg, date, minutes, System.currentTimeMillis()),
                )
            }
            db.usageRecordDao().pruneOlderThan(System.currentTimeMillis() - 35L * 24 * 60 * 60 * 1000)
            val result = JSObject()
            result.put("permissionGranted", true)
            result.put("totalMinutes", totalMinutes)
            result.put("apps", arr)
            call.resolve(result)
        }
    }

    @PluginMethod
    fun getUsageWeekly(call: PluginCall) {
        scope.launch {
            val result = JSObject()
            val records = db.usageRecordDao().all()
            val total = records.sumOf { it.foregroundMinutes }
            result.put("totalMinutes", total)
            call.resolve(result)
        }
    }

    @PluginMethod
    fun isRestrictedNow(call: PluginCall) {
        val pkg = call.getString("packageName") ?: return call.reject("packageName required")
        scope.launch {
            val result = JSObject()
            result.put("restricted", evaluateRestriction(pkg))
            call.resolve(result)
        }
    }

    fun evaluateRestriction(pkg: String): Boolean {
        val state = db.enforcementStateDao().get()
        if (state == null || !state.enforcementEnabled) return false
        if (state.emergencyOverrideUntil > System.currentTimeMillis()) return false
        val now = System.currentTimeMillis()
        db.allowanceDao().pruneExpired(now)
        val allowance = db.allowanceDao().all().any {
            (it.packageName == pkg || it.packageName == "*") && it.untilEpochMs > now
        }
        if (allowance) return false
        val restriction = db.appRestrictionDao().byPackage(pkg) ?: return false
        if (!restriction.enabled) return false

        val state = db.enforcementStateDao().get() ?: return false
        if (state.focusModeActive) return true

        if (restriction.dailyLimitMinutes > 0 && hasUsageAccess()) {
            val calendar = Calendar.getInstance().apply {
                set(Calendar.HOUR_OF_DAY, 0)
                set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }
            val usageManager = context.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
            val usedMinutes = usageManager
                ?.queryAndAggregateUsageStats(calendar.timeInMillis, now)
                ?.get(pkg)?.totalTimeInForeground?.div(60_000L) ?: 0L
            if (usedMinutes >= restriction.dailyLimitMinutes) return true
        }

        val schedules = db.scheduleDao().all().filter { it.enabled && (it.packageName == "*" || it.packageName == pkg) }
        if (schedules.isEmpty()) return true // always-on restriction
        val cal = Calendar.getInstance()
        return schedules.any { it.isActiveAt(cal) }
    }
}
