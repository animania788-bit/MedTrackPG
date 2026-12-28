export type SubjectId = string;

export interface Subject {
  id: SubjectId;
  name: string;
  color: string; // tailwind-ish hex for charts/badges
  examWeight: number; // 1-5, question weightage in NEET-PG
  createdAt: number;
}

export interface Topic {
  id: string;
  subjectId: SubjectId;
  name: string;
  createdAt: number;
}

export type LectureStatus = 'not_started' | 'in_progress' | 'completed' | 'needs_revision';

export interface Lecture {
  id: string;
  subjectId: SubjectId;
  topicId?: string | null;
  title: string;
  orderInSubject: number;
  durationMinutes: number;
  status: LectureStatus;
  watchedPercent: number; // 0-100
  completedAt?: number | null;
  createdAt: number;
}

export type ScheduleTaskType = 'lecture' | 'mcq' | 'revision' | 'anki';

export interface ScheduleTask {
  id: string;
  date: string; // YYYY-MM-DD (local)
  type: ScheduleTaskType;
  subjectId?: SubjectId | null;
  topicId?: string | null;
  lectureId?: string | null;
  lectureCount?: number;
  title: string;
  durationMinutes: number;
  mcqTarget?: number | null;
  revisionTopicIds?: string[] | null;
  revisionStage?: number;
  startMinute?: number | null; // minutes from midnight
  status: 'pending' | 'done';
  order: number;
  generatedForDate?: string | null; // original generation date (redistribution tracking)
  postponeCount?: number;
  completedAt?: number | null;
  createdAt: number;
}

export interface Settings {
  id: 'app';
  targetExamDate: string; // YYYY-MM-DD
  studyHoursPerDay: number;
  mcqsPerDay: number;
  lectureMinutes: number; // typical lecture length used for planning defaults
  revisionFrequency: number; // every N days
  lightDays: number[]; // 0=Sun..6=Sat indices that get lighter load
  theme: 'light' | 'dark';
  onboardingDone: boolean;
  revisionIntervals: number[]; // days
  focus: {
    studyMinutes: number;
    breakMinutes: number;
    strictMode: boolean;
  };
}

export interface StudySession {
  id: string;
  taskId?: string | null;
  subjectId?: string | null;
  startAt: number;
  endAt?: number | null;
  minutes: number;
  kind: 'focus' | 'break';
  interrupted?: boolean;
}

export interface ActiveFocus {
  id: 'active';
  phase: 'focus' | 'paused-focus' | 'break' | 'paused-break';
  durationSeconds: number;
  remainingSeconds: number;
  deadlineAt: number | null;
  startedAt: number | null;
  segmentStartedAt: number | null;
  elapsedBeforeSegmentMs: number;
  rewardId?: string | null;
  sessionId?: string;
  updatedAt: number;
}

export interface StudyReward {
  id: string;
  milestoneMinutes: number;
  durationMinutes: number;
  status: 'available' | 'in_progress' | 'used';
  createdAt: number;
  usedAt?: number | null;
}

export interface DocumentPage {

  pageNumber: number;
  text: string;
}

export interface StudyDocument {
  id: string;
  name: string;
  type: 'pdf' | 'text';
  subjectId?: string | null;
  sizeBytes: number;
  pageCount: number;
  pages: DocumentPage[];
  createdAt: number;
}

export type MCQDifficulty = 'easy' | 'moderate' | 'difficult';

export interface GeneratedMCQ {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  optionExplanations: string[];
  difficulty: MCQDifficulty;
  sourceDocumentId: string;
  sourceDocumentName: string;
  sourcePage: number | null;
  attemptCount?: number;
  correctCount?: number;
  lastAttemptAt?: number | null;
  selectedAnswer?: number | null;
  answerSubmitted?: boolean;
  sourceOnly?: boolean;
  createdAt: number;
}

export interface GeneratedFlashcard {
  id: string;
  front: string;
  back: string;
  explanation: string;
  sourceDocumentId: string;
  sourceDocumentName: string;
  sourcePage: number | null;
  sourceOnly?: boolean;
  reviewStage?: number;
  nextReviewAt?: number | null;
  lastReviewedAt?: number | null;
  reviewCount?: number;
  createdAt: number;
}

export type AIProvider = 'local' | 'online' | 'gemini';

export interface AISettings {
  id: 'ai';
  provider?: AIProvider;
  apiMode?: 'openai' | 'ollama';
  endpointUrl: string;
  model: string;
  authToken: string;
  onlineEndpointUrl?: string;
  onlineModel?: string;
  onlineApiKey?: string;
  geminiApiKey?: string;
  geminiModel?: string;
}

export interface Alarm {
  id: string;
  title: string;
  date: string;
  time: string;
  repeatDays: number[];
  enabled: boolean;
  createdAt: number;
  lastTriggeredAt?: number | null;
}

export interface GeneratedResponse {
  id: string;
  kind: 'summary' | 'explanation' | 'clinical' | 'viva';
  prompt: string;
  answer: string;
  sourceDocumentId: string;
  sourceDocumentName: string;
  sourcePages: number[];
  sourceOnly?: boolean;
  createdAt: number;
}

export type QuestionSource = 'pyq' | 'imported' | 'ai';

export interface QuestionBankItem {
  id: string;
  source: QuestionSource;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  optionExplanations?: string[];
  subjectId?: string | null;
  topicId?: string | null;
  examYear?: number | null;
  difficulty: MCQDifficulty;
  sourceDocumentId?: string | null;
  sourceDocumentName?: string | null;
  sourcePage?: number | null;
  chapterName?: string | null;
  imageUrls?: string[];
  ocrUsed?: boolean;
  needsVerification?: boolean;
  verified?: boolean;
  tags: string[];
  bookmarked?: boolean;
  fingerprint: string;
  attemptCount?: number;
  correctCount?: number;
  lastAttemptAt?: number | null;
  selectedAnswer?: number | null;
  answerSubmitted?: boolean;
  createdAt: number;
}

export interface Backup {
  version: 1;
  exportedAt: number;
  subjects: Subject[];
  topics: Topic[];
  lectures: Lecture[];
  scheduleTasks: ScheduleTask[];
  settings?: Settings;
  studySessions: StudySession[];
  documents?: StudyDocument[];
  generatedMCQs?: GeneratedMCQ[];
  generatedFlashcards?: GeneratedFlashcard[];
  generatedResponses?: GeneratedResponse[];
  aiSettings?: AISettings;
  alarms?: Alarm[];
  activeFocus?: ActiveFocus[];
  rewards?: StudyReward[];
  questionBank?: QuestionBankItem[];
}

export function todayLocalISO(): string {
  const d = new Date();
  return toISODate(d);
}

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseISODate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s: string, n: number): string {
  const d = parseISODate(s);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

export function daysBetween(from: string, to: string): number {
  const a = parseISODate(from).getTime();
  const b = parseISODate(to).getTime();
  return Math.round((b - a) / 86400000);
}

export function formatMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function uid(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
