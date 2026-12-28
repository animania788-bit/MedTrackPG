/**
 * Parse the answer-key section commonly appended to MCQ PDFs.
 * Keeps repeated question numbers as separate entries: many books restart
 * numbering at each chapter, so a Map keyed only by question number loses data.
 *
 * @param {string} text
 * @returns {Array<{ questionNumber: number, correctIndex: number, explanation: string, answerText: string }>}
 */
export function parseEndSolutionEntries(text) {
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n');
  const heading = /(?:Solution|Explanation)\s+(?:for|of)\s+(?:Question|Q\.?|No\.?)\s*(\d+)\s*[:.)-]?/gi;
  const starts = [...normalized.matchAll(heading)];
  const entries = [];

  for (let i = 0; i < starts.length; i++) {
    const questionNumber = Number(starts[i][1]);
    const start = starts[i].index ?? 0;
    const end = i + 1 < starts.length ? (starts[i + 1].index ?? normalized.length) : normalized.length;
    const block = normalized.slice(start, end);
    const answer = block.match(/(?:Correct\s+Answers?|Correct\s+Option(?:s)?|Right\s+Answer|Answer\s+Option|Answer|Ans\.?|Key)\s*[:.)-]?\s*(?:\(?([A-D])\)?\s*[).:-]?|([1-4])\s*[).:-]?)/i);
    if (!answer) continue;

    const letter = (answer[1] || String.fromCharCode(64 + Number(answer[2]))).toUpperCase();
    const correctIndex = 'ABCD'.indexOf(letter);
    if (correctIndex < 0) continue;

    const answerLineEnd = block.indexOf(answer[0]) + answer[0].length;
    const answerText = block.slice(answerLineEnd).split(/\n/)[0].trim();
    const explanationMatch = block.match(/(?:Explanation|Rationale|Discussion)\s*[:-]?\s*([\s\S]*)/i);
    const explanation = explanationMatch?.[1]?.trim().replace(/\s+/g, ' ')
      ?? block.slice(answerLineEnd).trim().replace(/^\s*[-:.)]\s*/, '').replace(/\s+/g, ' ');
    entries.push({ questionNumber, correctIndex, explanation, answerText });
  }
  return entries;
}

/**
 * Backward-compatible number map. Ambiguous repeated numbers are omitted;
 * importFromPdf uses the ordered entries for safe chapter-reset matching.
 * @param {string} text
 * @returns {Map<number, { correctIndex: number, explanation: string }>}
 */
export function parseEndSolutions(text) {
  const entries = parseEndSolutionEntries(text);
  const counts = new Map();
  for (const entry of entries) counts.set(entry.questionNumber, (counts.get(entry.questionNumber) ?? 0) + 1);
  const result = new Map();
  for (const entry of entries) {
    if (counts.get(entry.questionNumber) === 1) {
      result.set(entry.questionNumber, { correctIndex: entry.correctIndex, explanation: entry.explanation });
    }
  }
  return result;
}


/**
 * Parse the compact "Correct Answers" section appended to a chapter Qbank.
 * Accepts rows such as "Question 1 4", "Q. 1 - D", "1. D" and "1) 4".
 * Entries stay ordered because numbering may restart in each chapter.
 * @param {string} text
 * @returns {Array<{ questionNumber: number, correctIndex: number }>}
 */
export function parseCorrectAnswerTableEntries(text) {
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n');
  const entries = [];
  let inTable = false;
  for (const rawLine of normalized.split('\n')) {
    const line = rawLine.trim();
    if (/\bCorrect\s+Answers?\b/i.test(line)) { inTable = true; continue; }
    if (!inTable) continue;
    if (/\b(?:Detailed\s+)?Solutions?\b|\bExplanation\s+for\s+Question\b/i.test(line)) {
      inTable = false;
      continue;
    }
    const match = line.match(/^(?:Question\s*|Q\.?\s*)?(\d{1,4})\s*[.):\-]?\s*(?:\(?([A-D])\)?|([1-4]))\s*[.)\-]?\s*$/i)
      || line.match(/^Question\s*(\d+)\s+([1-4]|[A-D])\b/i);
    if (!match) continue;
    const value = (match[2] || match[3]).toUpperCase();
    const correctIndex = /^[1-4]$/.test(value) ? Number(value) - 1 : 'ABCD'.indexOf(value);
    if (correctIndex >= 0 && correctIndex < 4) {
      entries.push({ questionNumber: Number(match[1]), correctIndex });
    }
  }
  return entries;
}
