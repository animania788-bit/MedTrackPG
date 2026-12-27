import { useEffect, useMemo, useState } from 'react';
import { Brain, Check, FileText, LoaderCircle, MessageSquareText, Pencil, Settings2, Sparkles, Trash2, Upload, Wand2, X, Download, Wifi, WifiOff } from 'lucide-react';
import { getAISettings, getAll, getRecord, put, putMany, remove as dbRemove } from '@/lib/db';
import { DEFAULT_AI_SETTINGS as JS_DEFAULTS, generateAssistantResponse, generateFlashcards, generateGeneralFlashcards, generateGeneralMCQs, generateGeneralResponse, generateMCQs, selectRelevantPages, testQwenConnection } from '@/lib/ai.js';
import { extractPdfPages, extractTextFilePages } from '@/lib/pdf';
import { Modal, SectionTitle } from '@/components/ui';
import { uid, type QuestionBankItem } from '@/lib/types';
import { fingerprintQuestion } from '@/lib/questionbank';
import { downloadCSV, parseCSV } from '@/lib/csv';
import type { AISettings, GeneratedFlashcard, GeneratedMCQ, GeneratedResponse, StudyDocument } from '@/lib/types';

const DEFAULT_AI_SETTINGS = JS_DEFAULTS as AISettings;
type Mode = 'documents' | 'generate' | 'results';
type ConnectionState = 'not-tested' | 'connected' | 'disconnected' | 'generating';

export default function AIStudy() {
  const [mode, setMode] = useState<Mode>('documents');
  const [documents, setDocuments] = useState<StudyDocument[]>([]);
  const [mcqs, setMcqs] = useState<GeneratedMCQ[]>([]);
  const [cards, setCards] = useState<GeneratedFlashcard[]>([]);
  const [responses, setResponses] = useState<GeneratedResponse[]>([]);
  const [aiSettings, setAISettings] = useState<AISettings>(DEFAULT_AI_SETTINGS);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [connection, setConnection] = useState<ConnectionState>('not-tested');

  useEffect(() => {
    let live = true;
    Promise.all([
      getAll('documents'), getAll('generatedMCQs'), getAll('generatedFlashcards'),
      getAll('generatedResponses'), getAISettings(),
    ]).then(([docs, questions, flashcards, savedResponses, savedSettings]) => {
      if (!live) return;
      setDocuments(docs);
      setMcqs(questions);
      setCards(flashcards);
      setResponses(savedResponses);
      if (savedSettings) setAISettings({ ...DEFAULT_AI_SETTINGS, ...savedSettings, onlineApiKey: '', geminiApiKey: '' } as AISettings);
    }).catch((error) => {
      if (live) setMessage(error instanceof Error ? error.message : 'Could not load saved AI data.');
    });
    return () => { live = false; };
  }, []);

  const refreshResults = async () => {
    const [questions, flashcards, savedResponses] = await Promise.all([
      getAll('generatedMCQs'), getAll('generatedFlashcards'), getAll('generatedResponses'),
    ]);
    setMcqs(questions);
    setCards(flashcards);
    setResponses(savedResponses);
  };

  const importSource = async (file: File) => {
    setBusy(true);
    setMessage(null);
    try {
      if (file.size > 50 * 1024 * 1024) throw new Error('For tablet memory safety, import files up to 50 MB. Split larger PDFs first.');
      const extension = file.name.toLowerCase().split('.').pop();
      const isPdf = file.type === 'application/pdf' || extension === 'pdf';
      const supportedText = ['txt', 'md', 'markdown', 'csv'];
      if (!isPdf && !supportedText.includes(extension || '')) {
        throw new Error('Choose a PDF, TXT, Markdown or CSV text file. Word documents are not supported in this version.');
      }
      const pages = isPdf ? await extractPdfPages(file) : await extractTextFilePages(file);
      if (pages.length > 500) throw new Error('This file has more than 500 text chunks/pages. Split it into smaller files first.');
      if (!pages.length) {
        throw new Error(isPdf
          ? 'No selectable text was found. This may be a scanned PDF; OCR is not included.'
          : 'The selected text file is empty.');
      }
      const document: StudyDocument = {
        id: uid(), name: file.name, type: isPdf ? 'pdf' : 'text',
        sizeBytes: file.size, pageCount: pages.length, pages, createdAt: Date.now(),
      };
      await put('documents', document);
      setDocuments((prev) => [...prev, document]);
      setMessage(`${file.name} saved locally (${pages.length} text chunks).`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The source could not be imported.');
    } finally {
      setBusy(false);
    }
  };

  const deleteDocument = async (id: string) => {
    if (!confirm('Delete this source file and its extracted text? Already generated questions and cards will remain.')) return;
    await dbRemove('documents', id);
    setDocuments((prev) => prev.filter((document) => document.id !== id));
  };

  const connectionLabel = connection === 'connected' ? 'Connected' : connection === 'generating' ? 'Generating' : connection === 'disconnected' ? 'Disconnected' : 'Not tested';
  const StatusIcon = connection === 'connected' ? Wifi : connection === 'generating' ? LoaderCircle : WifiOff;

  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">Local Qwen workspace</p>
          <h1 className="text-2xl font-extrabold tracking-tight">AI Study Lab</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Extract notes on-device, then generate and save study material.</p>
          <p className={`mt-2 inline-flex items-center gap-1.5 text-xs font-semibold ${connection === 'connected' ? 'text-emerald-600' : connection === 'disconnected' ? 'text-rose-600' : 'text-slate-500'}`}>
            <StatusIcon size={14} className={connection === 'generating' ? 'animate-spin' : ''} /> AI status: {connectionLabel}
          </p>
        </div>
        <button className="btn-secondary px-3" onClick={() => setShowSettings(true)} aria-label="AI settings"><Settings2 size={18} /></button>
      </header>

      <div className="flex gap-1 overflow-x-auto rounded-xl bg-slate-200 p-1 dark:bg-slate-800">
        {([['documents', 'Sources', FileText], ['generate', 'Generate', Wand2], ['results', 'Saved', Brain]] as const).map(([id, label, Icon]) => (
          <button key={id} onClick={() => setMode(id)} className={`flex min-w-fit flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-bold ${mode === id ? 'bg-white text-teal-700 shadow-sm dark:bg-slate-700 dark:text-teal-300' : 'text-slate-500'}`}>
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      {mode === 'documents' && (
        <section className="space-y-4">
          <div className="card border-teal-200 bg-teal-50 p-4 dark:border-teal-900 dark:bg-teal-950/30">
            <div className="flex gap-3"><Sparkles className="mt-0.5 shrink-0 text-teal-600" size={20} /><div><p className="font-bold text-teal-800 dark:text-teal-200">Add a note source</p><p className="mt-1 text-sm text-teal-700/80 dark:text-teal-300/80">PDF extraction and TXT/MD/CSV reading happen in this browser. Extracted text is stored in IndexedDB. Scanned PDFs need OCR, which is not included.</p></div></div>
            <label className="btn-primary mt-3 w-full cursor-pointer"><Upload size={16} /> {busy ? 'Extracting text…' : 'Import PDF / TXT / MD'}<input className="hidden" type="file" accept="application/pdf,.pdf,text/plain,.txt,.md,.markdown,.csv,text/markdown,text/csv" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void importSource(file); event.target.value = ''; }} /></label>
          </div>
          <div className="flex items-center justify-between gap-2"><SectionTitle>Saved sources ({documents.length})</SectionTitle><a className="text-xs font-semibold text-teal-700 underline dark:text-teal-300" href="https://notebooklm.google.com/" target="_blank" rel="noreferrer">Open NotebookLM</a></div>
          {documents.length === 0 ? <div className="card p-6 text-center text-sm text-slate-500">Import a text-based PDF or a TXT/Markdown file to begin.</div> : <div className="space-y-2">{documents.map((document) => <div key={document.id} className="card flex items-center gap-3 p-3.5"><FileText className="shrink-0 text-rose-500" size={20} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{document.name}</p><p className="text-xs text-slate-400">{document.type.toUpperCase()} · {document.pageCount} text chunks · {(document.sizeBytes / 1048576).toFixed(1)} MB</p></div><button className="btn-secondary px-2 text-xs" onClick={() => exportNotebookLMSource(document)} title="Export text for NotebookLM"><Download size={14} /> Export</button><button className="btn-ghost text-xs text-rose-600" onClick={() => void deleteDocument(document.id)}>Delete</button></div>)}</div>}
        </section>
      )}

      {mode === 'generate' && <GeneratePanel documents={documents} aiSettings={aiSettings} onGenerated={async () => { await refreshResults(); setMode('results'); }} onMessage={setMessage} onStatus={setConnection} />}
      {mode === 'results' && <ResultsPanel mcqs={mcqs} cards={cards} responses={responses} onChanged={refreshResults} />}

      {message && <div className="card border-teal-300 bg-teal-50 p-4 text-sm font-medium text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-200">{message}</div>}

      <AISettingsModal
        open={showSettings}
        settings={aiSettings}
        onClose={() => setShowSettings(false)}
        onStatus={(state) => setConnection(state)}
        onSaved={(next) => { setAISettings(next); setConnection('not-tested'); setMessage(next.provider === 'online' || next.provider === 'gemini' ? 'Online provider settings saved. Its API key is held only until this page reloads; enter it again when needed.' : 'Local AI settings saved.'); }}
      />
    </div>
  );
}

type DetectedChapter = { id: string; title: string; startPage: number; endPage: number };

function detectDocumentChapters(document: StudyDocument): DetectedChapter[] {
  const found: Array<{ id: string; title: string; startPage: number }> = [];
  const seen = new Set<string>();
  const headingPattern = /^\\s*(chapter|chap\\.?|unit|section)\\s+([0-9]+|[ivxlcdm]+)\\s*[:.\\-–—]?\\s*(.*?)\\s*$/gim;
  for (const page of document.pages) {
    for (const line of page.text.split(/\\r?\\n/)) {
      const match = headingPattern.exec(line);
      if (!match) continue;
      const kind = match[1].toLowerCase().startsWith('chap') ? 'Chapter' : match[1][0].toUpperCase() + match[1].slice(1).replace('.', '');
      const number = match[2].toUpperCase();
      const detail = match[3].replace(/^[-:–—.\\s]+/, '').trim();
      const title = detail ? `${kind} ${number}: ${detail}` : `${kind} ${number}`;
      const key = `${kind.toLowerCase()}-${number}-${page.pageNumber}`;
      if (!seen.has(key)) {
        found.push({ id: key, title, startPage: page.pageNumber });
        seen.add(key);
      }
      headingPattern.lastIndex = 0;
    }
  }
  const unique = found.filter((chapter, index) => found.findIndex((item) => item.title.toLowerCase() === chapter.title.toLowerCase()) === index);
  return unique.map((chapter, index) => ({
    ...chapter,
    endPage: Math.max(chapter.startPage, (unique[index + 1]?.startPage ?? document.pageCount + 1) - 1),
  }));
}

function GeneratePanel({ documents, aiSettings, onGenerated, onMessage, onStatus }: { documents: StudyDocument[]; aiSettings: AISettings; onGenerated: () => Promise<void>; onMessage: (message: string) => void; onStatus: (status: ConnectionState) => void }) {
  const [documentId, setDocumentId] = useState('');
  const [kind, setKind] = useState<'mcq' | 'anki' | 'summary' | 'explanation' | 'clinical' | 'viva'>('mcq');
  const [query, setQuery] = useState('');
  const [count, setCount] = useState(10);
  const [startPage, setStartPage] = useState(1);
  const [endPage, setEndPage] = useState(0);\n  const [chapterId, setChapterId] = useState('');
  const [difficulty, setDifficulty] = useState<'mixed' | 'easy' | 'moderate' | 'difficult'>('mixed');
  const [examStyle, setExamStyle] = useState<'NEET-PG' | 'INI-CET' | 'MBBS'>('NEET-PG');
  const [clinical, setClinical] = useState(true);
  const [sourceOnly, setSourceOnly] = useState(true);
  const [busy, setBusy] = useState(false);
  const selected = useMemo(() => documents.find((document) => document.id === documentId), [documents, documentId]);\n  const detectedChapters = useMemo(() => selected ? detectDocumentChapters(selected) : [], [selected]);

  const run = async () => {
    if (!selected && !query.trim()) return onMessage('Choose a source document or enter a topic/question for general AI generation.');
    if (aiSettings.provider === 'local' && !aiSettings.endpointUrl) return onMessage('Open AI Settings and paste the local API base URL shown by the running runtime.');
    if (aiSettings.provider === 'gemini' && !aiSettings.geminiApiKey) return onMessage('Open AI Settings and enter your Gemini API key from Google AI Studio.');
    if (aiSettings.provider === 'online') {
      if (!aiSettings.onlineEndpointUrl || !aiSettings.onlineModel || !aiSettings.onlineApiKey) return onMessage('Complete the online endpoint, model and API key in AI Settings.');
      const consent = confirm('This request sends your prompt and, if selected, extracted medical-note text to the online AI provider you configured. Continue?');
      if (!consent) return;
    }
    if (aiSettings.provider === 'gemini') {
      if (!aiSettings.geminiApiKey || !aiSettings.geminiModel) return onMessage('Complete the Gemini model and API key in AI Settings.');
      const consent = confirm('This request sends your prompt and selected extracted source text to Google Gemini. Continue?');
      if (!consent) return;
    }
    setBusy(true);
    onStatus('generating');
    onMessage('');
    try {
      const documentPages = selected ? selected.pages.filter((page) => page.pageNumber >= startPage && (!endPage || page.pageNumber <= endPage)) : [];
      const pages = selected ? (documentPages.length ? documentPages : selectRelevantPages(selected, query)) : [];
      if (selected && !pages.length) throw new Error('No text pages were available in this source.');
      const effectiveSourceOnly = Boolean(selected && sourceOnly);
      if (kind === 'mcq') {
        const generated = selected
          ? await generateMCQs(aiSettings, selected, pages, count, clinical, effectiveSourceOnly, { difficulty, examStyle })
          : await generateGeneralMCQs(aiSettings, query, count, clinical);
        await putMany('generatedMCQs', generated);
      } else if (kind === 'anki') {
        const generated = selected
          ? await generateFlashcards(aiSettings, selected, pages, count, effectiveSourceOnly)
          : await generateGeneralFlashcards(aiSettings, query, count);
        await putMany('generatedFlashcards', generated);
      } else {
        const generated = selected
          ? await generateAssistantResponse(aiSettings, selected, pages, kind, query || 'Create a useful study response from these notes.', effectiveSourceOnly)
          : await generateGeneralResponse(aiSettings, kind, query);
        await put('generatedResponses', generated);
      }
      onStatus('connected');
      await onGenerated();
    } catch (error) {
      onStatus('disconnected');
      onMessage(error instanceof Error ? `Generation failed: ${error.message}` : 'Generation failed. Check the AI endpoint and model settings.');
    } finally {
      setBusy(false);
    }
  };

  return <section className="card space-y-4 p-5">
    <div className="flex items-center gap-2"><Wand2 className="text-teal-600" size={18} /><h2 className="font-bold">Generate study material</h2></div>
    <div><label className="label">Source document</label><select className="input" value={documentId} onChange={(event) => setDocumentId(event.target.value)}><option value="">No source — general AI topic</option>{documents.map((document) => <option key={document.id} value={document.id}>{document.name}</option>)}</select></div>
    <div><label className="label">Chapter / topic (optional)</label><input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="e.g. acute appendicitis, inflammation, pharmacology" /></div>
    {selected && <div className="space-y-2">
      <div><label className="label">Detected chapter / section</label><select className="input" value={chapterId} onChange={(event) => { const nextId = event.target.value; setChapterId(nextId); const chapter = detectedChapters.find((item) => item.id === nextId); if (chapter) { setQuery(chapter.title); setStartPage(chapter.startPage); setEndPage(chapter.endPage); } }}><option value="">Manual page range / whole source</option>{detectedChapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title} · pages {chapter.startPage}–{chapter.endPage}</option>)}</select></div>
      <div className="grid grid-cols-2 gap-2"><div><label className="label">Start page (editable)</label><input className="input" type="number" min={1} max={selected.pageCount} value={startPage} onChange={(event) => { setChapterId(''); setStartPage(Math.min(selected.pageCount, Math.max(1, Number(event.target.value) || 1))); }} /></div><div><label className="label">End page (editable)</label><input className="input" type="number" min={0} max={selected.pageCount} value={endPage} onChange={(event) => { setChapterId(''); setEndPage(Math.min(selected.pageCount, Math.max(0, Number(event.target.value) || 0))); }} /></div></div>
      <p className="text-xs text-slate-500">{detectedChapters.length ? `Detected ${detectedChapters.length} possible chapter/section headings. Check the title and page range before generating; headings are heuristic and may need correction.` : 'No numbered chapter or unit headings were detected. Use the editable page range or enter a topic manually.'}</p>
    </div>}
    <div><label className="label">Output</label><div className="flex flex-wrap gap-2">
      {([['mcq', 'MCQs'], ['anki', 'Anki cards'], ['summary', 'Summary'], ['explanation', 'Explain'], ['clinical', 'Clinical'], ['viva', 'Viva']] as const).map(([value, label]) => <button key={value} className={`btn-secondary flex-1 ${kind === value ? 'ring-2 ring-teal-500' : ''}`} onClick={() => setKind(value)}>{label}</button>)}
    </div></div>
    {(kind === 'mcq' || kind === 'anki') && <div><label className="label">Number of items</label><select className="input" value={count} onChange={(event) => setCount(Number(event.target.value))}>{[10, 25, 50, 100].map((value) => <option key={value} value={value}>{value}</option>)}</select></div>}
    {kind === 'mcq' && <div className="grid grid-cols-2 gap-2"><div><label className="label">Difficulty</label><select className="input" value={difficulty} onChange={(event) => setDifficulty(event.target.value as typeof difficulty)}><option value="mixed">Mixed</option><option value="easy">Easy</option><option value="moderate">Moderate</option><option value="difficult">Difficult</option></select></div><div><label className="label">Exam style</label><select className="input" value={examStyle} onChange={(event) => setExamStyle(event.target.value as typeof examStyle)}><option value="NEET-PG">NEET-PG</option><option value="INI-CET">INI-CET</option><option value="MBBS">MBBS</option></select></div></div>}
    {kind === 'mcq' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={clinical} onChange={(event) => setClinical(event.target.checked)} className="accent-teal-600" /> Include clinical case questions</label>}
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={sourceOnly} disabled={!selected} onChange={(event) => setSourceOnly(event.target.checked)} className="mt-1 accent-teal-600" /><span><strong>Source-only mode</strong><span className="block text-xs text-slate-500">Available only with a selected document. With no source selected, Qwen uses general model knowledge. AI output still needs medical verification.</span></span></label>
    {kind !== 'mcq' && kind !== 'anki' && <p className="text-xs text-slate-400">Enter a topic or question above to focus the response. The selected source text is still provided.</p>}
    <button className="btn-primary w-full" disabled={busy} onClick={() => void run()}>{busy ? <><LoaderCircle className="animate-spin" size={16} /> Generating…</> : <><MessageSquareText size={16} /> Generate with {aiSettings.provider === 'online' ? 'online AI' : aiSettings.provider === 'gemini' ? 'Gemini' : 'local Qwen'}</>}</button>
    <p className="text-xs text-slate-400">Local mode sends text only to your configured local server. Online and Gemini modes ask before sending prompt or source text. With no source selected, enter a topic such as acute appendicitis.</p>
  </section>;
}

function exportNotebookLMSource(source: StudyDocument) {
  const content = [
    `# ${source.name}`,
    `Imported into MedTrack PG · ${source.pageCount} pages/chunks`,
    '',
    ...source.pages.map((page) => `## Page ${page.pageNumber}\n\n${page.text}`),
  ].join('\n\n');
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${source.name.replace(/[^a-z0-9-_]+/gi, '_')}-notebooklm.md`;
  link.click();
  URL.revokeObjectURL(url);
}

function exportAnki(cards: GeneratedFlashcard[]) {
  downloadCSV('medtrack-anki-cards.csv', [['Front', 'Back'], ...cards.map((card) => [card.front, card.back])]);
}

function ResultsPanel({ mcqs, cards, responses, onChanged }: { mcqs: GeneratedMCQ[]; cards: GeneratedFlashcard[]; responses: GeneratedResponse[]; onChanged: () => Promise<void> }) {
  const [creating, setCreating] = useState(false);
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [importMessage, setImportMessage] = useState('');
  const dueCards = cards.filter((card) => !card.nextReviewAt || card.nextReviewAt <= Date.now()).length;

  const createCard = async () => {
    if (!front.trim() || !back.trim()) return;
    const now = Date.now();
    await put('generatedFlashcards', {
      id: uid(), front: front.trim(), back: back.trim(), explanation: '',
      sourceDocumentId: '', sourceDocumentName: 'Manual card', sourcePage: null,
      reviewStage: -1, nextReviewAt: null, reviewCount: 0, createdAt: now,
    });
    setFront(''); setBack(''); setCreating(false); await onChanged();
  };

  const importCards = async (file: File) => {
    try {
      const rows = parseCSV(await file.text());
      const header = rows[0]?.map((cell) => cell.trim().toLowerCase()) ?? [];
      const first = header[0] ?? '';
      const skipHeader = ['front', 'question', 'field 1'].includes(first);
      const importedRows = rows.slice(skipHeader ? 1 : 0).filter((row) => row[0]?.trim() && row[1]?.trim()).slice(0, 1000);
      if (!importedRows.length) throw new Error('No valid two-column cards were found. Expected Front,Back columns.');
      const now = Date.now();
      await putMany('generatedFlashcards', importedRows.map((row) => ({
        id: uid(), front: row[0].trim(), back: row[1].trim(), explanation: '',
        sourceDocumentId: '', sourceDocumentName: `Imported: ${file.name}`, sourcePage: null,
        reviewStage: -1, nextReviewAt: null, reviewCount: 0, createdAt: now,
      })));
      setImportMessage(`Imported ${importedRows.length} cards from ${file.name}.`);
      await onChanged();
    } catch (error) {
      setImportMessage(error instanceof Error ? error.message : 'Could not import this CSV file.');
    }
  };

  return <section className="space-y-5">
    <div>
      <SectionTitle>Saved MCQs ({mcqs.length})</SectionTitle>
      <p className="mb-2 text-xs text-slate-500">Attempts: {mcqs.reduce((sum, item) => sum + (item.attemptCount ?? 0), 0)} · Correct: {mcqs.reduce((sum, item) => sum + (item.correctCount ?? 0), 0)}</p>
      <div className="space-y-3">{mcqs.slice().reverse().map((mcq) => <McqCard key={mcq.id} mcq={mcq} onChanged={onChanged} />)}</div>
    </div>
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div><SectionTitle>Anki cards ({cards.length})</SectionTitle><p className="text-xs text-slate-500">Due for review: {dueCards}</p></div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary px-3 text-xs" onClick={() => setCreating((value) => !value)}><Sparkles size={14} /> Add card</button>
          <button className="btn-secondary px-3 text-xs" disabled={!cards.length} onClick={() => exportAnki(cards)}><Download size={14} /> Export CSV</button>
          <label className="btn-secondary cursor-pointer px-3 text-xs"><Upload size={14} /> Import CSV<input className="hidden" type="file" accept=".csv,text/csv" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importCards(file); event.target.value = ''; }} /></label>
        </div>
      </div>
      {creating && <div className="card mb-3 space-y-2 p-3"><input className="input" placeholder="Front / question" value={front} onChange={(event) => setFront(event.target.value)} /><textarea className="input" rows={3} placeholder="Back / answer" value={back} onChange={(event) => setBack(event.target.value)} /><div className="flex gap-2"><button className="btn-primary flex-1" disabled={!front.trim() || !back.trim()} onClick={() => void createCard()}>Save card</button><button className="btn-secondary" onClick={() => setCreating(false)}>Cancel</button></div></div>}
      {importMessage && <p className="mb-2 text-xs text-slate-500">{importMessage}</p>}
      <div className="space-y-3">{cards.slice().sort((a, b) => (a.nextReviewAt ?? 0) - (b.nextReviewAt ?? 0)).map((card) => <FlashcardCard key={card.id} card={card} onChanged={onChanged} />)}</div>
    </div>
    <div><SectionTitle>Assistant responses ({responses.length})</SectionTitle><div className="space-y-3">{responses.slice().reverse().map((response) => <ResponseCard key={response.id} response={response} onChanged={onChanged} />)}</div></div>
  </section>;
}

function McqCard({ mcq, onChanged }: { mcq: GeneratedMCQ; onChanged: () => Promise<void> }) {
  const [bankMessage, setBankMessage] = useState('');
  const addToQuestionBank = async () => {
    const fingerprint = fingerprintQuestion(mcq.question, mcq.options);
    const existing = await getAll('questionBank');
    if (existing.some((item) => item.fingerprint === fingerprint)) { setBankMessage('Already exists in Question Bank.'); return; }
    const item: QuestionBankItem = {
      id: uid(), source: 'ai', question: mcq.question, options: mcq.options,
      correctIndex: mcq.correctIndex, explanation: mcq.explanation, subjectId: null,
      examYear: null, difficulty: mcq.difficulty, optionExplanations: mcq.optionExplanations, sourceDocumentId: mcq.sourceDocumentId,
      sourceDocumentName: mcq.sourceDocumentName, sourcePage: mcq.sourcePage,
      needsVerification: true, verified: false, tags: [], fingerprint,
      attemptCount: 0, correctCount: 0, createdAt: Date.now(),
    };
    await put('questionBank', item);
    setBankMessage('Added to Question Bank — answer needs verification.');
  };
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(mcq);
  const [choice, setChoice] = useState<number | null>(null);
  const [savingAttempt, setSavingAttempt] = useState(false);
  const save = async () => { await put('generatedMCQs', draft); setEditing(false); await onChanged(); };
  const remove = async () => { if (!confirm('Delete this saved MCQ?')) return; await dbRemove('generatedMCQs', mcq.id); await onChanged(); };
  const answer = async (index: number) => {
    if (choice !== null || savingAttempt) return;
    setChoice(index);
    setSavingAttempt(true);
    try {
      const latest = await getRecord('generatedMCQs', mcq.id);
      if (latest) await put('generatedMCQs', {
        ...latest,
        attemptCount: (latest.attemptCount ?? 0) + 1,
        correctCount: (latest.correctCount ?? 0) + (index === latest.correctIndex ? 1 : 0),
        lastAttemptAt: Date.now(),
      });
      await onChanged();
    } finally { setSavingAttempt(false); }
  };
  if (!editing) return <article className="card space-y-3 p-4">
    <div className="flex items-start justify-between gap-2"><p className="font-semibold">{mcq.question}</p><span className="flex shrink-0 gap-1"><button className="btn-ghost p-1.5 text-slate-400 hover:text-teal-600" aria-label="Edit" onClick={() => { setDraft(mcq); setEditing(true); }}><Pencil size={14} /></button><button className="btn-ghost p-1.5 text-slate-400 hover:text-rose-500" aria-label="Delete" onClick={() => void remove()}><Trash2 size={14} /></button></span></div>
    <ol className="space-y-2 text-sm">{mcq.options.map((option, index) => <li key={`${mcq.id}-${index}`}><button disabled={choice !== null} onClick={() => void answer(index)} className={`w-full rounded-lg border p-2.5 text-left ${choice === null ? 'border-slate-200 dark:border-slate-700' : index === mcq.correctIndex ? 'border-emerald-400 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300' : index === choice ? 'border-rose-400 bg-rose-50 text-rose-800 dark:bg-rose-950/30 dark:text-rose-300' : 'border-slate-200 opacity-70 dark:border-slate-700'}`}><strong className="mr-2">{String.fromCharCode(65 + index)}.</strong>{option}</button></li>)}</ol>
    {choice !== null && <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800"><p className={`font-bold ${choice === mcq.correctIndex ? 'text-emerald-600' : 'text-rose-600'}`}>{choice === mcq.correctIndex ? 'Correct' : `Incorrect — correct answer: ${String.fromCharCode(65 + mcq.correctIndex)}`}</p><p className="mt-1 leading-6"><strong>Explanation:</strong> {mcq.explanation}</p><button className="btn-secondary mt-2 text-xs" onClick={() => setChoice(null)}>Try again</button></div>}
    <button className="btn-secondary w-full text-xs" onClick={() => void addToQuestionBank()}><Check size={14} /> Add to Question Bank</button>
    {bankMessage && <p className="text-xs text-teal-700 dark:text-teal-300">{bankMessage}</p>}
    <p className="text-xs text-slate-400">{mcq.sourceDocumentName} · page {mcq.sourcePage ?? 'not supplied'} · {mcq.difficulty} · attempts {mcq.attemptCount ?? 0}</p>
  </article>;
  return <article className="card space-y-2 p-4 ring-2 ring-teal-500"><textarea className="input" value={draft.question} onChange={(e) => setDraft({ ...draft, question: e.target.value })} />{draft.options.map((option, index) => <div key={index} className="flex items-center gap-2"><input type="radio" name={`correct-${mcq.id}`} checked={draft.correctIndex === index} onChange={() => setDraft({ ...draft, correctIndex: index })} aria-label={`Mark option ${index + 1} correct`} /><input className="input" value={option} onChange={(e) => setDraft({ ...draft, options: draft.options.map((o, i) => (i === index ? e.target.value : o)) })} /></div>)}<textarea className="input" rows={3} value={draft.explanation} onChange={(e) => setDraft({ ...draft, explanation: e.target.value })} /><div className="flex gap-2"><button className="btn-primary flex-1" onClick={() => void save()}><Check size={15} /> Save</button><button className="btn-secondary flex-1" onClick={() => setEditing(false)}><X size={15} /> Cancel</button></div></article>;
}

function FlashcardCard({ card, onChanged }: { card: GeneratedFlashcard; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [draft, setDraft] = useState(card);
  const save = async () => { await put('generatedFlashcards', draft); setEditing(false); await onChanged(); };
  const remove = async () => { if (!confirm('Delete this flashcard?')) return; await dbRemove('generatedFlashcards', card.id); await onChanged(); };
  const rate = async (known: boolean) => {
    const intervals = [1, 3, 7, 15, 30];
    const stage = known ? Math.min(intervals.length - 1, Math.max(0, (card.reviewStage ?? -1) + 1)) : 0;
    const nextReviewAt = Date.now() + intervals[stage] * 86400000;
    await put('generatedFlashcards', { ...card, reviewStage: stage, nextReviewAt, lastReviewedAt: Date.now(), reviewCount: (card.reviewCount ?? 0) + 1 });
    setRevealed(false);
    await onChanged();
  };
  const due = !card.nextReviewAt || card.nextReviewAt <= Date.now();
  const dueText = card.nextReviewAt ? `Due ${new Date(card.nextReviewAt).toLocaleDateString()}` : 'New · due now';
  if (!editing) return <article className="card space-y-2 p-4"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="mb-1 flex flex-wrap items-center gap-2"><span className="text-xs font-bold uppercase tracking-wide text-teal-600">Front</span><span className={`text-xs ${due ? 'text-amber-600' : 'text-slate-400'}`}>{dueText}</span></div><p className="font-semibold">{card.front}</p>{revealed && <><p className="mt-2 text-xs font-bold uppercase tracking-wide text-sky-600">Back</p><p className="text-sm leading-6">{card.back}</p></>}</div><span className="flex shrink-0 gap-1"><button className="btn-ghost p-1.5 text-slate-400 hover:text-teal-600" aria-label="Edit" onClick={() => { setDraft(card); setEditing(true); }}><Pencil size={14} /></button><button className="btn-ghost p-1.5 text-slate-400 hover:text-rose-500" aria-label="Delete" onClick={() => void remove()}><Trash2 size={14} /></button></span></div><button className="btn-secondary text-xs" onClick={() => setRevealed((value) => !value)}>{revealed ? 'Hide answer' : 'Reveal answer'}</button>{revealed && <div className="flex gap-2"><button className="btn-secondary flex-1" onClick={() => void rate(false)}>Again · 1 day</button><button className="btn-primary flex-1" onClick={() => void rate(true)}>Know it</button></div>}<p className="text-xs text-slate-400">{card.sourceDocumentName || 'Manual card'}{card.sourcePage ? ` · page ${card.sourcePage}` : ''} · reviewed {card.reviewCount ?? 0} times</p></article>;
  return <article className="card space-y-2 p-4 ring-2 ring-teal-500"><input className="input" value={draft.front} onChange={(e) => setDraft({ ...draft, front: e.target.value })} /><textarea className="input" rows={3} value={draft.back} onChange={(e) => setDraft({ ...draft, back: e.target.value })} /><div className="flex gap-2"><button className="btn-primary flex-1" onClick={() => void save()}><Check size={15} /> Save</button><button className="btn-secondary flex-1" onClick={() => setEditing(false)}><X size={15} /> Cancel</button></div></article>;
}

function ResponseCard({ response, onChanged }: { response: GeneratedResponse; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(response);
  const save = async () => { await put('generatedResponses', draft); setEditing(false); await onChanged(); };
  const remove = async () => { if (!confirm('Delete this saved response?')) return; await dbRemove('generatedResponses', response.id); await onChanged(); };
  if (!editing) return <article className="card space-y-2 p-4"><div className="flex items-start justify-between gap-2"><p className="text-xs font-bold uppercase tracking-wide text-teal-600">{response.kind}</p><span className="flex shrink-0 gap-1"><button className="btn-ghost p-1.5 text-slate-400 hover:text-teal-600" aria-label="Edit" onClick={() => { setDraft(response); setEditing(true); }}><Pencil size={14} /></button><button className="btn-ghost p-1.5 text-slate-400 hover:text-rose-500" aria-label="Delete" onClick={() => void remove()}><Trash2 size={14} /></button></span></div><p className="whitespace-pre-wrap text-sm leading-6">{response.answer}</p><p className="text-xs text-slate-400">{response.sourceDocumentName} · pages {response.sourcePages.join(', ') || 'not supplied'}</p></article>;
  return <article className="card space-y-2 p-4 ring-2 ring-teal-500"><textarea className="input" rows={6} value={draft.answer} onChange={(e) => setDraft({ ...draft, answer: e.target.value })} /><div className="flex gap-2"><button className="btn-primary flex-1" onClick={() => void save()}><Check size={15} /> Save</button><button className="btn-secondary flex-1" onClick={() => setEditing(false)}><X size={15} /> Cancel</button></div></article>;
}

function AISettingsModal({ open, settings, onClose, onSaved, onStatus }: { open: boolean; settings: AISettings; onClose: () => void; onSaved: (settings: AISettings) => void; onStatus: (status: ConnectionState) => void }) {
  const [draft, setDraft] = useState(settings);
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => { if (open) { setDraft(settings); setStatus(null); } }, [open, settings]);
  if (!open) return null;
  return <Modal open={open} onClose={onClose} title="AI provider settings"><div className="space-y-3">
    <div className="card border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">Use the exact base URL and model name displayed by your running AI app. MedTrack does not guess the LM Player port. Local AI is the default.</div>
    <div><label className="label">Provider</label><select className="input" value={draft.provider ?? 'local'} onChange={(event) => setDraft({ ...draft, provider: event.target.value as 'local' | 'online' | 'gemini' })}><option value="local">Local Qwen</option><option value="online">OpenAI-compatible provider</option><option value="gemini">Google Gemini API</option></select></div>
    {(draft.provider ?? 'local') === 'local' ? <>
      <div><label className="label">Local API format</label><select className="input" value={draft.apiMode ?? 'openai'} onChange={(event) => setDraft({ ...draft, apiMode: event.target.value as 'openai' | 'ollama' })}><option value="openai">OpenAI-compatible</option><option value="ollama">Ollama native API</option></select></div>
      <div><label className="label">Local API base URL</label><input className="input" value={draft.endpointUrl} onChange={(event) => setDraft({ ...draft, endpointUrl: event.target.value })} placeholder="Paste the address shown in Local API settings" autoCapitalize="none" /></div>
      <div><label className="label">Exact model ID</label><input className="input" value={draft.model} onChange={(event) => setDraft({ ...draft, model: event.target.value })} placeholder="Copy model ID from the runtime" autoCapitalize="none" /></div>
      <div><label className="label">Optional local bearer token</label><input className="input" type="password" value={draft.authToken} onChange={(event) => setDraft({ ...draft, authToken: event.target.value })} autoComplete="off" /></div>
    </> : draft.provider === 'gemini' ? <>
      <div><label className="label">Gemini model ID</label><input className="input" value={draft.geminiModel ?? 'gemini-3.5-flash-lite'} onChange={(event) => setDraft({ ...draft, geminiModel: event.target.value })} placeholder="gemini-3.5-flash-lite" /></div>
      <div><label className="label">Gemini API key (not saved)</label><input className="input" type="password" value={draft.geminiApiKey ?? ''} onChange={(event) => setDraft({ ...draft, geminiApiKey: event.target.value })} autoComplete="off" /></div>
      <p className="text-xs text-slate-500">Create a key in Google AI Studio. It stays in memory only and is lost on reload. Direct browser API keys can be inspected by someone with access to this device. Use only your own key and monitor its quota.</p>
    </> : <>
      <div><label className="label">Online OpenAI-compatible endpoint</label><input className="input" value={draft.onlineEndpointUrl ?? ''} onChange={(event) => setDraft({ ...draft, onlineEndpointUrl: event.target.value })} placeholder="Provider API base URL" autoCapitalize="none" /></div>
      <div><label className="label">Online model ID</label><input className="input" value={draft.onlineModel ?? ''} onChange={(event) => setDraft({ ...draft, onlineModel: event.target.value })} /></div>
      <div><label className="label">Online API key (not saved to IndexedDB)</label><input className="input" type="password" value={draft.onlineApiKey ?? ''} onChange={(event) => setDraft({ ...draft, onlineApiKey: event.target.value })} autoComplete="off" /></div>
      <p className="text-xs text-slate-500">The key is kept in page memory only and is lost when this page reloads. Browser-based API keys cannot be treated as a secure secret.</p>
    </>}
    {status && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">{status}</p>}
    <button className="btn-secondary w-full" onClick={async () => { setStatus('Testing API…'); onStatus('not-tested'); try { const result = await testQwenConnection(draft); setStatus(`Connected. Models reported: ${result}`); onStatus('connected'); } catch (error) { const reason = error instanceof Error ? error.message : 'Could not connect.'; setStatus(reason); onStatus('disconnected'); } }}>Test connection</button>
    <button className="btn-primary w-full" onClick={async () => {
      const safeToPersist: AISettings = { ...draft, onlineApiKey: '', geminiApiKey: '' };
      await put('aiSettings', safeToPersist);
      onSaved(draft);
      onClose();
    }}>Save settings</button>
  </div></Modal>;
}
