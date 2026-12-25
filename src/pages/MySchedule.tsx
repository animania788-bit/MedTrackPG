import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Circle, Clock, Plus, RefreshCw } from 'lucide-react';
import { useStore } from '@/lib/store';
import { Modal, SectionTitle } from '@/components/ui';
import { addDays, formatMinutes, todayLocalISO } from '@/lib/types';
import type { ScheduleTask, ScheduleTaskType } from '@/lib/types';

const TYPES: ScheduleTaskType[] = ['lecture', 'mcq', 'revision', 'anki'];
const TYPE_LABEL: Record<ScheduleTaskType, string> = {
  lecture: 'Lecture',
  mcq: 'MCQs',
  revision: 'Revision',
  anki: 'Flashcards',
};

export default function MySchedule() {
  const { tasks, subjects, topics, completeTask, postponeTask, updateTask, deleteTask, addTask } = useStore();
  const [date, setDate] = useState(todayLocalISO());
  const [editing, setEditing] = useState<ScheduleTask | null>(null);
  const [adding, setAdding] = useState(false);

  const dayTasks = useMemo(
    () => tasks.filter((t) => t.date === date).sort((a, b) => a.order - b.order),
    [tasks, date],
  );

  const totalMin = dayTasks.reduce((a, t) => a + t.durationMinutes, 0);
  const doneCount = dayTasks.filter((t) => t.status === 'done').length;
  const isToday = date === todayLocalISO();

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-extrabold tracking-tight">My Schedule</h1>
        <button className="btn-secondary" onClick={() => setAdding(true)}>
          <Plus size={16} /> Add task
        </button>
      </header>

      {/* Date scroller */}
      <div className="card flex items-center justify-between p-2">
        <button className="btn-ghost" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">
          <ChevronLeft size={20} />
        </button>
        <div className="text-center">
          <p className="text-sm font-bold">
            {new Date(date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}
          </p>
          <p className="text-xs text-slate-400">
            {doneCount}/{dayTasks.length} tasks · {formatMinutes(totalMin)}
          </p>
        </div>
        <button className="btn-ghost" onClick={() => setDate(addDays(date, 1))} aria-label="Next day">
          <ChevronRight size={20} />
        </button>
      </div>

      {!isToday && (
        <button className="btn-secondary w-full" onClick={() => setDate(todayLocalISO())}>
          <RefreshCw size={15} /> Jump to today
        </button>
      )}

      <section>
        <SectionTitle>Tasks</SectionTitle>
        {dayTasks.length === 0 ? (
          <div className="card p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            Nothing planned for this day. Missed tasks get automatically moved forward when you open the app.
          </div>
        ) : (
          <ul className="space-y-2">
            {dayTasks.map((t) => {
              const subj = subjects.find((s) => s.id === t.subjectId);
              return (
                <li
                  key={t.id}
                  className={`card p-3.5 ${t.status === 'done' ? 'opacity-55' : ''} ${t.date < todayLocalISO() && t.status === 'pending' ? 'border-amber-300 dark:border-amber-800' : ''}`}
                >
                  <div className="flex items-start gap-3">
                    <button
                      onClick={() => t.status === 'pending' && completeTask(t.id)}
                      className="mt-0.5 shrink-0"
                      disabled={t.status === 'done'}
                      aria-label="Mark done"
                    >
                      <Circle
                        size={22}
                        className={t.status === 'done' ? 'fill-emerald-500 text-emerald-500' : 'text-slate-300 hover:text-teal-500 dark:text-slate-600'}
                      />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-semibold ${t.status === 'done' ? 'line-through' : ''}`}>{t.title}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <span className="inline-flex items-center gap-1"><Clock size={12} />{formatMinutes(t.durationMinutes)}</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800">{TYPE_LABEL[t.type]}</span>
                        {t.lectureCount && <span>{t.lectureCount} lecture(s)</span>}
                        {subj && <span className="chip" style={{ backgroundColor: `${subj.color}1a`, color: subj.color }}>{subj.name}</span>}
                        {t.date < todayLocalISO() && t.status === 'pending' && (
                          <span className="chip bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400">missed — will move forward</span>
                        )}
                        {(t.postponeCount ?? 0) > 0 && (
                          <span className="chip bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400">postponed ×{t.postponeCount}</span>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col gap-1">
                      <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setEditing(t)}>Edit</button>
                      <button className="btn-ghost px-2 py-1 text-xs" onClick={() => postponeTask(t.id)}>Later</button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <EditTaskModal
        key={editing?.id ?? 'none'}
        task={editing}
        onClose={() => setEditing(null)}
        onSave={async (t) => { await updateTask(t); setEditing(null); }}
        onDelete={async (id) => { await deleteTask(id); setEditing(null); }}
      />
      <AddTaskModal
        open={adding}
        date={date}
        subjects={subjects}
        topics={topics}
        onClose={() => setAdding(false)}
        onAdd={async (t) => { await addTask(t); setAdding(false); }}
      />
    </div>
  );
}

function EditTaskModal({
  task, onClose, onSave, onDelete,
}: {
  task: ScheduleTask | null;
  onClose: () => void;
  onSave: (t: ScheduleTask) => void;
  onDelete: (id: string) => void;
}) {
  const [draft, setDraft] = useState(task);
  if (!task || !draft) return null;
  return (
    <Modal open onClose={onClose} title="Edit task">
      <div className="space-y-3">
        <div>
          <label className="label">Title</label>
          <input className="input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Date</label>
            <input type="date" className="input" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
          </div>
          <div>
            <label className="label">Duration (min)</label>
            <input type="number" className="input" min={5} step={5} value={draft.durationMinutes}
              onChange={(e) => setDraft({ ...draft, durationMinutes: Math.max(5, Number(e.target.value) || 5) })} />
          </div>
        </div>
        {draft.type === 'mcq' && (
          <div>
            <label className="label">MCQ target</label>
            <input type="number" className="input" min={0} value={draft.mcqTarget ?? 0}
              onChange={(e) => setDraft({ ...draft, mcqTarget: Math.max(0, Number(e.target.value) || 0) })} />
          </div>
        )}
        <div className="flex gap-2 pt-1">
          <button className="btn-danger flex-1" onClick={() => onDelete(task.id)}>Delete</button>
          <button className="btn-secondary flex-1" onClick={onClose}>Cancel</button>
          <button className="btn-primary flex-1" onClick={() => onSave(draft)}>Save</button>
        </div>
      </div>
    </Modal>
  );
}

function AddTaskModal({
  open, date, subjects, topics, onClose, onAdd,
}: {
  open: boolean;
  date: string;
  subjects: { id: string; name: string; color: string }[];
  topics: { id: string; name: string; subjectId: string }[];
  onClose: () => void;
  onAdd: (t: Omit<ScheduleTask, 'id' | 'createdAt'>) => void;
}) {
  const [type, setType] = useState<ScheduleTaskType>('mcq');
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState(60);
  const [subjectId, setSubjectId] = useState('');
  const [topicId, setTopicId] = useState('');
  const [lectureCount, setLectureCount] = useState(1);
  const [mcqTarget, setMcqTarget] = useState(50);

  if (!open) return null;
  const subjectTopics = topics.filter((topic) => topic.subjectId === subjectId);
  const submit = () => {
    const subj = subjects.find((s) => s.id === subjectId);
    const topic = subjectTopics.find((item) => item.id === topicId);
    const count = type === 'lecture' ? Math.max(1, Math.min(30, lectureCount)) : 1;
    onAdd({
      date,
      type,
      subjectId: subjectId || null,
      topicId: type === 'lecture' ? topicId || null : null,
      lectureCount: type === 'lecture' ? count : undefined,
      title: title.trim() || (type === 'lecture' ? `Watch ${count} lecture(s)${topic ? ` · ${topic.name}` : subj ? ` · ${subj.name}` : ''}` : `${TYPE_LABEL[type]}${subj ? ` — ${subj.name}` : ''}`),
      durationMinutes: type === 'lecture' ? minutes * count : minutes,
      mcqTarget: type === 'mcq' ? mcqTarget : null,
      status: 'pending',
      order: Date.now() % 100000,
      postponeCount: 0,
    });
    setTitle('');
  };

  return (
    <Modal open={open} onClose={onClose} title={`Add task · ${date}`}>
      <div className="space-y-3">
        <div>
          <label className="label">Type</label>
          <div className="flex flex-wrap gap-2">
            {TYPES.map((t) => (
              <button key={t} onClick={() => setType(t)}
                className={`chip border ${type === t ? 'border-teal-600 bg-teal-600 text-white' : 'border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'}`}>
                {TYPE_LABEL[t]}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="label">Title (optional)</label>
          <input className="input" placeholder={`e.g. ${TYPE_LABEL[type]} session`} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label className="label">Subject (optional)</label>
          <select className="input" value={subjectId} onChange={(e) => { setSubjectId(e.target.value); setTopicId(''); }}>
            <option value="">— none —</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        {type === 'lecture' && <>
          <div>
            <label className="label">Chapter / topic</label>
            <select className="input" value={topicId} onChange={(e) => setTopicId(e.target.value)} disabled={!subjectId}>
              <option value="">— select chapter (optional) —</option>
              {subjectTopics.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Number of lectures: {lectureCount}</label>
            <input type="number" className="input" min={1} max={30} value={lectureCount} onChange={(e) => setLectureCount(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} />
          </div>
        </>}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">{type === 'lecture' ? 'Minutes per lecture' : 'Duration (min)'}</label>
            <input type="number" className="input" min={5} step={5} value={minutes} onChange={(e) => setMinutes(Math.max(5, Number(e.target.value) || 5))} />
          </div>
          {type === 'mcq' && (
            <div>
              <label className="label">MCQ target</label>
              <input type="number" className="input" min={1} value={mcqTarget} onChange={(e) => setMcqTarget(Math.max(1, Number(e.target.value) || 1))} />
            </div>
          )}
        </div>
        <button className="btn-primary w-full" onClick={submit}>Add task</button>
      </div>
    </Modal>
  );
}
