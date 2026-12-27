package com.medtrackpg.app

import android.content.Context
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Dao
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import java.util.Calendar

/**
 * Authoritative native enforcement data. The web/IndexedDB layer is a mirror
 * for UI purposes only; blocking decisions are made from this database.
 */
@Entity(tableName = "app_restrictions")
data class AppRestrictionEntity(
    @PrimaryKey val packageName: String,
    val enabled: Boolean,
    val dailyLimitMinutes: Int, // 0 = no limit, app block only
    val createdAt: Long,
)

@Entity(tableName = "schedules")
data class ScheduleEntity(
    @PrimaryKey val id: String,
    val label: String,
    val enabled: Boolean,
    val daysOfWeek: String, // comma-separated 1=Mon..7=Sun
    val startMinute: Int, // minutes from midnight
    val endMinute: Int,
    val packageName: String, // "*" = all restricted apps
    val allowOnce: Boolean,
)

@Entity(tableName = "usage_records")
data class UsageRecordEntity(
    @PrimaryKey val id: String, // packageName|yyyy-MM-dd
    val packageName: String,
    val date: String, // yyyy-MM-dd local
    val foregroundMinutes: Long,
    val updatedAt: Long,
)

@Entity(tableName = "enforcement_state")
data class EnforcementStateEntity(
    @PrimaryKey val id: Int, // singleton = 1
    val enforcementEnabled: Boolean,
    val focusModeActive: Boolean,
    val emergencyOverrideUntil: Long, // epoch ms, 0 = none
    val updatedAt: Long,
)

@Entity(tableName = "allowances")
data class AllowanceEntity(
    @PrimaryKey val id: String,
    val packageName: String, // "*" = all restricted apps
    val untilEpochMs: Long,
    val createdAt: Long,
)

@Dao
interface AppRestrictionDao {
    @Query("SELECT * FROM app_restrictions")
    fun all(): List<AppRestrictionEntity>

    @Query("SELECT * FROM app_restrictions WHERE enabled = 1")
    fun enabled(): List<AppRestrictionEntity>

    @Query("SELECT * FROM app_restrictions WHERE packageName = :pkg")
    fun byPackage(pkg: String): AppRestrictionEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsert(entity: AppRestrictionEntity)

    @Query("DELETE FROM app_restrictions WHERE packageName = :pkg")
    fun delete(pkg: String)
}

@Dao
interface ScheduleDao {
    @Query("SELECT * FROM schedules")
    fun all(): List<ScheduleEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsert(entity: ScheduleEntity)

    @Query("DELETE FROM schedules WHERE id = :id")
    fun delete(id: String)
}

@Dao
interface UsageRecordDao {
    @Query("SELECT * FROM usage_records WHERE date = :date")
    fun forDate(date: String): List<UsageRecordEntity>

    @Query("SELECT * FROM usage_records")
    fun all(): List<UsageRecordEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsert(record: UsageRecordEntity)

    @Query("DELETE FROM usage_records WHERE updatedAt < :cutoff")
    fun pruneOlderThan(cutoff: Long)
}

@Dao
interface EnforcementStateDao {
    @Query("SELECT * FROM enforcement_state WHERE id = 1")
    fun get(): EnforcementStateEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsert(entity: EnforcementStateEntity)
}

@Dao
interface AllowanceDao {
    @Query("SELECT * FROM allowances")
    fun all(): List<AllowanceEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsert(entity: AllowanceEntity)

    @Query("DELETE FROM allowances WHERE id = :id")
    fun delete(id: String)

    @Query("DELETE FROM allowances WHERE untilEpochMs < :now")
    fun pruneExpired(now: Long)
}

@Database(
    entities = [
        AppRestrictionEntity::class,
        ScheduleEntity::class,
        UsageRecordEntity::class,
        EnforcementStateEntity::class,
        AllowanceEntity::class,
    ],
    version = 1,
    exportSchema = false,
)
abstract class EnforcementDatabase : RoomDatabase() {
    abstract fun appRestrictionDao(): AppRestrictionDao
    abstract fun scheduleDao(): ScheduleDao
    abstract fun usageRecordDao(): UsageRecordDao
    abstract fun enforcementStateDao(): EnforcementStateDao
    abstract fun allowanceDao(): AllowanceDao

    companion object {
        @Volatile private var instance: EnforcementDatabase? = null

        fun get(context: Context): EnforcementDatabase =
            instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    EnforcementDatabase::class.java,
                    "medtrack-enforcement.db",
                ).allowMainThreadQueries().build().also { instance = it }
            }
    }
}

/** Returns whether this schedule is active at the supplied local calendar time. */
internal fun ScheduleEntity.isActiveAt(calendar: Calendar): Boolean {
    val selectedDays = daysOfWeek.split(',').mapNotNull { it.trim().toIntOrNull() }.toSet()
    if (selectedDays.isEmpty()) return false
    val day = ((calendar.get(Calendar.DAY_OF_WEEK) + 5) % 7) + 1 // Monday=1..Sunday=7
    val minute = calendar.get(Calendar.HOUR_OF_DAY) * 60 + calendar.get(Calendar.MINUTE)
    return if (startMinute <= endMinute) {
        day in selectedDays && minute in startMinute..endMinute
    } else {
        when {
            minute >= startMinute -> day in selectedDays
            minute <= endMinute -> ((day + 5) % 7) + 1 in selectedDays
            else -> false
        }
    }
}
