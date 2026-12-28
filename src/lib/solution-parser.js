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
    const answer = block.match(/(?:Correct\s+Answer|Right\s+Answer|Answer|Ans\.?|Key)\s*[:.)-]?\s*(?:\(?([A-D])\)?\s*[).:-]?|([1-4])\s*[).:-]?)/i);
    if (!answer) continue;

    const letter = (answer[1] || String.fromCharCode(64 + Number(answer[2]))).toUpperCase();
    const correctIndex = 'ABCD'.indexOf(letter);
    if (correctIndex < 0) continue;

    const answerLineEnd = block.indexOf(answer[0]) + answer[0].length;
    const answerText = block.slice(answerLineEnd).split(/\n/)[0].trim();
    const explanationMatch = block.match(/(?:Explanation|Rationale|Discussion)\s*[:-]?\s*([\s\S]*)/i);
    const explanation = explanationMatch?.[1]?.trim().replace(/\s+/g, ' ') ?? '';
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
