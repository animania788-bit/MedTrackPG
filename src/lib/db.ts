import { openDB, type IDBPDatabase } from 'idb';
import type {
  Backup,
  Lecture,
  ScheduleTask,
  Settings,
  StudySession,
  Subject,
  Topic,
  StudyDocument,
  GeneratedMCQ,
  GeneratedFlashcard,
  GeneratedResponse,
  AISettings,
  Alarm,
  ActiveFocus,
  StudyReward,
  QuestionBankItem,
} from './types';

const DB_NAME = 'medtrack-pg';
const DB_VERSION = 4;

export interface StoreShape {
  subjects: Subject;
  topics: Topic;
  lectures: Lecture;
  scheduleTasks: ScheduleTask;
  studySessions: StudySession;
  settings: Settings;
  documents: StudyDocument;
  generatedMCQs: GeneratedMCQ;
  generatedFlashcards: GeneratedFlashcard;
  generatedResponses: GeneratedResponse;
  aiSettings: AISettings;
  alarms: Alarm;
  activeFocus: ActiveFocus;
  rewards: StudyReward;
  questionBank: QuestionBankItem;
}

let dbPromise: Promise<IDBPDatabase> | null = null;

export function getDB(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('subjects')) {
          db.createObjectStore('subjects', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('topics')) {
          const t = db.createObjectStore('topics', { keyPath: 'id' });
          t.createIndex('bySubject', 'subjectId');
        }
        if (!db.objectStoreNames.contains('lectures')) {
          const l = db.createObjectStore('lectures', { keyPath: 'id' });
          l.createIndex('bySubject', 'subjectId');
        }
        if (!db.objectStoreNames.contains('scheduleTasks')) {
          const s = db.createObjectStore('scheduleTasks', { keyPath: 'id' });
          s.createIndex('byDate', 'date');
        }
        if (!db.objectStoreNames.contains('studySessions')) {
          const s = db.createObjectStore('studySessions', { keyPath: 'id' });
          s.createIndex('byStart', 'startAt');
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('documents')) {
          const d = db.createObjectStore('documents', { keyPath: 'id' });
          d.createIndex('byCreatedAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('generatedMCQs')) {
          const q = db.createObjectStore('generatedMCQs', { keyPath: 'id' });
          q.createIndex('byCreatedAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('generatedFlashcards')) {
          const f = db.createObjectStore('generatedFlashcards', { keyPath: 'id' });
          f.createIndex('byCreatedAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('aiSettings')) {
          db.createObjectStore('aiSettings', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('generatedResponses')) {
          const r = db.createObjectStore('generatedResponses', { keyPath: 'id' });
          r.createIndex('byCreatedAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('alarms')) {
          const a = db.createObjectStore('alarms', { keyPath: 'id' });
          a.createIndex('byTime', 'time');
        }
        if (!db.objectStoreNames.contains('activeFocus')) {
          db.createObjectStore('activeFocus', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('rewards')) {
          const r = db.createObjectStore('rewards', { keyPath: 'id' });
          r.createIndex('byCreatedAt', 'createdAt');
          r.createIndex('byStatus', 'status');
        }
        if (!db.objectStoreNames.contains('questionBank')) {
          const q = db.createObjectStore('questionBank', { keyPath: 'id' });
          q.createIndex('bySubject', 'subjectId');
          q.createIndex('bySource', 'source');
          q.createIndex('byFingerprint', 'fingerprint');
        }
      },
    });
  }
  return dbPromise!;
}

export async function getAll<K extends keyof StoreShape>(
  store: K,
): Promise<StoreShape[K][]> {
  const db = await getDB();
  return (await db.getAll(store)) as StoreShape[K][];
}

export async function put<K extends keyof StoreShape>(
  store: K,
  value: StoreShape[K],
): Promise<void> {
  const db = await getDB();
  await db.put(store, value);
}

export async function putMany<K extends keyof StoreShape>(
  store: K,
  values: StoreShape[K][],
): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(store, 'readwrite');
  for (const v of values) tx.store.put(v);
  await tx.done;
}

export async function remove<K extends keyof StoreShape>(
  store: K,
  key: string,
): Promise<void> {
  const db = await getDB();
  await db.delete(store, key);
}

export async function getRecord<K extends keyof StoreShape>(
  store: K,
  key: string,
): Promise<StoreShape[K] | undefined> {
  const db = await getDB();
  return (await db.get(store, key)) as StoreShape[K] | undefined;
}

export async function getSettings(): Promise<Settings | undefined> {
  const db = await getDB();
  return (await db.get('settings', 'app')) as Settings | undefined;
}

export async function getAISettings(): Promise<AISettings | undefined> {
  const db = await getDB();
  return (await db.get('aiSettings', 'ai')) as AISettings | undefined;
}

export async function deleteWhere<K extends keyof StoreShape>(
  store: K,
  predicate: (v: StoreShape[K]) => boolean,
): Promise<number> {
  const db = await getDB();
  const all = (await db.getAll(store)) as StoreShape[K][];
  const doomed = all.filter(predicate);
  const tx = db.transaction(store, 'readwrite');
  for (const v of doomed) tx.store.delete((v as { id: string }).id);
  await tx.done;
  return doomed.length;
}

export async function exportBackup(): Promise<Backup> {
  const [subjects, topics, lectures, scheduleTasks, settings, studySessions, aiSettings] =
    await Promise.all([
      getAll('subjects'),
      getAll('topics'),
      getAll('lectures'),
      getAll('scheduleTasks'),
      getSettings(),
      getAll('studySessions'),
      getAISettings(),
    ]);
  return {
    version: 1,
    exportedAt: Date.now(),
    subjects,
    topics,
    lectures,
    scheduleTasks,
    settings: settings as Settings,
    studySessions,
    documents: await getAll('documents'),
    generatedMCQs: await getAll('generatedMCQs'),
    generatedFlashcards: await getAll('generatedFlashcards'),
    generatedResponses: await getAll('generatedResponses'),
    aiSettings: aiSettings ? { ...aiSettings, authToken: '', onlineApiKey: '' } : undefined,
    alarms: await getAll('alarms'),
    activeFocus: await getAll('activeFocus'),
    rewards: await getAll('rewards'),
    questionBank: await getAll('questionBank'),
  };
}

export async function importBackup(b: Backup, replace: boolean): Promise<void> {
  if (!b || b.version !== 1 || !Array.isArray(b.subjects) || !Array.isArray(b.lectures)) {
    throw new Error('This is not a valid MedTrack PG backup file.');
  }

  if (replace) {
    // Clear and restore in one transaction. All IDB requests are queued before
    // awaiting so the browser cannot auto-close a mobile transaction mid-import.
    const db = await getDB();
    const names = Array.from(db.objectStoreNames);
    const tx = db.transaction(names, 'readwrite');
    const requests: Promise<unknown>[] = [];
    for (const name of names) requests.push(tx.objectStore(name).clear());
    for (const item of b.subjects ?? []) requests.push(tx.objectStore('subjects').put(item));
    for (const item of b.topics ?? []) requests.push(tx.objectStore('topics').put(item));
    for (const item of b.lectures ?? []) requests.push(tx.objectStore('lectures').put(item));
    for (const item of b.scheduleTasks ?? []) requests.push(tx.objectStore('scheduleTasks').put(item));
    for (const item of b.studySessions ?? []) requests.push(tx.objectStore('studySessions').put(item));
    for (const item of b.documents ?? []) requests.push(tx.objectStore('documents').put(item));
    for (const item of b.generatedMCQs ?? []) requests.push(tx.objectStore('generatedMCQs').put(item));
    for (const item of b.generatedFlashcards ?? []) requests.push(tx.objectStore('generatedFlashcards').put(item));
    for (const item of b.generatedResponses ?? []) requests.push(tx.objectStore('generatedResponses').put(item));
    for (const item of b.alarms ?? []) requests.push(tx.objectStore('alarms').put(item));
    for (const item of b.activeFocus ?? []) requests.push(tx.objectStore('activeFocus').put(item));
    for (const item of b.rewards ?? []) requests.push(tx.objectStore('rewards').put(item));
    for (const item of b.questionBank ?? []) requests.push(tx.objectStore('questionBank').put(item));
    if (b.settings) requests.push(tx.objectStore('settings').put(b.settings));
    if (b.aiSettings) requests.push(tx.objectStore('aiSettings').put({ ...b.aiSettings, authToken: '', onlineApiKey: '' }));
    await Promise.all([...requests, tx.done]);
    return;
  }

  // Merge mode is backward-compatible with v1 backups and never clears data.
  await putMany('subjects', b.subjects ?? []);
  await putMany('topics', b.topics ?? []);
  await putMany('lectures', b.lectures ?? []);
  await putMany('scheduleTasks', b.scheduleTasks ?? []);
  if (b.studySessions) await putMany('studySessions', b.studySessions);
  if (b.documents) await putMany('documents', b.documents);
  if (b.generatedMCQs) await putMany('generatedMCQs', b.generatedMCQs);
  if (b.generatedFlashcards) await putMany('generatedFlashcards', b.generatedFlashcards);
  if (b.generatedResponses) await putMany('generatedResponses', b.generatedResponses);
  if (b.alarms) await putMany('alarms', b.alarms);
  if (b.activeFocus) await putMany('activeFocus', b.activeFocus);
  if (b.rewards) await putMany('rewards', b.rewards);
  if (b.questionBank) await putMany('questionBank', b.questionBank);
  if (b.settings) await put('settings', b.settings);
  if (b.aiSettings) await put('aiSettings', { ...b.aiSettings, authToken: '', onlineApiKey: '' });
}

export async function wipeAllData(): Promise<void> {
  const db = await getDB();
  const names = Array.from(db.objectStoreNames);
  const tx = db.transaction(names, 'readwrite');
  const clears = names.map((name) => tx.objectStore(name).clear());
  await Promise.all([...clears, tx.done]);
}
