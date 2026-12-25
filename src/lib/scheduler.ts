import { addDays, daysBetween, toISODate, uid } from './types';
import type { Lecture, ScheduleTask, Settings, Subject } from './types';

export const DEFAULT_SUBJECTS: { name: string; color: string; examWeight: number }[] = [
  { name: 'Medicine', color: '#0ea5e9', examWeight: 5 },
  { name: 'Surgery', color: '#f43f5e', examWeight: 4 },
  { name: 'Obstetrics & Gynaecology', color: '#ec4899', examWeight: 4 },
  { name: 'Paediatrics', color: '#f59e0b', examWeight: 3 },
  { name: 'Pharmacology', color: '#10b981', examWeight: 3 },
  { name: 'Pathology', color: '#8b5cf6', examWeight: 3 },
  { name: 'Microbiology', color: '#14b8a6', examWeight: 2 },
  { name: 'Forensic Medicine', color: '#64748b', examWeight: 1 },
  { name: 'Anatomy', color: '#eab308', examWeight: 2 },
  { name: 'Physiology', color: '#3b82f6', examWeight: 1 },
  { name: 'Biochemistry', color: '#a3e635', examWeight: 1 },
  { name: 'ENT', color: '#f97316', examWeight: 1 },
  { name: 'Ophthalmology', color: '#06b6d4', examWeight: 1 },
  { name: 'Community Medicine', color: '#22c55e', examWeight: 2 },
  { name: 'Dermatology', color: '#d946ef', examWeight: 1 },
  { name: 'Anaesthesia', color: '#6366f1', examWeight: 1 },
  { name: 'Radiology', color: '#94a3b8', examWeight: 1 },
  { name: 'Psychiatry', color: '#0d9488', examWeight: 1 },
  { name: 'Orthopaedics', color: '#ef4444', examWeight: 1 },
  { name: 'Medicine Subspecialties', color: '#2563eb', examWeight: 2 },
];

const BLOCKS = { lecture: 120, mcq: 60, revision: 30, anki: 30 } as const;

export interface GenerateResult {
  created: ScheduleTask[];
  moved: ScheduleTask[];
}

/**
 * Builds the timetable from `today` to the exam date.
 * - Pending tasks dated in the past are moved forward (redistributed, not deleted).
 * - Empty future days are filled with the next unfinished lectures, plus daily
 *   MCQ / revision / Anki blocks.
 * - Days that already have tasks are left untouched.
 */
export function generateSchedule(
  subjects: Subject[],
  lectures: Lecture[],
  settings: Settings,
  existingTasks: ScheduleTask[],
  today: string,
): GenerateResult {
  const created: ScheduleTask[] = [];
  const moved: ScheduleTask[] = [];

  // 1. Redistribute missed (past, pending) tasks: roll each to its next free day.
  const pending = existingTasks.filter((t) => t.status === 'pending');
  const other = existingTasks.filter((t) => t.status === 'done');
  const occupied = new Map<string, number>();
  for (const t of pending) occupied.set(t.date, (occupied.get(t.date) ?? 0) + 1);
  for (const t of other) occupied.set(t.date, (occupied.get(t.date) ?? 0) + 1);

  const missed = pending
    .filter((t) => t.date < today)
    .sort((a, b) => (a.date === b.date ? a.order - b.order : a.date < b.date ? -1 : 1));
  const kept = pending.filter((t) => t.date >= today);

  for (const t of missed) {
    let target = t.date < today ? today : t.date;
    let guard = 0;
    const perDayLimit = 6;
    while ((occupied.get(target) ?? 0) >= perDayLimit && guard++ < 400) {
      target = addDays(target, 1);
    }
    if (target !== t.date) {
      occupied.set(target, (occupied.get(target) ?? 0) + 1);
      occupied.set(t.date, Math.max(0, (occupied.get(t.date) ?? 1) - 1));
      moved.push({
        ...t,
        date: target,
        postponeCount: (t.postponeCount ?? 0) + 1,
      });
    } else {
      kept.push(t);
    }
  }

  // 2. Fill days that have no tasks yet, up to the exam date.
  const examDate = settings.targetExamDate;
  const totalDays = Math.max(1, daysBetween(today, examDate));

  const plannedLectureIds = new Set(
    [...existingTasks, ...moved].filter((t) => t.lectureId).map((t) => t.lectureId as string),
  );
  const queue = lectures
    .filter((l) => l.status !== 'completed' && !plannedLectureIds.has(l.id))
    .sort((a, b) => a.orderInSubject - b.orderInSubject);

  const subjectById = new Map(subjects.map((s) => [s.id, s]));
  // A day containing completed tasks is still occupied. Ignoring done tasks here
  // caused the same daily blocks to be recreated on every app launch.
  const datesWithTasks = new Set(
    [...existingTasks, ...moved].filter((t) => t.date >= today).map((t) => t.date),
  );

  let lectureIdx = 0;
  for (let i = 0; i < totalDays; i++) {
    const date = addDays(today, i);
    if (datesWithTasks.has(date)) continue;

    const dow = new Date(date + 'T00:00:00').getDay();
    const light = settings.lightDays.includes(dow);
    const dayBudget = Math.max(
      120,
      Math.round(settings.studyHoursPerDay * 60 * (light ? 0.5 : 1)),
    );

    let used = 0;
    // Lecture blocks: up to half the day
    while (lectureIdx < queue.length && used + BLOCKS.lecture <= dayBudget * 0.55) {
      const lec = queue[lectureIdx];
      created.push({
        id: uid(),
        date,
        type: 'lecture',
        subjectId: lec.subjectId,
        topicId: lec.topicId ?? null,
        lectureId: lec.id,
        title: `Watch: ${lec.title}`,
        durationMinutes: BLOCKS.lecture,
        status: 'pending',
        order: lectureIdx,
        generatedForDate: today,
        createdAt: Date.now(),
      });
      used += BLOCKS.lecture;
      lectureIdx++;
    }

    // MCQ block
    if (settings.mcqsPerDay > 0 && used + BLOCKS.mcq <= dayBudget) {
      const nextLec = queue[lectureIdx];
      const subj = nextLec ? subjectById.get(nextLec.subjectId) : undefined;
      created.push({
        id: uid(),
        date,
        type: 'mcq',
        subjectId: subj?.id ?? null,
        title: `Solve ${settings.mcqsPerDay} MCQs${subj ? ` — ${subj.name}` : ''}`,
        durationMinutes: BLOCKS.mcq,
        mcqTarget: settings.mcqsPerDay,
        status: 'pending',
        order: 500,
        generatedForDate: today,
        createdAt: Date.now(),
      });
      used += BLOCKS.mcq;
    }

    // Revision block on the configured cadence
    if (
      i % Math.max(1, settings.revisionFrequency) === 0 &&
      used + BLOCKS.revision <= dayBudget
    ) {
      created.push({
        id: uid(),
        date,
        type: 'revision',
        subjectId: null,
        title: 'Revise previous topics',
        durationMinutes: BLOCKS.revision,
        status: 'pending',
        order: 600,
        generatedForDate: today,
        createdAt: Date.now(),
      });
      used += BLOCKS.revision;
    }

    // Anki block
    if (used + BLOCKS.anki <= dayBudget) {
      created.push({
        id: uid(),
        date,
        type: 'anki',
        subjectId: null,
        title: 'Anki flashcards',
        durationMinutes: BLOCKS.anki,
        status: 'pending',
        order: 700,
        generatedForDate: today,
        createdAt: Date.now(),
      });
    }
  }

  return { created, moved };
}

/** Default starter settings before onboarding. */
export function defaultSettings(): Settings {
  const exam = new Date();
  exam.setMonth(exam.getMonth() + 6);
  return {
    id: 'app',
    targetExamDate: toISODate(exam),
    studyHoursPerDay: 8,
    mcqsPerDay: 50,
    lectureMinutes: 60,
    revisionFrequency: 3,
    lightDays: [0],
    theme: 'light',
    onboardingDone: false,
    revisionIntervals: [1, 3, 7, 15, 30],
    focus: { studyMinutes: 60, breakMinutes: 25, strictMode: true },
  };
}
