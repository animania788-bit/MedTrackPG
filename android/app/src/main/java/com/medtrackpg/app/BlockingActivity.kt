package com.medtrackpg.app

import android.animation.ObjectAnimator
import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.animation.LinearInterpolator
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Full-screen overlay shown by the accessibility service when a restricted
 * app is opened. Purely native, works even when the web app is closed.
 */
class BlockingActivity : Activity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val pkg = intent.getStringExtra("blockedPackage") ?: ""

        val pad = (resources.displayMetrics.density * 24).toInt()
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(0xFF0F172A.toInt())
            setPadding(pad, pad, pad, pad)
        }

        val title = TextView(this).apply {
            text = "Time to get back to studying"
            textSize = 22f
            setTextColor(0xFFFFFFFF.toInt())
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, (resources.displayMetrics.density * 8).toInt())
        }

        val subtitle = TextView(this).apply {
            text = if (pkg.isNotEmpty()) "Blocked: $pkg" else "This app is restricted by MedTrack PG"
            textSize = 14f
            setTextColor(0xFF94A3B8.toInt())
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, (resources.displayMetrics.density * 24).toInt())
        }

        val back = Button(this).apply {
            text = "Back to MedTrack PG"
            setBackgroundColor(0xFF0D9488.toInt())
            setTextColor(0xFFFFFFFF.toInt())
            setOnClickListener {
                val launch = packageManager.getLaunchIntentForPackage(packageName)
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                    startActivity(launch)
                }
                finish()
            }
        }

        val override = Button(this).apply {
            text = "Emergency override (15 min)"
            setBackgroundColor(0xFF334155.toInt())
            setTextColor(0xFFE2E8F0.toInt())
            setOnClickListener {
                val dao = EnforcementDatabase.get(this@BlockingActivity).enforcementStateDao()
                val now = System.currentTimeMillis()
                val current = dao.get() ?: EnforcementStateEntity(1, true, false, 0, 0)
                dao.upsert(current.copy(emergencyOverrideUntil = now + 15 * 60_000L, updatedAt = now))
                finish()
            }
        }

        layout.addView(title)
        layout.addView(subtitle)
        layout.addView(back)
        layout.addView(override)
        setContentView(layout)
    }
}
