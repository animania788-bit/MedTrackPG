/**
 * Parse answer sections found at the end of imported MCQ PDFs.
 * Recognizes the layout shown in the user's existing screenshots:
 * "Solution for Question 5:", "Correct Answer: A) ...", "Explanation".
 * @param {string} text
 * @returns {Map<number, { correctIndex: number, explanation: string }>}
 */
export function parseEndSolutions(text) {
  const candidates = new Map();
  const counts = new Map();
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n');
  const starts = [...normalized.matchAll(/Solution\s+for\s+Question\s+(\d+)\s*:?/gi)];

  for (let i = 0; i < starts.length; i++) {
    const number = Number(starts[i][1]);
    counts.set(number, (counts.get(number) ?? 0) + 1);
    const start = starts[i].index ?? 0;
    const end = i + 1 < starts.length ? (starts[i + 1].index ?? normalized.length) : normalized.length;
    const block = normalized.slice(start, end);
    const answer = block.match(/(?:Correct\s+Answer|Answer)\s*[:-]?\s*(?:\(?([A-D])\)?\s*[).:-]?|([1-4])\s*[).:-]?)/i);
    if (!answer) continue;

    const letter = (answer[1] || String.fromCharCode(64 + Number(answer[2]))).toUpperCase();
    const correctIndex = 'ABCD'.indexOf(letter);
    if (correctIndex < 0) continue;

    const explanationMatch = block.match(/Explanation\s*[:-]?\s*([\s\S]*)/i);
    const explanation = explanationMatch?.[1]?.trim().replace(/\s+/g, ' ') ?? '';
    candidates.set(number, { correctIndex, explanation });
  }

  // Repeated question numbers are ambiguous across chapters; never guess.
  for (const number of counts.keys()) {
    if (counts.get(number) !== 1) candidates.delete(number);
  }
  return candidates;
}
