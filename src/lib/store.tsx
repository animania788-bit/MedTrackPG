import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import * as db from './db';
import { defaultSettings, generateSchedule } from './scheduler';
import { addDays, todayLocalISO, uid } from './types';
import type {
  Lecture,
  ScheduleTask,
  Settings,
  StudySession,
  Subject,
  Topic,
} from './types';

interface StoreValue {
  ready: boolean;
  loadError: string | null;
  subjects: Subject[];
  topics: Topic[];
  lectures: Lecture[];
  tasks: ScheduleTask[];
  sessions: StudySession[];
  settings: Settings | null;

  addSubject: (name: string, color: string, examWeight: number) => Promise<Subject>;
  updateSubject: (s: Subject) => Promise<void>;
  deleteSubject: (id: string) => Promise<void>;

  addTopic: (subjectId: string, name: string) => Promise<Topic>;
  updateTopic: (t: Topic) => Promise<void>;
  deleteTopic: (id: string) => Promise<void>;

  addLecture: (
    l: Omit<Lecture, 'id' | 'createdAt' | 'status' | 'watchedPercent' | 'completedAt'> & Partial<Lecture>,
  ) => Promise<Lecture>;
  updateLecture: (l: Lecture) => Promise<void>;
  deleteLecture: (id: string) => Promise<void>;
  setLectureStatus: (id: string, status: Lecture['status'], watchedPercent?: number) => Promise<void>;
  bulkAddLectures: (subjectId: string, topicId: string | null, titles: string[], durationMinutes?: number) => Promise<void>;

  addTask: (t: Omit<ScheduleTask, 'id' | 'createdAt'>) => Promise<ScheduleTask>;
  updateTask: (t: ScheduleTask) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  completeTask: (id: string) => Promise<void>;
  postponeTask: (id: string) => Promise<void>;
  regenerateSchedule: () => Promise<void>;

  logSession: (s: Omit<StudySession, 'id'> & { id?: string }) => Promise<void>;

  saveSettings: (s: Settings) => Promise<void>;
}

function makeRevisionTasks(lecture: Lecture, intervals: number[], existingTasks: ScheduleTask[]): ScheduleTask[] {
  const anchor = todayLocalISO();
  const existingStages = new Set(
    existingTasks
      .filter((task) => task.type === 'revision' && task.lectureId === lecture.id && typeof task.revisionStage === 'number')
      .map((task) => task.revisionStage as number),
  );
  return intervals
    .filter((days, index) => Number.isFinite(days) && days > 0 && !existingStages.has(index))
    .map((days) => {
      const stage = intervals.indexOf(days);
      return {
        id: uid(),
        date: addDays(anchor, days),
        type: 'revision' as const,
        subjectId: lecture.subjectId,
        topicId: lecture.topicId ?? null,
        lectureId: lecture.id,
        revisionStage: stage,
        title: `Revise: ${lecture.title} · Revision ${stage + 1}`,
        durationMinutes: 20,
        status: 'pending' as const,
        order: 300 + stage,
        generatedForDate: anchor,
        createdAt: Date.now(),
      };
    });
}

const StoreContext = createContext<StoreValue | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [lectures, setLectures] = useState<Lecture[]>([]);
  const [tasks, setTasks] = useState<ScheduleTask[]>([]);
  const [sessions, setSessions] = useState<StudySession[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [s, t, l, sk, ss, st] = await Promise.all([
          db.getAll('subjects'),
          db.getAll('topics'),
          db.getAll('lectures'),
          db.getAll('scheduleTasks'),
          db.getAll('studySessions'),
          db.getSettings(),
        ]);
        if (cancelled) return;
        setSubjects(s);
        setTopics(t);
        setLectures(l);
        setTasks(sk);
        setSessions(ss);
        setSettings(st ?? defaultSettings());
      } catch (error) {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : 'Unable to open the local database.');
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const addSubject = useCallback(
    async (name: string, color: string, examWeight: number) => {
      const s: Subject = { id: uid(), name, color, examWeight, createdAt: Date.now() };
      await db.put('subjects', s);
      setSubjects((prev) => [...prev, s]);
      return s;
    },
    [],
  );

  const updateSubject = useCallback(async (s: Subject) => {
    await db.put('subjects', s);
    setSubjects((prev) => prev.map((x) => (x.id === s.id ? s : x)));
  }, []);

  const deleteSubject = useCallback(async (id: string) => {
    await db.deleteWhere('lectures', (l) => l.subjectId === id);
    await db.deleteWhere('topics', (t) => t.subjectId === id);
    await db.deleteWhere('scheduleTasks', (t) => t.subjectId === id);
    await db.remove('subjects', id);
    setSubjects((prev) => prev.filter((x) => x.id !== id));
    setLectures((prev) => prev.filter((l) => l.subjectId !== id));
    setTopics((prev) => prev.filter((t) => t.subjectId !== id));
    setTasks((prev) => prev.filter((t) => t.subjectId !== id));
  }, []);

  const addTopic = useCallback(async (subjectId: string, name: string) => {
    const t: Topic = { id: uid(), subjectId, name, createdAt: Date.now() };
    await db.put('topics', t);
    setTopics((prev) => [...prev, t]);
    return t;
  }, []);

  const updateTopic = useCallback(async (t: Topic) => {
    await db.put('topics', t);
    setTopics((prev) => prev.map((x) => (x.id === t.id ? t : x)));
  }, []);

  const deleteTopic = useCallback(async (id: string) => {
    const linkedLectures = lectures.filter((lecture) => lecture.topicId === id);
    const linkedIds = new Set(linkedLectures.map((lecture) => lecture.id));
    await db.deleteWhere('scheduleTasks', (task) => task.topicId === id || (task.lectureId ? linkedIds.has(task.lectureId) : false));
    await db.deleteWhere('lectures', (lecture) => lecture.topicId === id);
    await db.remove('topics', id);
    setTopics((prev) => prev.filter((x) => x.id !== id));
    setLectures((prev) => prev.filter((lecture) => lecture.topicId !== id));
    setTasks((prev) => prev.filter((task) => task.topicId !== id && (!task.lectureId || !linkedIds.has(task.lectureId))));
  }, [lectures]);

  const addLecture = useCallback(
    async (
      l: Omit<Lecture, 'id' | 'createdAt' | 'status' | 'watchedPercent' | 'completedAt'> &
        Partial<Lecture>,
    ) => {
      const maxOrder = Math.max(
        0,
        ...lectures.filter((x) => x.subjectId === l.subjectId).map((x) => x.orderInSubject),
      );
      const full: Lecture = {
        ...l,
        id: uid(),
        createdAt: Date.now(),
        status: l.status ?? 'not_started',
        watchedPercent: l.watchedPercent ?? 0,
        completedAt: l.completedAt ?? null,
        orderInSubject: l.orderInSubject && l.orderInSubject > 0 ? l.orderInSubject : maxOrder + 1,
      };
      await db.put('lectures', full);
      setLectures((prev) => [...prev, full]);
      return full;
    },
    [lectures],
  );

  const updateLecture = useCallback(async (l: Lecture) => {
    await db.put('lectures', l);
    setLectures((prev) => prev.map((x) => (x.id === l.id ? l : x)));
  }, []);

  const deleteLecture = useCallback(async (id: string) => {
    await db.deleteWhere('scheduleTasks', (t) => t.lectureId === id);
    await db.remove('lectures', id);
    setLectures((prev) => prev.filter((x) => x.id !== id));
    setTasks((prev) => prev.filter((t) => t.lectureId !== id));
  }, []);

  const setLectureStatus = useCallback(
    async (id: string, status: Lecture['status'], watchedPercent?: number) => {
      const cur = lectures.find((l) => l.id === id);
      if (!cur) return;
      const next: Lecture = {
        ...cur,
        status,
        watchedPercent:
          watchedPercent ??
          (status === 'completed' ? 100 : status === 'not_started' ? 0 : cur.watchedPercent),
        completedAt: status === 'completed' ? (cur.completedAt ?? Date.now()) : status === 'not_started' ? null : cur.completedAt,
      };
      await db.put('lectures', next);
      setLectures((prev) => prev.map((l) => (l.id === id ? next : l)));
      if (status === 'completed') {
        const today = todayLocalISO();
        const matching = tasks.find((task) => task.lectureId === id && task.type === 'lecture' && task.date === today && task.status === 'pending');
        if (matching) {
          const doneTask = { ...matching, status: 'done' as const, completedAt: Date.now() };
          await db.put('scheduleTasks', doneTask);
          setTasks((prev) => prev.map((task) => (task.id === matching.id ? doneTask : task)));
        }
        const revisionTasks = makeRevisionTasks(next, settings?.revisionIntervals ?? [1, 3, 7, 15, 30], tasks);
        if (revisionTasks.length) {
          await db.putMany('scheduleTasks', revisionTasks);
          setTasks((prev) => [...prev, ...revisionTasks]);
        }
      }
    },
    [lectures, tasks, settings],
  );

  const bulkAddLectures = useCallback(
    async (subjectId: string, topicId: string | null, titles: string[], durationMinutes = 60) => {
      const subjectLectures = lectures.filter((l) => l.subjectId === subjectId);
      let order = Math.max(0, ...subjectLectures.map((l) => l.orderInSubject));
      const created: Lecture[] = titles.map((title) => {
        order += 1;
        return {
          id: uid(),
          subjectId,
          topicId,
          title,
          orderInSubject: order,
          durationMinutes,
          status: 'not_started',
          watchedPercent: 0,
          completedAt: null,
          createdAt: Date.now(),
        };
      });
      await db.putMany('lectures', created);
      setLectures((prev) => [...prev, ...created]);
    },
    [lectures],
  );

  const addTask = useCallback(async (t: Omit<ScheduleTask, 'id' | 'createdAt'>) => {
    const full: ScheduleTask = { ...t, id: uid(), createdAt: Date.now() };
    await db.put('scheduleTasks', full);
    setTasks((prev) => [...prev, full]);
    return full;
  }, []);

  const updateTask = useCallback(async (t: ScheduleTask) => {
    await db.put('scheduleTasks', t);
    setTasks((prev) => prev.map((x) => (x.id === t.id ? t : x)));
  }, []);

  const deleteTask = useCallback(async (id: string) => {
    await db.remove('scheduleTasks', id);
    setTasks((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const completeTask = useCallback(
    async (id: string) => {
      const t = tasks.find((x) => x.id === id);
      if (!t || t.status === 'done') return;
      const completedAt = Date.now();
      const done: ScheduleTask = { ...t, status: 'done', completedAt };
      await db.put('scheduleTasks', done);

      if (t.type === 'lecture' && t.lectureId) {
        const lecture = lectures.find((item) => item.id === t.lectureId);
        if (lecture && lecture.status !== 'completed') {
          const next: Lecture = { ...lecture, status: 'completed', watchedPercent: 100, completedAt };
          await db.put('lectures', next);
          setLectures((prev) => prev.map((item) => (item.id === lecture.id ? next : item)));
          const revisionTasks = makeRevisionTasks(next, settings?.revisionIntervals ?? [1, 3, 7, 15, 30], [...tasks, done]);
          if (revisionTasks.length) {
            await db.putMany('scheduleTasks', revisionTasks);
            setTasks((prev) => [...prev.map((item) => (item.id === id ? done : item)), ...revisionTasks]);
            return;
          }
        }
      } else if (t.type === 'lecture' && t.subjectId) {
        // A manually planned N-lecture block must also update the Lecture Tracker.
        // Reuse existing unfinished lectures in that chapter before creating placeholders.
        const count = Math.max(1, Math.min(30, t.lectureCount ?? 1));
        const matching = lectures.filter((item) =>
          item.subjectId === t.subjectId &&
          (t.topicId ? item.topicId === t.topicId : !item.topicId) &&
          item.status !== 'completed',
        ).sort((a, b) => a.orderInSubject - b.orderInSubject);
        const selected = matching.slice(0, count);
        const subject = subjects.find((item) => item.id === t.subjectId);
        const topic = topics.find((item) => item.id === t.topicId);
        let nextOrder = Math.max(0, ...lectures.filter((item) => item.subjectId === t.subjectId).map((item) => item.orderInSubject));
        const durationEach = Math.max(5, Math.round(t.durationMinutes / count));
        const affected: Lecture[] = selected.map((item) => ({
          ...item, status: 'completed', watchedPercent: 100, completedAt,
        }));
        for (let index = selected.length; index < count; index++) {
          nextOrder += 1;
          affected.push({
            id: uid(),
            subjectId: t.subjectId,
            topicId: t.topicId ?? null,
            title: `Lecture ${nextOrder}${topic ? ` · ${topic.name}` : subject ? ` · ${subject.name}` : ''}`,
            orderInSubject: nextOrder,
            durationMinutes: durationEach,
            status: 'completed',
            watchedPercent: 100,
            completedAt,
            createdAt: completedAt,
          });
        }
        const revisionTasks: ScheduleTask[] = [];
        let existingTasks = [...tasks, done];
        for (const lecture of affected) {
          const additions = makeRevisionTasks(lecture, settings?.revisionIntervals ?? [1, 3, 7, 15, 30], existingTasks);
          revisionTasks.push(...additions);
          existingTasks = [...existingTasks, ...additions];
        }
        if (affected.length) await db.putMany('lectures', affected);
        if (revisionTasks.length) await db.putMany('scheduleTasks', revisionTasks);
        setLectures((prev) => [...prev.filter((item) => !affected.some((updated) => updated.id === item.id)), ...affected]);
        setTasks((prev) => [...prev.map((item) => (item.id === id ? done : item)), ...revisionTasks]);
        return;
      }

      setTasks((prev) => prev.map((item) => (item.id === id ? done : item)));
    },
    [tasks, lectures, subjects, topics, settings],
  );

  const postponeTask = useCallback(
    async (id: string) => {
      const t = tasks.find((x) => x.id === id);
      if (!t) return;
      const today = todayLocalISO();
      const nextDate = t.date >= today ? addDays(t.date, 1) : today;
      const moved: ScheduleTask = {
        ...t,
        date: nextDate,
        postponeCount: (t.postponeCount ?? 0) + 1,
      };
      await db.put('scheduleTasks', moved);
      setTasks((prev) => prev.map((x) => (x.id === id ? moved : x)));
    },
    [tasks],
  );

  const regenerateSchedule = useCallback(async () => {
    if (!settings) return;
    const today = todayLocalISO();
    const { created, moved } = generateSchedule(subjects, lectures, settings, tasks, today);
    await db.putMany('scheduleTasks', [...created, ...moved]);
    setTasks((prev) => {
      const map = new Map(prev.map((t) => [t.id, t]));
      for (const t of moved) map.set(t.id, t);
      return [...map.values(), ...created];
    });
  }, [subjects, lectures, settings, tasks]);

  const logSession = useCallback(async (s: Omit<StudySession, 'id'> & { id?: string }) => {
    const full: StudySession = { ...s, id: s.id ?? uid() };
    await db.put('studySessions', full);
    setSessions((prev) => [...prev.filter((item) => item.id !== full.id), full]);
  }, []);

  const saveSettings = useCallback(async (s: Settings) => {
    await db.put('settings', s);
    setSettings(s);
  }, []);

  const value: StoreValue = useMemo(
    () => ({
      ready,
      loadError,
      subjects,
      topics,
      lectures,
      tasks,
      sessions,
      settings,
      addSubject,
      updateSubject,
      deleteSubject,
      addTopic,
      updateTopic,
      deleteTopic,
      addLecture,
      updateLecture,
      deleteLecture,
      setLectureStatus,
      bulkAddLectures,
      addTask,
      updateTask,
      deleteTask,
      completeTask,
      postponeTask,
      regenerateSchedule,
      logSession,
      saveSettings,
    }),
    [
      ready,
      loadError,
      subjects,
      topics,
      lectures,
      tasks,
      sessions,
      settings,
      addSubject,
      updateSubject,
      deleteSubject,
      addTopic,
      updateTopic,
      deleteTopic,
      addLecture,
      updateLecture,
      deleteLecture,
      setLectureStatus,
      bulkAddLectures,
      addTask,
      updateTask,
      deleteTask,
      completeTask,
      postponeTask,
      regenerateSchedule,
      logSession,
      saveSettings,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const v = useContext(StoreContext);
  if (!v) throw new Error('useStore must be used inside StoreProvider');
  return v;
}
