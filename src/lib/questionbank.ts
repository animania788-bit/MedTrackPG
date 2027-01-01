import { uid, type MCQDifficulty, type QuestionBankItem, type QuestionSource } from './types';
import * as db from './db';
import { parseEndSolutionEntries, parseCorrectAnswerTableEntries } from './solution-parser.js';

export interface ImportSummary {
  imported: number;
  duplicates: number;
  flagged: number;
  errors: string[];
}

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
  onProgress?: (processed: number, total: number) => void,
): Promise<{ pages: { pageNumber: number; text: string; ocr: boolean; imageDataUrl?: string }[] }> {
  const { GlobalWorkerOptions, getDocument, OPS } = await import('pdfjs-dist');
  GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const pdf = await getDocument({ data: await file.arrayBuffer() }).promise;
  const pages: { pageNumber: number; text: string; ocr: boolean; imageDataUrl?: string }[] = [];
  // Limit retained page snapshots to prevent base64 image data from exhausting
  // the WebView heap on long image-heavy question banks.
  const maxRetainedImageBytes = 16 * 1024 * 1024;
  let retainedImageBytes = 0;
  try {
    const maxPage = pdf.numPages;
    for (let pageNumber = 1; pageNumber <= maxPage; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      // PDF.js often returns each visual line as several text fragments and does
      // not reliably set hasEOL. Rebuild lines using their baseline Y coordinate
      // so numbered questions and the separate solution headings remain parseable.
      const textItems = content.items.filter((item): item is typeof item & { str: string; transform: number[] } =>
        'str' in item && typeof item.str === 'string' && 'transform' in item && Array.isArray(item.transform)
      );
      const lineGroups: { y: number; x: number; parts: { x: number; text: string }[] }[] = [];
      const lineBuckets = new Map<number, (typeof lineGroups)[number]>();
      for (const item of textItems) {
        const y = Math.round(item.transform[5] * 2) / 2;
        const x = item.transform[4] ?? 0;
        const bucket = Math.round(y * 2);
        let group: (typeof lineGroups)[number] | undefined;
        for (let offset = -4; offset <= 4 && !group; offset++) group = lineBuckets.get(bucket + offset);
        if (!group) {
          group = { y, x, parts: [] };
          lineGroups.push(group);
          lineBuckets.set(bucket, group);
        }
        group.parts.push({ x, text: item.str });
      }
      lineGroups.sort((a, b) => b.y - a.y);
      let text = lineGroups.map((group) => group.parts
        .sort((left, right) => left.x - right.x)
        .map((part) => part.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim())
        .filter(Boolean)
        .join('\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      let ocr = false;
      // OCR every page without an extractable text layer; never silently omit
      // middle pages merely because a document is long.
      if (!text && useOcr) {
        try {
          // Keep OCR canvases small on memory-constrained Android WebViews.
          const baseViewport = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: Math.min(1.25, 1400 / baseViewport.width) });
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const ctx = canvas.getContext('2d', { alpha: false });
          if (ctx) {
            try {
              await page.render({ canvasContext: ctx, viewport }).promise;
              text = (await ocrPage(canvas)).replace(/\r\n?/g, '\n').trim();
              ocr = true;
            } finally {
              // Also release the backing pixel buffer if OCR throws.
              canvas.width = 0;
              canvas.height = 0;
            }
          }
        } catch {
          // leave text empty; flagged below
        }
      }
      let imageDataUrl: string | undefined;
      if (text && /^\s*(?:Q(?:uestion)?\s*)?\d+\s*[.)]\s+\S/m.test(text)) {
        try {
          const operatorList = await page.getOperatorList();
          const imageOps = new Set([
            OPS.paintImageXObject,
            OPS.paintInlineImageXObject,
            OPS.paintImageMaskXObject,
          ].filter((value) => typeof value === 'number'));
          const containsImage = operatorList.fnArray.some((fn) => imageOps.has(fn)) &&
            /^\s*\d{1,3}\s*[.)]\s+\S/m.test(text) &&
            !/Correct\s+Answers?\b/i.test(text);
          if (containsImage) {
            const baseViewport = page.getViewport({ scale: 1 });
            // Question snapshots are supplementary; cap them aggressively to
            // avoid retaining hundreds of multi-megabyte canvases/data URLs.
            const scale = Math.min(0.8, 640 / baseViewport.width);
            const viewport = page.getViewport({ scale });
            const canvas = document.createElement('canvas');
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            const ctx = canvas.getContext('2d', { alpha: false });
            if (ctx) {
              await page.render({ canvasContext: ctx, viewport }).promise;
              const snapshot = canvas.toDataURL('image/jpeg', 0.4);
              const snapshotBytes = snapshot.length * 2;
              if (retainedImageBytes + snapshotBytes <= maxRetainedImageBytes) {
                imageDataUrl = snapshot;
                retainedImageBytes += snapshotBytes;
              }
            }
            canvas.width = 0;
            canvas.height = 0;
          }
        } catch {
          // Text questions remain importable if a page image cannot be rendered.
        }
      }
      // Keep every page, not only pages beginning with a numbered MCQ.
      // The answer keys and detailed explanations are on later pages and must
      // remain available for matching against the questions.
      pages.push({ pageNumber, text, ocr, imageDataUrl });
      page.cleanup();
      if (pageNumber % 5 === 0 || pageNumber === maxPage) onProgress?.(pageNumber, maxPage);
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

  const blocks = normalized.split(/\n(?=\s*(?:Q(?:uestion)?\s*)?\d+\s*[.):]\s+)/);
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
  chapterName: string | null;
  imageUrls?: string[];
}

function parseQuestionBlock(block: string, source: QuestionSource): ParsedQuestion | null {
  const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return null;
  const numberMatch = lines[0].match(/^\s*(?:Q(?:uestion)?\s*)?(\d+)\s*[.):]\s+/i);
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

    // Answer keys and detailed solutions follow the chapter's MCQ section.
    // They must never be appended to the final question's fourth option.
    if (/^Correct\s+Answers?\b|^Solution\s+for\s+Question\b/i.test(line)) break;

    if (lineIndex === 0) {
      line = line.replace(/^\s*(?:Q(?:uestion)?\s*)?\d+\s*[.):]\s+/i, '').trim();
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

    // Option markers must begin a visual line. Matching A)/B)/C) anywhere
    // in a stem misclassifies enumerated statements (e.g. "A) Police Inspector,
    // B) Magistrate...") as the MCQ's four answer choices.
    const matches = [...line.matchAll(OPTION_PATTERN)];

    if (matches.length && matches[0].index === 0) {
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
    chapterName: null,
  };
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
  options: { useOcr: boolean; subjectId?: string | null; onProgress?: (processed: number, total: number) => void },
): Promise<ImportSummary> {
  const { pages } = await extractPdfPagesWithOcr(file, options.useOcr, options.onProgress);
  const fullText = pages.map((page) => page.text).join('\n\n');
  // Use the PDF's opening contents pages as the authoritative lesson index.
  // This document labels lessons by page ranges rather than repeating "Chapter N".
  const lessonStarts: { page: number; name: string; key: string }[] = [];
  const contentsLines = pages
    .filter((item) => item.pageNumber >= 1 && item.pageNumber <= 5)
    .flatMap((item) => item.text.split('\n'));
  for (let index = 0; index < contentsLines.length; index++) {
    const line = contentsLines[index].trim();
    const complete = line.match(/^\d+\s*[.)]\s*(.{2,140}?)\s+(\d{1,4})\s*$/);
    if (complete) {
      const name = complete[1].trim().replace(/\s+/g, ' ');
      const page = Math.max(1, Number(complete[2]));
      lessonStarts.push({ name, page, key: `${page}:${name}` });
      continue;
    }
    const wrapped = line.match(/^\d+\s*[.)]\s*(.{2,140})$/);
    if (wrapped) {
      const next = (contentsLines[index + 1] ?? '').trim();
      const pageMatch = next.match(/^(\d{1,4})\b/) ?? next.match(/\b(\d{1,4})\s*$/);
      if (pageMatch) {
        const continuation = next.replace(/^\d{1,4}\s*/, '').replace(/\s+\d{1,4}\s*$/, '');
        const following = (contentsLines[index + 2] ?? '').trim();
        const extraContinuation = /^(?:and|of|the|in|for|to)\b/i.test(following) ? ' ' + following : '';
        const name = (wrapped[1] + ' ' + continuation + extraContinuation).trim();
        const page = Math.max(1, Number(pageMatch[1]));
        lessonStarts.push({ name, page, key: `${page}:${name}` });
        index += extraContinuation ? 2 : 1;
      }
    }
  }
  lessonStarts.sort((a, b) => a.page - b.page);

  // Scope each answer key and its detailed solutions to its own indexed lesson.
  const solutionsByLesson = new Map<string, ReturnType<typeof parseEndSolutionEntries>>();
  const answerTablesByLesson = new Map<string, ReturnType<typeof parseCorrectAnswerTableEntries>>();
  for (let index = 0; index < lessonStarts.length; index++) {
    const lesson = lessonStarts[index];
    const nextPage = lessonStarts[index + 1]?.page ?? Number.POSITIVE_INFINITY;
    const lessonText = pages
      .filter((page) => page.pageNumber >= lesson.page && page.pageNumber < nextPage)
      .map((page) => page.text)
      .join('\n\n');
    solutionsByLesson.set(lesson.key, parseEndSolutionEntries(lessonText));
    answerTablesByLesson.set(lesson.key, parseCorrectAnswerTableEntries(lessonText));
  }
  const lessonForPage = (pageNumber: number): { page: number; name: string; key: string } | undefined => {
    let active: { page: number; name: string; key: string } | undefined;
    for (const lesson of lessonStarts) {
      if (lesson.page <= pageNumber) active = lesson;
      else break;
    }
    return active;
  };
  // Parse the joined document, not isolated pages. This lets a question stem,
  // its options, and image captions continue across physical PDF page breaks.
  // Locate each parsed question against one page at a time. Avoid building a
  // second flattened copy of a potentially very large PDF in mobile memory.
  let searchPageIndex = 0;
  const locateQuestionPage = (anchor: string): typeof pages[number] | undefined => {
    for (let index = searchPageIndex; index < pages.length; index++) {
      const page = pages[index];
      const normalizedPage = page.text.replace(/\s+/g, ' ').trim();
      if (normalizedPage.includes(anchor)) {
        searchPageIndex = index;
        return page;
      }
    }
    // A fallback for unusual PDF reading-order differences.
    for (let index = 0; index < searchPageIndex; index++) {
      const page = pages[index];
      if (page.text.replace(/\s+/g, ' ').trim().includes(anchor)) return page;
    }
    return undefined;
  };
  const rawQuestions: (ParsedQuestion & { pageNumber: number | null; ocr: boolean; chapterName: string | null; lessonKey: string | null; sourceLocated: boolean })[] = [];
  const allQuestions = parseQuestionsFromText(fullText, source);
  for (const question of allQuestions) {
    const anchor = question.question.replace(/\s+/g, ' ').slice(0, 100);
    const sourcePage = locateQuestionPage(anchor);
    // Keep a parsed MCQ even when its page anchor cannot be located. Silently
    // dropping it makes import totals misleading and can shift answer matching.
    const locatedLesson = sourcePage ? lessonForPage(sourcePage.pageNumber) : undefined;
    rawQuestions.push({
      ...question,
      pageNumber: sourcePage?.pageNumber ?? null,
      ocr: sourcePage?.ocr ?? false,
      chapterName: locatedLesson?.name ?? null,
      lessonKey: locatedLesson?.key ?? null,
      sourceLocated: !!sourcePage,
      imageUrls: sourcePage?.imageDataUrl ? [sourcePage.imageDataUrl] : [],
    });
  }

  // Match the nth occurrence of a question number to the nth solution occurrence.
  // This supports chapter-wise numbering resets without cross-linking Q1 in two chapters.
  const questionCounts = new Map<string, number>();
  for (const question of rawQuestions) {
    if (question.questionNumber != null && question.lessonKey) {
      const key = question.lessonKey + '::' + question.questionNumber;
      questionCounts.set(key, (questionCounts.get(key) ?? 0) + 1);
    }
  }
  const questionOccurrences = new Map<string, number>();
  const parsed = rawQuestions.map((question) => {
    const key = question.questionNumber == null || !question.lessonKey
      ? '' : question.lessonKey + '::' + question.questionNumber;
    const occurrence = key ? (questionOccurrences.get(key) ?? 0) : 0;
    if (key) questionOccurrences.set(key, occurrence + 1);
    const solutionEntries = question.lessonKey ? (solutionsByLesson.get(question.lessonKey) ?? []) : [];
    const tableEntries = question.lessonKey ? (answerTablesByLesson.get(question.lessonKey) ?? []) : [];
    const solutionIndexes = question.questionNumber == null ? [] : solutionEntries
      .map((entry, index) => entry.questionNumber === question.questionNumber ? index : -1)
      .filter((index) => index >= 0);
    const tableIndexes = question.questionNumber == null ? [] : tableEntries
      .map((entry, index) => entry.questionNumber === question.questionNumber ? index : -1)
      .filter((index) => index >= 0);
    // Never shift answers within a lesson if one MCQ was not extracted.
    const solutionIndex = key && questionCounts.get(key) === solutionIndexes.length
      ? solutionIndexes[occurrence] : undefined;
    const tableIndex = key && questionCounts.get(key) === tableIndexes.length
      ? tableIndexes[occurrence] : undefined;
    const solution = solutionIndex == null ? undefined : solutionEntries[solutionIndex];
    const tableAnswer = tableIndex == null ? undefined : tableEntries[tableIndex];
    const recoveredIndex = solution?.correctIndex ?? tableAnswer?.correctIndex;
    const matched = recoveredIndex != null && recoveredIndex >= 0;
    return {
      ...question,
      correctIndex: question.answerLineFound ? question.correctIndex : recoveredIndex ?? question.correctIndex,
      explanation: question.explanation || solution?.explanation || '',
      answerLineFound: question.answerLineFound || matched,
      solutionMatched: matched,
    };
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
    // A successfully matched solution is not a reason to flag a question.
    // OCR-derived text remains reviewable; missing answer keys are flagged.
    const flagged = q.ocr || !q.answerLineFound || !q.sourceLocated;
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
      chapterName: q.chapterName,
      imageUrls: q.imageUrls,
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
  const unlocated = rawQuestions.filter((question) => !question.sourceLocated).length;
  if (unlocated) summary.errors.push(`${unlocated} question(s) were parsed but their source page could not be located. They were retained and flagged for verification; page and chapter metadata may be missing.`);
  const unmatched = parsed.filter((question) => !question.answerLineFound).length;
  if (unmatched) summary.errors.push(`${unmatched} question(s) have no matched answer key. They were retained with “Needs check” status.`);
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
