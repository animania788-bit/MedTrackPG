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
      let text = content.items.map((i) => {
        if (!('str' in i)) return '';
        return i.str + (('hasEOL' in i && i.hasEOL) ? '\n' : ' ');
      }).join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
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
            text = (await ocrPage(canvas)).replace(/\r\n?/g, '\n').trim();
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

const OPTION_PATTERN = /(?:^|\s)(?:\(([A-Da-d])\)|([A-Da-d])[).:]|([1-4])[).:])\s+/g;

export function parseQuestionsFromText(text: string, source: QuestionSource): ParsedQuestion[] {
  const normalized = text
    .replace(/\r\n?/g, '\n')
    .replace(/[“”]/g, '"')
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
  questionNumber: number | null;
}

function parseQuestionBlock(block: string, source: QuestionSource): ParsedQuestion | null {
  const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return null;
  const numberMatch = lines[0].match(/^\s*(?:Q(?:uestion)?\s*)?(\d+)\s*[.):]/i);
  const questionNumber = numberMatch ? Number(numberMatch[1]) : null;

  const questionParts: string[] = [];
  const options: string[] = [];
  let explanation = '';
  let answerLineFound = false;
  let correctIndex = -1;
  let currentOption = -1;
  let readingExplanation = false;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    let line = lines[lineIndex];

    if (lineIndex === 0) {
      line = line.replace(/^\s*(?:Q(?:uestion)?\s*)?\d+\s*[.):]\s*/i, '').trim();
    }

    const answerMatch = line.match(/^(?:Ans(?:wer)?|Correct\s+answer)\s*[:.]?\s*\(?([A-Da-d1-4])\)?[.!]?\s*$/i);
    if (answerMatch) {
      const value = answerMatch[1].toUpperCase();
      const index = 'ABCD'.indexOf(value) >= 0 ? 'ABCD'.indexOf(value) : Number(value) - 1;
      if (index >= 0 && index < 4) {
        correctIndex = index;
        answerLineFound = true;
      }
      currentOption = -1;
      continue;
    }

    if (/^(?:Exp(?:lanation)?|Reason)\s*[:.]/i.test(line)) {
      explanation = line.replace(/^(?:Exp(?:lanation)?|Reason)\s*[:.]\s*/i, '');
      readingExplanation = true;
      currentOption = -1;
      continue;
    }

    if (readingExplanation) {
      explanation += (explanation ? ' ' : '') + line;
      continue;
    }

    const matches = [...line.matchAll(OPTION_PATTERN)];

    if (matches.length) {
      const first = matches[0];
      const prefix = line.slice(0, first.index).trim();

      if (options.length === 0 && prefix) {
        questionParts.push(prefix);
      } else if (currentOption >= 0 && prefix) {
        options[currentOption] += ' ' + prefix;
      }

      for (let i = 0; i < matches.length && options.length < 4; i++) {
        const match = matches[i];
        const contentStart = (match.index ?? 0) + match[0].length;
        const contentEnd = i + 1 < matches.length
          ? matches[i + 1].index ?? line.length
          : line.length;

        const optionText = line.slice(contentStart, contentEnd).trim();
        if (!optionText) continue;

        currentOption = options.length;
        options.push(optionText);
      }
      continue;
    }

    if (currentOption >= 0 && options.length > 0) {
      options[currentOption] += ' ' + line;
    } else if (options.length === 0) {
      questionParts.push(line);
    }
  }

  const question = questionParts.join(' ').trim();
  if (question.length < 10 || options.length !== 4 || options.some((option) => !option.trim())) {
    return null;
  }

  const yearMatch = question.match(/\b(?:19|20)\d{2}\b/);
  const examYear = yearMatch ? Number(yearMatch[0]) : null;

  return {
    question,
    options,
    correctIndex,
    explanation,
    answerLineFound,
    examYear,
    source,
    questionNumber,
  };
}

function parseEndSolutions(text: string): Map<number, { correctIndex: number; explanation: string }> {
  const candidates = new Map<number, { correctIndex: number; explanation: string }>();
  const counts = new Map<number, number>();
  const normalized = text.replace(/\\r\\n?/g, '\\n');
  const starts = [...normalized.matchAll(/Solution\\s+for\\s+Question\\s+(\\d+)\\s*:?/gi)];
  for (let i = 0; i < starts.length; i++) {
    const number = Number(starts[i][1]);
    counts.set(number, (counts.get(number) ?? 0) + 1);
    const start = starts[i].index ?? 0;
    const end = i + 1 < starts.length ? (starts[i + 1].index ?? normalized.length) : normalized.length;
    const block = normalized.slice(start, end);
    const answer = block.match(/(?:Correct\\s+Answer|Answer)\\s*[:\\-]?\\s*(?:\\(?([A-D])\\)?\\s*[).:\\-]?|([1-4])\\s*[).:\\-]?)/i);
    if (!answer) continue;
    const letter = (answer[1] || String.fromCharCode(64 + Number(answer[2]))).toUpperCase();
    const correctIndex = 'ABCD'.indexOf(letter);
    if (correctIndex < 0) continue;
    const explanationMatch = block.match(/Explanation\\s*[:\\-]?\\s*([\\s\\S]*)/i);
    const explanation = explanationMatch?.[1]?.trim().replace(/\\s+/g, ' ') ?? '';
    candidates.set(number, { correctIndex, explanation });
  }
  // A repeated solution number is ambiguous; never silently use the last one.
  for (const number of counts.keys()) if (counts.get(number) !== 1) candidates.delete(number);
  return candidates;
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
  const fullText = pages.map((page) => page.text).join('\n\n');
  const solutions = parseEndSolutions(fullText);
  const all = pages.map((p) => ({ ...p, parsed: parseQuestionsFromText(p.text, source) }));
  const rawQuestions = all.flatMap((p) => p.parsed.map((q) => ({ ...q, pageNumber: p.pageNumber, ocr: p.ocr })));
  const numberCounts = new Map<number, number>();
  for (const q of rawQuestions) if (q.questionNumber != null) numberCounts.set(q.questionNumber, (numberCounts.get(q.questionNumber) ?? 0) + 1);
  const parsed = rawQuestions.map((q) => {
    // Number-only matching is safe only when that question number is unique in this PDF.
    const solution = q.questionNumber != null && numberCounts.get(q.questionNumber) === 1 ? solutions.get(q.questionNumber) : undefined;
    return { ...q, correctIndex: q.answerLineFound ? q.correctIndex : solution?.correctIndex ?? q.correctIndex,
      explanation: q.explanation || solution?.explanation || '',
      answerLineFound: q.answerLineFound || Boolean(solution), solutionMatched: Boolean(solution) };
  });

  const importDocumentId = uid();
  const existingItems = await db.getAll('questionBank');
  const existing = new Map(existingItems.map((q) => [q.fingerprint, q]));
  const summary: ImportSummary = { imported: 0, duplicates: 0, flagged: 0, errors: [] };

  for (const q of parsed) {
    const fp = fingerprintQuestion(q.question, q.options);
    const prior = existing.get(fp);
    if (prior) {
      summary.duplicates++;
      // Enrich an existing unverified question only when it has no answer or explanation.
      // Never overwrite manually verified or already answered content.
      if (!prior.verified && prior.correctIndex < 0 && q.correctIndex >= 0) {
        await db.put('questionBank', { ...prior, correctIndex: q.correctIndex, explanation: prior.explanation || q.explanation,
          needsVerification: true, verified: false });
      } else if (!prior.verified && !prior.explanation && q.explanation) {
        await db.put('questionBank', { ...prior, explanation: q.explanation, needsVerification: true, verified: false });
      }
      continue;
    }
    const flagged = q.ocr || !q.answerLineFound || q.solutionMatched;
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
      sourceDocumentId: importDocumentId,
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
    existing.set(fp, item);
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
