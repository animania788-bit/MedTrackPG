import { uid, type MCQDifficulty, type QuestionBankItem, type QuestionSource } from './types';
import * as db from './db';

export interface ImportSummary {
  imported: number;
  duplicates: number;
  flagged: number;
  errors: string[];
}

const PDF_IMPORT_LIMIT = 500;

// ---------- OCR (Tesseract.js, loaded only when needed) ----------

let workerPromise: Promise<import('tesseract.js').Worker> | null = null;

async function ocrPage(canvas: HTMLCanvasElement): Promise<string> {
  if (!workerPromise) {
    workerPromise = import('tesseract.js').then((t) =>
      t.createWorker('eng'),
    );
  }
  const worker = await workerPromise;
  const { data } = await worker.recognize(canvas);
  return data.text ?? '';
}

// ---------- PDF text (with per-page OCR fallback for scanned pages) ----------

async function extractPdfPagesWithOcr(
  file: File,
  useOcr: boolean,
): Promise<{ pages: { pageNumber: number; text: string; ocr: boolean }[] }> {
  const { GlobalWorkerOptions, getDocument } = await import('pdfjs-dist');
  GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const pdf = await getDocument({ data: await file.arrayBuffer() }).promise;
  const pages: { pageNumber: number; text: string; ocr: boolean }[] = [];
  try {
    const maxPage = Math.min(pdf.numPages, PDF_IMPORT_LIMIT);
    for (let pageNumber = 1; pageNumber <= maxPage; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      let text = content.items.map((i) => ('str' in i ? i.str : '')).join(' ').replace(/\s+/g, ' ').trim();
      let ocr = false;
      if (!text && useOcr) {
        try {
          const viewport = page.getViewport({ scale: 2 });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            await page.render({ canvasContext: ctx, viewport }).promise;
            text = (await ocrPage(canvas)).replace(/\s+/g, ' ').trim();
            ocr = true;
          }
        } catch {
          // leave text empty; flagged below
        }
      }
      if (text) pages.push({ pageNumber, text, ocr });
      page.cleanup();
    }
  } finally {
    await pdf.destroy();
  }
  return { pages };
}

// ---------- Question parsing ----------

const OPTION_PATTERN = /^\s*(?:\(?([A-Da-d])\)?[).:]|([1-4])[).:])\s+/;

export function parseQuestionsFromText(text: string, source: QuestionSource): ParsedQuestion[] {
  const normalized = text
    .replace(/\r\n?/g, '\n')
    .replace(/[""]?/g, '"')
    .replace(/['']/g, "'");
  const blocks = normalized.split(/\n(?=\s*(?:Q(?:uestion)?\s*)?\d+\s*[.):])/);
  const out: ParsedQuestion[] = [];
  for (const block of blocks) {
    const q = parseQuestionBlock(block, source);
    if (q) out.push(q);
  }
  return out;
}

export interface ParsedQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  answerLineFound: boolean;
  examYear: number | null;
  source: QuestionSource;
}

function parseQuestionBlock(block: string, source: QuestionSource): ParsedQuestion | null {
  const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;

  const questionLine = lines[0].replace(/^\s*(?:Q(?:uestion)?\s*)?\d+\s*[.):]\s*/i, '').trim();
  if (questionLine.length < 10) return null;

  const options: string[] = [];
  let explanation = '';
  let answerLineFound = false;
  let correctIndex = -1;
  let examYear: number | null = null;

  const yearMatch = questionLine.match(/\b(19|20)\d{2}\b/);
  if (yearMatch) examYear = Number(yearMatch[0]);

  let currentOption = -1;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const optMatch = line.match(OPTION_PATTERN);
    if (optMatch && options.length < 4) {
      currentOption = options.length;
      options.push(line.replace(OPTION_PATTERN, '').trim());
      continue;
    }
    const ansMatch = line.match(/^\s*(?:Ans(?:wer)?\s*[:.]?\s*|\bAnswer\b\s*:?\s*)\(?([A-Da-d1-4])\)?\s*$/i);
    if (ansMatch && options.length) {
      const letter = ansMatch[1].toUpperCase();
      const idx = 'ABCD'.indexOf(letter) >= 0 ? 'ABCD'.indexOf(letter) : Number(letter) - 1;
      if (idx >= 0 && idx < options.length) {
        correctIndex = idx;
        answerLineFound = true;
      }
      continue;
    }
    if (/^\s*(?:Exp(?:lanation)?|Reason)\s*[:.]/i.test(line)) {
      explanation = line.replace(/^\s*(?:Exp(?:lanation)?|Reason)\s*[:.]\s*/i, '');
      continue;
    }
    if (currentOption >= 0 && explanation === '') {
      options[currentOption] += ` ${line}`;
    } else if (explanation !== '') {
      explanation += ` ${line}`;
    }
  }

  if (!questionLine || options.length !== 4 || correctIndex < 0) return null;
  return { question: questionLine, options, correctIndex, explanation, answerLineFound, examYear, source };
}

// ---------- Duplicate detection ----------

export function fingerprintQuestion(question: string, options: string[]): string {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  return `${norm(question).slice(0, 120)}|${options.map((o) => norm(o).slice(0, 60)).join('|')}`;
}

// ---------- Import pipeline ----------

export async function importFromPdf(
  file: File,
  source: QuestionSource,
  options: { useOcr: boolean; subjectId?: string | null },
): Promise<ImportSummary> {
  const { pages } = await extractPdfPagesWithOcr(file, options.useOcr);
  const all = pages.map((p) => ({ ...p, parsed: parseQuestionsFromText(p.text, source) }));
  const parsed = all.flatMap((p) => p.parsed.map((q) => ({ ...q, pageNumber: p.pageNumber, ocr: p.ocr })));

  const existing = new Set((await db.getAll('questionBank')).map((q) => q.fingerprint));
  const summary: ImportSummary = { imported: 0, duplicates: 0, flagged: 0, errors: [] };

  for (const q of parsed) {
    const fp = fingerprintQuestion(q.question, q.options);
    if (existing.has(fp)) {
      summary.duplicates++;
      continue;
    }
    existing.add(fp);
    const flagged = q.ocr || !q.answerLineFound;
    if (flagged) summary.flagged++;
    const item: QuestionBankItem = {
      id: uid(),
      source,
      question: q.question,
      options: q.options,
      correctIndex: q.correctIndex,
      explanation: q.explanation,
      subjectId: options.subjectId ?? null,
      examYear: q.examYear,
      difficulty: 'moderate',
      sourceDocumentName: file.name,
      sourcePage: q.pageNumber,
      ocrUsed: q.ocr,
      needsVerification: flagged,
      verified: false,
      tags: [],
      fingerprint: fp,
      attemptCount: 0,
      correctCount: 0,
      createdAt: Date.now(),
    };
    await db.put('questionBank', item);
    summary.imported++;
  }
  return summary;
}

export async function getAllQuestions(): Promise<QuestionBankItem[]> {
  return db.getAll('questionBank');
}

export async function updateQuestion(item: QuestionBankItem): Promise<void> {
  await db.put('questionBank', item);
}

export async function deleteQuestion(id: string): Promise<void> {
  await db.remove('questionBank', id);
}

export async function clearQuestionBank(): Promise<void> {
  const all = await db.getAll('questionBank');
  await db.putMany('questionBank', []);
  for (const q of all) await db.remove('questionBank', q.id);
}

export type { MCQDifficulty };
