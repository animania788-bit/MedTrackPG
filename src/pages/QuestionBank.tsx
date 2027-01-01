import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpenCheck,
  Upload,
  Search,
  Bookmark,
  ShieldCheck,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Pencil,
  Loader2,
} from 'lucide-react';
import { useStore } from '@/lib/store';
import {
  importFromPdf,
  getAllQuestions,
  updateQuestion,
  deleteQuestion,
  parseQuestionsFromText,
  fingerprintQuestion,
  type ImportSummary,
} from '@/lib/questionbank';
import * as db from '@/lib/db';
import { SectionTitle, EmptyState, Modal } from '@/components/ui';
import { uid, type QuestionBankItem, type QuestionSource } from '@/lib/types';

const SOURCE_META: Record<QuestionSource, { label: string; chip: string }> = {
  pyq: { label: 'PYQ', chip: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
  imported: { label: 'Imported', chip: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300' },
  ai: { label: 'AI', chip: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300' },
};

export default function QuestionBank() {
  const { subjects } = useStore();
  const [questions, setQuestions] = useState<QuestionBankItem[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ processed: number; total: number }>({ processed: 0, total: 0 });
  const [importResult, setImportResult] = useState<ImportSummary | null>(null);
  const [search, setSearch] = useState('');
  const [filterSubject, setFilterSubject] = useState('all');
  const [filterSource, setFilterSource] = useState<'all' | QuestionSource>('all');
  const [filterFlagged, setFilterFlagged] = useState(false);
  const [editing, setEditing] = useState<QuestionBankItem | null>(null);
  const [manualText, setManualText] = useState('');
  const [manualSource, setManualSource] = useState<QuestionSource>('imported');
  const [showManual, setShowManual] = useState(false);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number | null>>({});
  const [submittedAnswers, setSubmittedAnswers] = useState<Record<string, boolean>>({});
  const [savingAttempts, setSavingAttempts] = useState<Record<string, boolean>>({});
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [filterDocument, setFilterDocument] = useState('all');
  const [filterChapter, setFilterChapter] = useState('all');

  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
  const all = await getAllQuestions();
  setQuestions(all);

  setSelectedAnswers(
    Object.fromEntries(all.map((q) => [q.id, q.selectedAnswer ?? null]))
  );

  setSubmittedAnswers(
    Object.fromEntries(all.map((q) => [q.id, q.answerSubmitted ?? false]))
  );
  }, []);

  useEffect(() => {
    refresh().catch(() => setQuestions([]));
  }, [refresh]);

  const filtered = useMemo(() => {
    let list = [...(questions ?? [])];
    const q = search.trim().toLowerCase();
    if (q) list = list.filter((item) => item.question.toLowerCase().includes(q) || item.options.some((o) => o.toLowerCase().includes(q)));
    if (filterSubject !== 'all') list = list.filter((item) => item.subjectId === filterSubject);
    if (filterSource !== 'all') list = list.filter((item) => item.source === filterSource);
    if (filterFlagged) list = list.filter((item) => item.needsVerification);
    if (filterDocument !== 'all') list = list.filter((item) => (item.sourceDocumentId || item.sourceDocumentName || '') === filterDocument);
    if (filterChapter !== 'all') list = list.filter((item) => (item.chapterName || 'Unassigned chapter') === filterChapter);
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }, [questions, search, filterSubject, filterSource, filterFlagged, filterDocument, filterChapter]);

  const handleFile = async (file: File) => {
    setImporting(true);
    setImportProgress({ processed: 0, total: 0 });
    setImportResult(null);
    try {
      const source: QuestionSource = window.confirm(
        'Is this file from a previous-year question (PYQ) compilation?\n\nOK = PYQ\nCancel = Regular MCQ import',
      )
        ? 'pyq'
        : 'imported';
      const useOcr = window.confirm(
        'Is this a scanned PDF (images rather than selectable text)?\n\nOK = run OCR (slower)\nCancel = text extraction only',
      );
      const summary = await importFromPdf(file, source, {
        useOcr,
        subjectId: null,
        onProgress: (processed, total) => setImportProgress({ processed, total }),
      });
      setImportResult(summary);
      await refresh();
    } catch (error) {
      setImportResult({
        imported: 0,
        duplicates: 0,
        flagged: 0,
        errors: [error instanceof Error ? error.message : 'Import failed.'],
      });
    } finally {
      setImporting(false);
      setImportProgress({ processed: 0, total: 0 });
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const importManual = async () => {
    const parsed = parseQuestionsFromText(manualText, manualSource);
    if (!parsed.length) {
      window.alert('No complete questions found. Each needs a question line and four A-D options. The answer line is optional.');
      return;
    }
    const existing = new Set((await getAllQuestions()).map((q) => q.fingerprint));
    let imported = 0;
    for (const q of parsed) {
      const fp = fingerprintQuestion(q.question, q.options);
      if (existing.has(fp)) continue;
      existing.add(fp);
      const item: QuestionBankItem = {
        id: uid(),
        source: manualSource,
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        subjectId: null,
        examYear: q.examYear,
        difficulty: 'moderate',
        sourceDocumentName: 'Manual entry',
        sourcePage: null,
        needsVerification: !q.answerLineFound,
        verified: false,
        tags: [],
        fingerprint: fp,
        attemptCount: 0,
        correctCount: 0,
        createdAt: Date.now(),
      };
      await db.put('questionBank', item);
      imported++;
    }
    setShowManual(false);
    setManualText('');
    await refresh();
    window.alert(`${imported} question(s) imported.`);
  };

  const selectAnswer = async (item: QuestionBankItem, choice: number) => {
    if (submittedAnswers[item.id] || savingAttempts[item.id]) return;

    setSelectedAnswers((prev) => ({ ...prev, [item.id]: choice }));

    const latest = (await getAllQuestions()).find((q) => q.id === item.id);
    if (!latest) return;

    await updateQuestion({
      ...latest,
      selectedAnswer: choice,
      answerSubmitted: false,
    });
  };

  const submitAnswer = async (item: QuestionBankItem) => {
    const choice = selectedAnswers[item.id];
    if (choice == null || submittedAnswers[item.id] || savingAttempts[item.id]) return;

    setSavingAttempts((prev) => ({ ...prev, [item.id]: true }));
    try {
      const latest = (await getAllQuestions()).find((q) => q.id === item.id);
      if (!latest) return;

      await updateQuestion({
        ...latest,
        attemptCount: (latest.attemptCount ?? 0) + 1,
        correctCount: (latest.correctCount ?? 0) +
          (latest.correctIndex >= 0 && choice === latest.correctIndex ? 1 : 0),
        lastAttemptAt: Date.now(),
        selectedAnswer: choice,
        answerSubmitted: true,
      });

      setSubmittedAnswers((prev) => ({ ...prev, [item.id]: true }));
      await refresh();
    } finally {
      setSavingAttempts((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  const retryAnswer = async (item: QuestionBankItem) => {
    const latest = (await getAllQuestions()).find((q) => q.id === item.id);
    if (!latest) return;
    await updateQuestion({ ...latest, selectedAnswer: null, answerSubmitted: false });
    setSelectedAnswers((prev) => ({ ...prev, [item.id]: null }));
    setSubmittedAnswers((prev) => ({ ...prev, [item.id]: false }));
  };

  const toggleBookmark = async (item: QuestionBankItem) => {
    await updateQuestion({ ...item, bookmarked: !item.bookmarked });
    await refresh();
  };

  const toggleVerified = async (item: QuestionBankItem) => {
    if (!item.verified && item.correctIndex < 0) {
      window.alert('Add or confirm the correct answer before verifying this question.');
      return;
    }
    await updateQuestion({ ...item, verified: !item.verified, needsVerification: item.verified ? item.needsVerification : false });
    await refresh();
  };

  const remove = async (item: QuestionBankItem) => {
    if (!window.confirm('Delete this question from the bank?')) return;
    await deleteQuestion(item.id);
    setSelectedIds((prev) => prev.filter((id) => id !== item.id));
    await refresh();
  };

  const toggleSelected = (id: string) => setSelectedIds((prev) => prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]);
  const deleteSelected = async () => {
    const targets = (questions ?? []).filter((item) => selectedIds.includes(item.id));
    if (!targets.length || !window.confirm(`Permanently delete ${targets.length} selected MCQs? This cannot be undone.`)) return;
    for (const item of targets) await deleteQuestion(item.id);
    setSelectedIds([]);
    await refresh();
  };
  const deleteAllQuestions = async () => {
    const targets = filterDocument === 'all' ? (questions ?? []) : (questions ?? []).filter((item) => (item.sourceDocumentId || item.sourceDocumentName || '') === filterDocument);
    const selectedSourceName = (questions ?? []).find((item) => (item.sourceDocumentId || item.sourceDocumentName || '') === filterDocument)?.sourceDocumentName || filterDocument;
    const label = filterDocument === 'all' ? 'the entire Question Bank' : `all MCQs imported from ${selectedSourceName}`;
    if (!targets.length || !window.confirm(`Delete ${targets.length} questions from ${label}? This cannot be undone. Your PDFs and other study data will remain.`)) return;
    for (const item of targets) await deleteQuestion(item.id);
    setSelectedIds([]);
    await refresh();
  };

  if (questions === null) {
    return <div className="py-16 text-center text-sm text-slate-400">Loading question bank…</div>;
  }

  const pyqCount = questions.filter((q) => q.source === 'pyq').length;
  const importedCount = questions.filter((q) => q.source === 'imported').length;
  const aiCount = questions.filter((q) => q.source === 'ai').length;
  const flaggedCount = questions.filter((q) => q.needsVerification).length;

  return (
    <div className="space-y-5">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Question Bank</p>
        <h1 className="text-2xl font-extrabold tracking-tight">MCQs & PYQs</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {questions.length} questions · {pyqCount} PYQ · {importedCount} imported · {aiCount} AI · {flaggedCount} flagged for review
        </p>
      </header>

      {/* Import */}
      <section className="card space-y-3 p-4">
        <SectionTitle>Import from PDF</SectionTitle>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Import MCQ/PYQ PDFs. Questions, options, answers and explanations are extracted on this device and
          stored in your local database. Scanned PDFs can be processed with on-device OCR (slower).
          Questions whose answer line was missing, or that came from OCR, are flagged for manual verification.
        </p>
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
          }}
        />
        <button className="btn-primary" disabled={importing} onClick={() => fileRef.current?.click()}>
          {importing ? <Loader2 size={16} className="inline animate-spin" /> : <Upload size={16} className="inline" />}
          {importing
            ? importProgress.total
              ? ` Extracting pages ${importProgress.processed.toLocaleString()} / ${importProgress.total.toLocaleString()}…`
              : ' Preparing PDF…'
            : ' Choose PDF to import'}
        </button>
        {importing && importProgress.total > 0 && (
          <div className="mt-3 space-y-1" role="status" aria-live="polite">
            <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div
                className="h-full rounded-full bg-sky-600 transition-[width]"
                style={{ width: `${Math.min(100, (importProgress.processed / importProgress.total) * 100)}%` }}
              />
            </div>
            <p className="text-xs text-slate-500">
              PDF text extraction: {Math.round((importProgress.processed / importProgress.total) * 100)}%. Keep this page open.
            </p>
          </div>
        )}
        {importResult && (
          <div className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
            <p className="font-semibold">
              Imported {importResult.imported} · Duplicates skipped {importResult.duplicates} · Flagged {importResult.flagged}
            </p>
            {importResult.errors.map((err, i) => (
              <p key={i} className="mt-1 text-rose-600 dark:text-rose-400">{err}</p>
            ))}
          </div>
        )}
        <button className="btn-secondary" onClick={() => setShowManual(true)}>
          Paste questions as text
        </button>
      </section>

      {/* Filters */}
      <section className="card space-y-3 p-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              className="input w-full pl-9"
              placeholder="Search questions and options…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <select className="input max-w-[180px] flex-1 text-sm" value={filterSubject} onChange={(e) => setFilterSubject(e.target.value)}>
            <option value="all">All subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <select
            className="input max-w-[140px] flex-1 text-sm"
            value={filterSource}
            onChange={(e) => setFilterSource(e.target.value as typeof filterSource)}
          >
            <option value="all">All sources</option>
            <option value="pyq">PYQ only</option>
            <option value="imported">Imported only</option>
            <option value="ai">AI only</option>
          </select>
          <button
            className={`btn-${filterFlagged ? 'primary' : 'secondary'} px-3 py-2 text-xs`}
            onClick={() => setFilterFlagged((v) => !v)}
          >
            <AlertTriangle size={14} className="inline" /> Flagged
          </button>
          <select className="input max-w-[190px] flex-1 text-sm" value={filterChapter} onChange={(e) => setFilterChapter(e.target.value)}>
            <option value="all">All chapters</option>
            {[...new Set(questions.map((q) => q.chapterName).filter((name): name is string => !!name))].sort().map((name) => <option key={name} value={name}>{name}</option>)}
            {questions.some((q) => !q.chapterName) && <option value="Unassigned chapter">Unassigned chapter</option>}
          </select>
          <select className="input max-w-[220px] flex-1 text-sm" value={filterDocument} onChange={(e) => setFilterDocument(e.target.value)}>
            <option value="all">All PDF sources</option>
            {[...new Map(questions.filter((q) => q.sourceDocumentName).map((q) => [q.sourceDocumentId || q.sourceDocumentName!, { id: q.sourceDocumentId || q.sourceDocumentName!, name: q.sourceDocumentName! }])).values()].sort((a, b) => a.name.localeCompare(b.name)).map((source) => <option key={source.id} value={source.id}>{source.name} ({questions.filter((q) => (q.sourceDocumentId || q.sourceDocumentName || '') === source.id).length})</option>)}
          </select>
        </div>
      </section>

      {/* Bulk question management */}
      <section className="card flex flex-wrap items-center gap-2 p-3">
        <button className="btn-secondary text-xs" onClick={() => setSelectedIds(filtered.map((q) => q.id))}>Select all filtered ({filtered.length})</button>
        <button className="btn-secondary text-xs" onClick={() => setSelectedIds([])}>Clear selection</button>
        <button className="btn-primary text-xs" disabled={!selectedIds.length} onClick={() => void deleteSelected()}><Trash2 size={14} className="inline" /> Delete selected ({selectedIds.length})</button>
        <button className="btn-secondary text-xs text-rose-600" disabled={!questions.length} onClick={() => void deleteAllQuestions()}>{filterDocument === 'all' ? 'Delete all MCQs' : 'Delete all from this PDF'}</button>
      </section>

      {/* Questions */}
      <section className="space-y-2">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<BookOpenCheck size={32} />}
            title={questions.length === 0 ? 'No questions yet' : 'No questions match the filters'}
            hint={questions.length === 0 ? 'Import a PDF or paste questions to get started.' : undefined}
          />
        ) : (
          filtered.slice(0, 100).map((item) => {
            const subject = subjects.find((s) => s.id === item.subjectId);
            return (
              <div key={item.id} className={`card space-y-2 p-4 ${selectedIds.includes(item.id) ? 'ring-2 ring-teal-500' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-500"><input type="checkbox" checked={selectedIds.includes(item.id)} onChange={() => toggleSelected(item.id)} /> Select</label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`chip text-[10px] font-bold ${SOURCE_META[item.source].chip}`}>
                      {SOURCE_META[item.source].label}
                    </span>
                    {item.examYear != null && (
                      <span className="chip bg-slate-100 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {item.examYear}
                      </span>
                    )}
                    {subject && (
                      <span className="chip text-[10px] font-bold" style={{ backgroundColor: `${subject.color}1a`, color: subject.color }}>
                        {subject.name}
                      </span>
                    )}
                    {item.chapterName && (
                      <span className="chip bg-indigo-100 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">{item.chapterName}</span>
                    )}
                    {item.ocrUsed && (
                      <span className="chip bg-orange-100 text-[10px] font-bold text-orange-700 dark:bg-orange-950 dark:text-orange-300">
                        OCR
                      </span>
                    )}
                    {item.needsVerification && (
                      <span className="chip bg-rose-100 text-[10px] font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                        Needs check
                      </span>
                    )}
                    {item.verified && (
                      <span className="chip bg-emerald-100 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                        Verified
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      className="btn-ghost px-1.5 py-1"
                      onClick={() => toggleBookmark(item)}
                      aria-label="Bookmark"
                    >
                      <Bookmark size={16} className={item.bookmarked ? 'fill-amber-400 text-amber-500' : ''} />
                    </button>
                    <button className="btn-ghost px-1.5 py-1" onClick={() => setEditing(item)} aria-label="Edit">
                      <Pencil size={16} />
                    </button>
                    <button className="btn-ghost px-1.5 py-1" onClick={() => toggleVerified(item)} aria-label="Verify">
                      <ShieldCheck size={16} className={item.verified ? 'text-emerald-500' : ''} />
                    </button>
                    <button className="btn-ghost px-1.5 py-1 text-rose-500" onClick={() => remove(item)} aria-label="Delete">
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
                <p className="text-sm font-semibold">{item.question}</p>
                {item.imageUrls?.map((imageUrl, imageIndex) => (
                  <img
                    key={imageIndex}
                    src={imageUrl}
                    alt="PDF question illustration"
                    loading="lazy"
                    className="max-h-72 w-full rounded-xl border border-slate-200 bg-white object-contain dark:border-slate-700"
                  />
                ))}
                <div className="space-y-2">
                  {item.options.map((opt, idx) => {
                    const selected = selectedAnswers[item.id] === idx;
                    const submitted = !!submittedAnswers[item.id];
                    const correct = item.correctIndex >= 0 && idx === item.correctIndex;
                    let optionClass = 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/60';
                    if (submitted && correct) optionClass = 'border-emerald-400 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200';
                    else if (submitted && selected && item.correctIndex >= 0) optionClass = 'border-rose-400 bg-rose-50 text-rose-900 dark:bg-rose-950/40 dark:text-rose-200';
                    else if (selected) optionClass = 'border-sky-500 bg-sky-50 dark:bg-sky-950/40';
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={submitted || !!savingAttempts[item.id]}
                        onClick={() => void selectAnswer(item, idx)}
                        className={'flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-left text-sm ' + optionClass + (submitted ? '' : ' hover:border-sky-400')}
                      >
                        <span className="font-bold">{'ABCD'[idx]}.</span>
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                  {!submittedAnswers[item.id] ? (
                    <button
                      type="button"
                      className="btn-primary w-full text-sm"
                      disabled={selectedAnswers[item.id] == null || !!savingAttempts[item.id]}
                      onClick={() => void submitAnswer(item)}
                    >
                      {savingAttempts[item.id] ? 'Saving…' : 'Check answer'}
                    </button>
                  ) : (
                    <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800">
                      {item.correctIndex < 0 ? (
                        <p className="font-semibold text-amber-600">Answer unknown — needs verification.</p>
                      ) : selectedAnswers[item.id] === item.correctIndex ? (
                        <p className="font-semibold text-emerald-600">Correct!</p>
                      ) : (
                        <p className="font-semibold text-rose-600">
                          Incorrect — correct answer: {'ABCD'[item.correctIndex]}.
                        </p>
                      )}
                      <p className="mt-1 text-xs text-slate-500">
                        Attempts: {item.attemptCount ?? 0} · Correct: {item.correctCount ?? 0}
                      </p>
                      <button
                        type="button"
                        className="btn-secondary mt-2 text-xs"
                        onClick={() => void retryAnswer(item)}
                      >
                        Try again
                      </button>
                    </div>
                  )}
                </div>
                {item.explanation && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    <strong>Explanation:</strong> {item.explanation}
                  </p>
                )}
                {item.sourceDocumentName && (
                  <p className="text-[11px] text-slate-400">
                    Source: {item.sourceDocumentName}
                    {item.sourcePage ? ` · page ${item.sourcePage}` : ''}
                  </p>
                )}
              </div>
            );
          })
        )}
        {filtered.length > 100 && (
          <p className="text-center text-xs text-slate-400">Showing the newest 100 of {filtered.length} matching questions.</p>
        )}
      </section>

      {/* Edit modal */}
      {editing && (
        <EditQuestionModal
          item={editing}
          subjects={subjects}
          onSave={async (updated) => {
            await updateQuestion(updated);
            setEditing(null);
            await refresh();
          }}
          onClose={() => setEditing(null)}
        />
      )}

      {/* Manual paste modal */}
      <Modal open={showManual} onClose={() => setShowManual(false)} title="Paste questions">
        <div className="space-y-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            One question per block. Format:<br />
            <code className="text-[11px]">1. Question text<br />A) option B) option C) option D) option<br />Answer: A<br />Explanation: …</code>
          </p>
          <select className="input w-full text-sm" value={manualSource} onChange={(e) => setManualSource(e.target.value as QuestionSource)}>
            <option value="imported">Source: imported MCQs</option>
            <option value="pyq">Source: PYQs</option>
          </select>
          <textarea
            className="input h-48 w-full font-mono text-xs"
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            placeholder="1. Which of the following…&#10;A) … B) … C) … D) …&#10;Answer: C&#10;Explanation: …"
          />
          <button className="btn-primary w-full" onClick={importManual}>
            <CheckCircle2 size={15} className="inline" /> Import pasted questions
          </button>
        </div>
      </Modal>
    </div>
  );
}

function EditQuestionModal({
  item,
  subjects,
  onSave,
  onClose,
}: {
  item: QuestionBankItem;
  subjects: { id: string; name: string }[];
  onSave: (q: QuestionBankItem) => void;
  onClose: () => void;
}) {
  const [question, setQuestion] = useState(item.question);
  const [options, setOptions] = useState(item.options);
  const [correctIndex, setCorrectIndex] = useState(item.correctIndex);
  const [explanation, setExplanation] = useState(item.explanation);
  const [subjectId, setSubjectId] = useState(item.subjectId ?? '');
  const [examYear, setExamYear] = useState(item.examYear?.toString() ?? '');

  return (
    <Modal open onClose={onClose} title="Edit question">
      <div className="space-y-3">
        <textarea className="input h-24 w-full text-sm" value={question} onChange={(e) => setQuestion(e.target.value)} />
        {options.map((opt, idx) => (
          <div key={idx} className="flex items-center gap-2">
            <button
              className={`h-8 w-8 shrink-0 rounded-full text-xs font-bold ${
                correctIndex === idx ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-500 dark:bg-slate-800'
              }`}
              onClick={() => setCorrectIndex(idx)}
              title="Mark as correct"
            >
              {'ABCD'[idx]}
            </button>
            <input
              className="input flex-1 text-sm"
              value={opt}
              onChange={(e) => setOptions((prev) => prev.map((o, i) => (i === idx ? e.target.value : o)))}
            />
          </div>
        ))}
        <button
          type="button"
          className={`btn-ghost w-full text-sm ${correctIndex < 0 ? 'border border-amber-500 text-amber-600' : ''}`}
          onClick={() => setCorrectIndex(-1)}
        >
          {correctIndex < 0 ? 'Answer unknown' : 'Clear answer / Mark unknown'}
        </button>
        <textarea
          className="input h-20 w-full text-sm"
          placeholder="Explanation"
          value={explanation}
          onChange={(e) => setExplanation(e.target.value)}
        />
        <div className="grid grid-cols-2 gap-2">
          <select className="input text-sm" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
            <option value="">No subject</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <input
            className="input text-sm"
            placeholder="Exam year"
            inputMode="numeric"
            value={examYear}
            onChange={(e) => setExamYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
          />
        </div>
        <button
          className="btn-primary w-full"
          onClick={() =>
            onSave({
              ...item,
              question: question.trim(),
              options,
              correctIndex,
              explanation: explanation.trim(),
              subjectId: subjectId || null,
              examYear: examYear ? Number(examYear) : null,
              needsVerification: correctIndex < 0 ? true : item.needsVerification,
              verified: correctIndex < 0 ? false : item.verified,
            })
          }
        >
          Save changes
        </button>
      </div>
    </Modal>
  );
}
