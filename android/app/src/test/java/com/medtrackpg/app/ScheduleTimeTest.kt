package com.medtrackpg.app

import java.util.Calendar
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ScheduleTimeTest {
    private fun at(day: Int, hour: Int, minute: Int): Calendar =
        Calendar.getInstance().apply {
            set(Calendar.YEAR, 2026)
            set(Calendar.MONTH, Calendar.JANUARY)
            set(Calendar.DAY_OF_MONTH, 5) // Monday
            while (get(Calendar.DAY_OF_WEEK) != day) add(Calendar.DAY_OF_MONTH, 1)
            set(Calendar.HOUR_OF_DAY, hour)
            set(Calendar.MINUTE, minute)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }

    @Test fun daytimeScheduleIncludesItsSelectedDayAndRange() {
        val rule = ScheduleEntity("day", "Day", true, "1", 9 * 60, 17 * 60, "*", false)
        assertTrue(rule.isActiveAt(at(Calendar.MONDAY, 9, 0)))
        assertTrue(rule.isActiveAt(at(Calendar.MONDAY, 16, 59)))
        assertFalse(rule.isActiveAt(at(Calendar.MONDAY, 17, 1)))
        assertFalse(rule.isActiveAt(at(Calendar.TUESDAY, 10, 0)))
    }

    @Test fun overnightScheduleContinuesIntoFollowingDay() {
        val rule = ScheduleEntity("night", "Night", true, "1", 22 * 60, 6 * 60, "*", false)
        assertTrue(rule.isActiveAt(at(Calendar.MONDAY, 23, 0)))
        assertTrue(rule.isActiveAt(at(Calendar.TUESDAY, 5, 59)))
        assertFalse(rule.isActiveAt(at(Calendar.TUESDAY, 6, 1)))
    }

    @Test fun overnightScheduleDoesNotLeakIntoUnselectedDay() {
        val rule = ScheduleEntity("night", "Night", true, "1", 22 * 60, 6 * 60, "*", false)
        assertFalse(rule.isActiveAt(at(Calendar.WEDNESDAY, 1, 0)))
    }

    @Test fun invalidOrEmptyDaySelectionIsInactive() {
        val empty = ScheduleEntity("empty", "Empty", true, "", 0, 1439, "*", false)
        val invalid = ScheduleEntity("invalid", "Invalid", true, "x,0,8", 0, 1439, "*", false)
        assertFalse(empty.isActiveAt(at(Calendar.MONDAY, 12, 0)))
        assertFalse(invalid.isActiveAt(at(Calendar.MONDAY, 12, 0)))
    }
}
