import { filterBank, fromBank, questionCopy, questionError, replaceQuestion, restoreRemoved, type BankQuestion } from './model'
import { parseWorksheet, passageExample, passagePrompt, worksheetVersion } from './worksheet'

const bankItem: BankQuestion = {
  id: 'original', version: 'v1', label: 'Imperial government', kind: 'mcq', topic: 'East Asia',
  prompt: 'Question about examinations', stimulus: 'Demo passage', choices: ['One', 'Two'], answer: 'B',
}
const replacement: BankQuestion = {
  ...bankItem, id: 'replacement', label: 'Exchange networks', topic: 'Trade',
}
const written: BankQuestion = {
  id: 'written', version: 'v1', label: 'Demo FRQ', kind: 'frq', topic: 'Trade',
  prompt: 'A written response task', stimulus: null,
}

test('filters text and topic and constrains replacements to the same response format', () => {
  const bank = [bankItem, replacement, written]
  expect(filterBank(bank, 'East Asia', 'demo examinations')).toEqual([bankItem])
  expect(filterBank(bank, 'Trade', '', 'mcq')).toEqual([replacement])
  expect(filterBank(bank, '', 'missing')).toEqual([])
})

test('preserves bank originals, exact slots, and the removed assignment copy', () => {
  const first = fromBank(bankItem, 1)
  const second = fromBank(written, 2)
  const copy = questionCopy(first.question)
  if (copy.kind !== 'mcq') throw new Error('Expected MCQ')
  const edited = { ...first, edited: true, question: { ...copy, choices: ['Updated', 'Two'] } }
  expect(edited.origin).toEqual(first.origin)
  expect(bankItem.choices).toEqual(['One', 'Two'])
  expect(restoreRemoved([second], { item: edited, index: 0 })).toEqual([edited, second])
  expect(restoreRemoved([first, second], { item: edited, index: 0 })).toEqual([first, second])
  expect(replaceQuestion([edited, second], 1, replacement)).toEqual([fromBank(replacement, 1), second])
  expect(replaceQuestion([edited, second], 2, replacement)).toEqual([edited, second])
})

const mcq = { type: 'mcq', prompt: 'Question', stimulus: 'Source', choices: ['One', 'Two'], answer: null }
const frq = { type: 'frq', prompt: 'Explain.', stimulus: null }
const document = { version: worksheetVersion, title: 'Example', notes: ['Check spelling.'], questions: [mcq, frq] }

test('keeps mixed worksheet order, context, notes and explicit unknown answer keys', () => {
  const result = parseWorksheet(JSON.stringify(document))
  expect(result.worksheet).toEqual({
    title: 'Example', notes: ['Check spelling.'], questions: [
      { kind: 'mcq', prompt: 'Question', stimulus: 'Source', choices: ['One', 'Two'], answer: null },
      { kind: 'frq', prompt: 'Explain.', stimulus: null },
    ],
  })
  const [item] = result.worksheet?.questions ?? []
  expect(questionError(item, true)).toBe('Select an answer key.')
  if (item.kind !== 'mcq') throw new Error('Expected MCQ')
  expect(questionError({ ...item, answer: 'A' }, true)).toBeNull()
})

test.each([
  ['unknown version', { ...document, version: 'old' }, 'Use worksheet version'],
  ['unknown field', { ...document, unrelated: true }, 'unexpected field'],
  ['empty list', { ...document, questions: [] }, 'Provide 1 to 40'],
  ['invalid answer key', { ...document, questions: [{ ...mcq, answer: 'C' }] }, 'match a listed choice'],
  ['duplicate choices', { ...document, questions: [{ ...mcq, choices: ['Answer one', 'answer    one'] }] }, 'different text'],
  ['unsupported question extra', { ...document, questions: [{ ...frq, key: 'Yes' }] }, 'unexpected field'],
])('rejects %s before creating a preview', (_case, value, message) => {
  expect(parseWorksheet(JSON.stringify(value)).error).toContain(message)
})

test('accepts a fenced reply and provides recovery for extra text and oversized content', () => {
  const block = '```json\n' + JSON.stringify(document) + '\n```'
  expect(parseWorksheet(block)).toEqual(parseWorksheet(JSON.stringify(document)))
  expect(parseWorksheet('Here are the questions:\n' + block).error).toContain('leave it out')
  expect(parseWorksheet('x'.repeat(150_001)).error).toContain('Split it into smaller batches')
})

test('requests a source-based AP World set sized to the remaining draft space', () => {
  expect(passagePrompt(10)).toContain('two multiple-choice questions and one short written-response question')
  const lastSlot = passagePrompt(1)
  expect(lastSlot).toContain('Create one multiple-choice question for AP World History: Modern')
  expect(lastSlot).toContain(passageExample(1))
})

test('reads a fenced example and shares one passage across both question types', () => {
  const example = passageExample(3)
  const result = parseWorksheet('```json\n' + example + '\n```', 'passage')
  expect(result.worksheet?.questions.map(question => question.kind)).toEqual(['mcq', 'mcq', 'frq'])
  expect(result.worksheet?.questions.map(question => question.stimulus)).toEqual(Array(3).fill(JSON.parse(example).passage))
  expect(parseWorksheet(passageExample(2), 'passage').worksheet?.questions).toHaveLength(2)
})

test('requires a usable reading excerpt and four choices per reading MCQ', () => {
  const example = JSON.parse(passageExample(3))
  expect(parseWorksheet(JSON.stringify({ ...example, passage: '' }), 'passage').error).toContain('Reading passage')
  const [first] = example.questions
  const questions = [{ ...first, choices: ['One', 'Two'] }]
  expect(parseWorksheet(JSON.stringify({ ...example, questions }), 'passage').error).toContain('four choices')
  expect(parseWorksheet(JSON.stringify(document), 'passage').error).toContain('passage')
})
