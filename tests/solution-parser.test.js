import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEndSolutions, parseEndSolutionEntries } from '../src/lib/solution-parser.js';

test('matches the uploaded screenshot layout: numbered solution, letter answer and explanation', () => {
  const text = `
Solution for Question 5:
Correct Answer: A) Yellow bag
Explanation:
Yellow bag is used for biomedical waste segregation. It includes the relevant waste categories.

Solution for Question 6:
Correct Answer: C) Blue bag
Explanation:
Blue bag is used for glassware and metallic implants.
`;
  const result = parseEndSolutions(text);
  assert.deepEqual(result.get(5), {
    correctIndex: 0,
    explanation: 'Yellow bag is used for biomedical waste segregation. It includes the relevant waste categories.',
  });
  assert.deepEqual(result.get(6), {
    correctIndex: 2,
    explanation: 'Blue bag is used for glassware and metallic implants.',
  });
});

test('accepts numeric answer keys 1 through 4', () => {
  const result = parseEndSolutions('Solution for Question 12:\nCorrect Answer: 3\nExplanation: Test rationale.');
  assert.equal(result.get(12)?.correctIndex, 2);
  assert.equal(result.get(12)?.explanation, 'Test rationale.');
});

test('does not guess when a solution number is repeated', () => {
  const result = parseEndSolutions(`
Solution for Question 1:
Correct Answer: A) First
Explanation: First explanation.
Solution for Question 1:
Correct Answer: B) Second
Explanation: Second explanation.
`);
  assert.equal(result.has(1), false);
});

test('ignores solution headings without a valid answer', () => {
  const result = parseEndSolutions('Solution for Question 8:\nExplanation: No answer was printed.');
  assert.equal(result.has(8), false);
});

test('preserves repeated question numbers in the original answer-key order', () => {
  const entries = parseEndSolutionEntries(`
Solution for Question 1:
Correct Answer: A) First chapter answer
Explanation: First chapter explanation.
Solution for Question 2:
Correct Answer: B) Second answer
Explanation: Second explanation.
Solution for Question 1:
Correct Answer: D) Another chapter answer
Explanation: Another chapter explanation.
`);
  assert.deepEqual(entries.map((entry) => [entry.questionNumber, entry.correctIndex]), [
    [1, 0], [2, 1], [1, 3],
  ]);
  assert.equal(entries[2].explanation, 'Another chapter explanation.');
});

test('recognizes answer labels and explanation headings with flexible punctuation', () => {
  const entries = parseEndSolutionEntries(`
Solution for Question 9
Ans. 4
Rationale - The fourth option is correct.
`);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].correctIndex, 3);
  assert.equal(entries[0].explanation, 'The fourth option is correct.');
});
