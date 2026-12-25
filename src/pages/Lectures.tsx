import { useMemo, useState } from 'react';
import {
  ChevronDown,
  Download,
  FolderPlus,
  Play,
  Plus,
  Tag,
  Trash2,
} from 'lucide-react';
import { useStore } from '@/lib/store';
import { EmptyState, Modal } from '@/components/ui';
import { formatMinutes } from '@/lib/types';
import type { Lecture, LectureStatus, Topic } from '@/lib/types';

const STATUS_META: Record<LectureStatus, { label: string; cls: string }> = {
  not_started: { label: 'Not Started', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
  in_progress: { label: 'In Progress', cls: 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-400' },
  completed: { label: 'Completed', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400' },
  needs_revision: { label: 'Needs Revision', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400' },
};

const NEXT_STATUS: Record<LectureStatus, LectureStatus> = {
  not_started: 'in_progress',
  in_progress: 'completed',
  completed: 'needs_revision',
  needs_revision: 'not_started',
};

export default function Lectures() {
  const { subjects, topics, lectures, setLectureStatus, deleteLecture, bulkAddLectures, addTopic, updateLecture } = useStore();
  const [openSubject, setOpenSubject] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [manageTopics, setManageTopics] = useState(false);
  const [search, setSearch] = useState('');

  const bySubject = useMemo(() => {
    const map = new Map<string, Lecture[]>();
    for (const l of lectures) {
      if (!map.has(l.subjectId)) map.set(l.subjectId, []);
      map.get(l.subjectId)!.push(l);
    }
    for (const arr of map.values()) arr.sort((a, b) => a.orderInSubject - b.orderInSubject);
    return map;
  }, [lectures]);

  const topicsBySubject = useMemo(() => {
    const map = new Map<string, Topic[]>();
    for (const t of topics) {
      if (!map.has(t.subjectId)) map.set(t.subjectId, []);
      map.get(t.subjectId)!.push(t);
    }
    return map;
  }, [topics]);

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-extrabold tracking-tight">Lecture Tracker</h1>
        <div className="flex gap-2">
          <button className="btn-secondary px-3" onClick={() => setManageTopics(true)} title="Manage topics">
            <Tag size={16} />
          </button>
          <button className="btn-secondary px-3" onClick={() => setImporting(true)} title="Import lecture list">
            <Download size={16} />
          </button>
          <button className="btn-primary px-3" onClick={() => setAdding(true)}>
            <Plus size={16} /> Add
          </button>
        </div>
      </header>

      <input className="input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search subjects or lecture titles…" aria-label="Search lectures" />

      {subjects.length === 0 ? (
        <EmptyState
          icon={<FolderPlus size={32} />}
          title="No subjects yet"
          hint="Add subjects in Settings, then add lectures to track them here."
        />
      ) : (
        <div className="space-y-3">
          {subjects.map((s) => {
            const allForSubject = bySubject.get(s.id) ?? [];
            const list = allForSubject.filter((lecture) => !search.trim() || s.name.toLowerCase().includes(search.trim().toLowerCase()) || lecture.title.toLowerCase().includes(search.trim().toLowerCase()));
            if (search.trim() && list.length === 0) return null;
            const done = list.filter((l) => l.status === 'completed').length;
            const pct = list.length ? Math.round((done / list.length) * 100) : 0;
            const totalMin = list.reduce((a, l) => a + l.durationMinutes, 0);
            const open = openSubject === s.id;
            return (
              <div key={s.id} className="card overflow-hidden">
                <button
                  className="flex w-full items-center gap-3 p-4 text-left"
                  onClick={() => setOpenSubject(open ? null : s.id)}
                >
                  <span className="h-9 w-9 shrink-0 rounded-xl" style={{ backgroundColor: `${s.color}26`, color: s.color }}>
                    <span className="flex h-full w-full items-center justify-center text-sm font-extrabold">
                      {s.name.slice(0, 2).toUpperCase()}
                    </span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">{s.name}</p>
                    <p className="text-xs text-slate-400">{done}/{list.length} lectures · {formatMinutes(totalMin)} total</p>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, backgroundColor: s.color }} />
                    </div>
                  </div>
                  <ChevronDown size={18} className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>

                {open && (
                  <ul className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                    {list.length === 0 && (
                      <li className="p-4 text-center text-sm text-slate-400">No lectures yet — use the Import button to paste your lecture list.</li>
                    )}
                    {list.map((l) => {
                      const topic = topics.find((t) => t.id === l.topicId);
                      return (
                        <li key={l.id} className="flex items-center gap-3 px-4 py-3">
                          <button
                            onClick={() => setLectureStatus(l.id, NEXT_STATUS[l.status])}
                            className="shrink-0 rounded-lg p-1.5 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
                            title={`Mark as ${STATUS_META[NEXT_STATUS[l.status]].label}`}
                          >
                            <Play size={16} className={l.status === 'completed' ? 'text-emerald-500' : 'text-slate-400'} />
                          </button>
                          <div className="min-w-0 flex-1">
                            <input
                              key={l.id}
                              className="w-full truncate border-0 bg-transparent p-0 text-sm font-medium outline-none focus:ring-0"
                              defaultValue={l.title}
                              onBlur={(e) => {
                                const t = e.target.value.trim();
                                if (t && t !== l.title) updateLecture({ ...l, title: t });
                              }}
                            />
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                              <span>{formatMinutes(l.durationMinutes)}</span>
                              {topic && <span>· {topic.name}</span>}
                              {l.completedAt && <span>· done {new Date(l.completedAt).toLocaleDateString()}</span>}
                            </div>
                          </div>
                          <button
                            onClick={() => setLectureStatus(l.id, NEXT_STATUS[l.status])}
                            className={`chip shrink-0 ${STATUS_META[l.status].cls}`}
                          >
                            {STATUS_META[l.status].label}
                          </button>
                          <button
                            onClick={() => { if (confirm(`Delete lecture "${l.title}"?`)) deleteLecture(l.id); }}
                            className="btn-ghost shrink-0 p-1.5 text-slate-400 hover:text-rose-500"
                            aria-label="Delete lecture"
                          >
                            <Trash2 size={15} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}

      <AddLectureModal open={adding} onClose={() => setAdding(false)} />
      <ImportLecturesModal
        open={importing}
        onClose={() => setImporting(false)}
        onImport={(subjectId, topicId, titles, duration) => bulkAddLectures(subjectId, topicId, titles, duration)}
      />
      <ManageTopicsModal
        open={manageTopics}
        onClose={() => setManageTopics(false)}
        topicsBySubject={topicsBySubject}
        onAdd={addTopic}
      />
    </div>
  );
}

function AddLectureModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { subjects, topics, addLecture, addTopic } = useStore();
  const [subjectId, setSubjectId] = useState('');
  const [topicId, setTopicId] = useState('');
  const [newTopic, setNewTopic] = useState('');
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState(60);

  if (!open) return null;
  const subjectTopics = topics.filter((t) => t.subjectId === subjectId);

  const submit = async () => {
    if (!subjectId || !title.trim()) return;
    let tid = topicId || null;
    if (newTopic.trim()) {
      const t = await addTopic(subjectId, newTopic.trim());
      tid = t.id;
    }
    await addLecture({ subjectId, topicId: tid, title: title.trim(), durationMinutes: minutes, orderInSubject: 0 });
    setTitle('');
    setNewTopic('');
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="Add lecture">
      <div className="space-y-3">
        <div>
          <label className="label">Subject</label>
          <select className="input" value={subjectId} onChange={(e) => { setSubjectId(e.target.value); setTopicId(''); }}>
            <option value="">Choose subject…</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Topic</label>
          <select className="input" value={topicId} onChange={(e) => setTopicId(e.target.value)} disabled={!subjectId}>
            <option value="">— none —</option>
            {subjectTopics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <input className="input mt-2" placeholder="…or create new topic" value={newTopic} onChange={(e) => setNewTopic(e.target.value)} />
        </div>
        <div>
          <label className="label">Lecture title</label>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Cardiology 01 — ECG basics" />
        </div>
        <div>
          <label className="label">Duration: {minutes} min</label>
          <input type="range" min={10} max={240} step={5} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="w-full accent-teal-600" />
        </div>
        <button className="btn-primary w-full" disabled={!subjectId || !title.trim()} onClick={submit}>Add lecture</button>
      </div>
    </Modal>
  );
}

function ImportLecturesModal({
  open, onClose, onImport,
}: {
  open: boolean;
  onClose: () => void;
  onImport: (subjectId: string, topicId: string | null, titles: string[], durationMinutes: number) => void;
}) {
  const { subjects, topics, addTopic } = useStore();
  const [subjectId, setSubjectId] = useState('');
  const [topicId, setTopicId] = useState('');
  const [text, setText] = useState('');
  const [duration, setDuration] = useState(60);

  if (!open) return null;
  const subjectTopics = topics.filter((t) => t.subjectId === subjectId);
  const titles = text.split('\n').map((l) => l.trim()).filter(Boolean);

  const submit = async () => {
    if (!subjectId || titles.length === 0) return;
    let tid = topicId || null;
    if (tid === '__new__') {
      const name = prompt('New topic name:');
      if (name?.trim()) {
        const t = await addTopic(subjectId, name.trim());
        tid = t.id;
      } else tid = null;
    }
    onImport(subjectId, tid, titles, duration);
    setText('');
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="Import lecture list">
      <div className="space-y-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Paste one lecture per line (from your Marrow / PrepLadder / Django playlist or notes).
        </p>
        <div>
          <label className="label">Subject</label>
          <select className="input" value={subjectId} onChange={(e) => { setSubjectId(e.target.value); setTopicId(''); }}>
            <option value="">Choose subject…</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Topic</label>
          <select className="input" value={topicId} onChange={(e) => setTopicId(e.target.value)} disabled={!subjectId}>
            <option value="">— none —</option>
            {subjectTopics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            <option value="__new__">+ new topic…</option>
          </select>
        </div>
        <div>
          <label className="label">Default duration: {duration} min</label>
          <input type="range" min={10} max={180} step={5} value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="w-full accent-teal-600" />
        </div>
        <textarea
          className="input h-40 resize-none font-mono text-xs"
          placeholder={'Cardiology 01 — ECG basics\nCardiology 02 — Ischemia\n…'}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <p className="text-xs text-slate-400">{titles.length} lectures detected</p>
        <button className="btn-primary w-full" disabled={!subjectId || titles.length === 0} onClick={submit}>
          Import {titles.length} lectures
        </button>
      </div>
    </Modal>
  );
}

function ManageTopicsModal({
  open, onClose, topicsBySubject, onAdd,
}: {
  open: boolean;
  onClose: () => void;
  topicsBySubject: Map<string, Topic[]>;
  onAdd: (subjectId: string, name: string) => Promise<Topic>;
}) {
  const { subjects } = useStore();
  const [subjectId, setSubjectId] = useState('');
  const [name, setName] = useState('');

  if (!open) return null;
  const list = topicsBySubject.get(subjectId) ?? [];

  return (
    <Modal open={open} onClose={onClose} title="Topics">
      <div className="space-y-3">
        <div className="flex gap-2">
          <select className="input" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
            <option value="">Choose subject…</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        {subjectId && (
          <div className="flex gap-2">
            <input className="input" placeholder="New topic name" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn-primary shrink-0" disabled={!name.trim()}
              onClick={async () => { await onAdd(subjectId, name.trim()); setName(''); }}>
              <Plus size={16} />
            </button>
          </div>
        )}
        <ul className="space-y-1">
          {list.map((t) => (
            <li key={t.id} className="rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800">{t.name}</li>
          ))}
          {subjectId && list.length === 0 && <li className="text-sm text-slate-400">No topics yet.</li>}
        </ul>
      </div>
    </Modal>
  );
}
