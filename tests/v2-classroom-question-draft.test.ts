import { NextRequest } from 'next/server'
import { GET, POST } from '@/app/api/v2/classroom/route'
import { buildAssignmentSnapshot, readTopics, type ClassroomQuestion } from '@/lib/v2/classroom-model'
import { getProgressSession } from '@/lib/v2/progress-server'
import { getServerStudyPackages } from '@/lib/v2/study-server'
import type { StudyPackage } from '@/lib/v2/study-types'
import { loadUnitWrittenPractice, type ReleasedEntry } from '@/lib/v2/unit-written'

jest.mock('@/lib/v2/progress-server', () => ({ getProgressSession: jest.fn() }))
jest.mock('@/lib/v2/study-server', () => ({ getServerStudyPackages: jest.fn() }))
jest.mock('@/lib/v2/unit-written', () => ({ loadUnitWrittenPractice: jest.fn() }))

const origin = 'https://www.geta5.app'
const teacherId = '00000000-0000-4000-8000-000000000501'
const classId = '00000000-0000-4000-8000-000000000502'
const publishKey = '00000000-0000-4000-8000-000000000503'
const customId = '00000000-0000-4000-8000-000000000504'
const otherClass = '00000000-0000-4000-8000-000000000505'

const schedules = [{ classId, releaseAt: '2026-12-05T13:00:00.000Z', dueAt: '2026-12-07T13:00:00.000Z' }]
const input = { title: 'AP World practice', instructions: '', course: 'world', topics: ['1.1'], count: 2, schedules }
const choices = [{ id: 'original-a', text: 'First', is_correct: true }, { id: 'original-b', text: 'Second', is_correct: false }]
const content = (topic: string, ids: string[]) => ({
  course: 'world', topic, version: 'reviewed-v1', activities: {
    mcq: { questions: ids.map(id => ({ id, question: id + ' prompt', choices, stimulus: { content: 'Original source' } })) },
  },
}) as unknown as StudyPackage

const bank = { kind: 'bank', id: 'bank-three', version: 'reviewed-v1' }
const custom = { kind: 'custom', id: customId, topic: '1.1', prompt: 'Teacher question', choices: ['A response', 'B response'], correctIndex: 1 }
const dbq: ReleasedEntry = {
  kind: 'released',
  id: 'world-2023-set1-dbq-1',
  activity: 'dbq',
  label: 'Released DBQ',
  maxPoints: 7,
  questionUrl: 'https://apcentral.collegeboard.org/media/pdf/ap23-frq-world-history-modern-set-1.pdf',
  questionPage: 7,
  rubricUrl: 'https://apcentral.collegeboard.org/media/pdf/ap23-sg-world-history-set-1.pdf',
}

function request(payload: object) {
  return new NextRequest(origin + '/api/v2/classroom', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify(payload),
  })
}

const rpc = jest.fn()

beforeEach(() => {
  rpc.mockReset().mockImplementation(async (_name, { p_action }) => ({
    data: p_action === 'snapshot' ? { teacher: true, classes: [{ id: classId, course: 'world' }] } : { id: 'assignment' },
    error: null,
  }))
  jest.mocked(getProgressSession).mockResolvedValue({
    configured: true, userId: teacherId, db: { rpc },
  } as unknown as Awaited<ReturnType<typeof getProgressSession>>)
  jest.mocked(getServerStudyPackages).mockResolvedValue([
    content('1.1', ['bank-one', 'bank-two', 'bank-three']), content('1.2', ['other-topic']),
  ])
  jest.mocked(loadUnitWrittenPractice).mockResolvedValue(null)
})

test('freezes the exact edited draft and rejects changes made after the preview', async () => {
  const questionDraft = [custom, { ...bank, edit: { prompt: 'Edited prompt', choices: ['New first', 'New second'], correctIndex: 1 } }]
  const previewResponse = await POST(request({ action: 'preview', ...input, questionDraft }))
  expect(previewResponse.status).toBe(200)
  const preview = await previewResponse.json()
  expect(preview.questions.map(({ prompt }: { prompt: string }) => prompt)).toEqual(['Teacher question', 'Edited prompt'])
  expect(preview.questions[1]).toMatchObject({ id: bank.id, stimulus: 'Original source', correctChoiceId: 'original-b' })
  expect(preview.questions[0].id).toBe(`teacher-${customId}`)
  expect(preview.questions[0].choices.map(({ id }: { id: string }) => id)).toEqual(['A', 'B'])
  expect(preview.questions[0].correctChoiceId).toBe('B')

  const changed = await POST(request({
    action: 'publish', ...input, version: preview.version, publishKey,
    questionDraft: [{ ...custom, prompt: 'Changed after preview' }, questionDraft[1]],
  }))
  expect(changed.status).toBe(409)
  const publish = await POST(request({ action: 'publish', ...input, version: preview.version, publishKey, questionDraft }))
  expect(publish.status).toBe(200)
  expect(rpc).toHaveBeenCalledWith('v2_classroom_request', {
    p_actor: teacherId, p_action: 'publish', p_data: expect.objectContaining({ publishKey, questions: preview.questions }),
  })
})

test.each([
  [{ ...bank, id: 'other-topic' }],
  [{ ...bank, version: 'stale' }],
  [bank, bank],
  [{ ...custom, topic: '1.2' }],
  [{ ...custom, correctIndex: 2 }],
  [{ ...custom, choices: ['One', ' One '] }],
  [{ ...custom, prompt: '   ' }],
])('rejects unusable draft %j', async (...questionDraft) => {
  const result = await POST(request({ action: 'preview', ...input, questionDraft }))
  expect(result.status).toBe(400)
  expect(rpc.mock.calls.every(([, call]) => call.p_action === 'snapshot')).toBe(true)
})

test('preserves structured sources and scoring fields when editing bank writing and vocabulary', () => {
  const written = {
    id: 'dbq-fixture', version: 'reviewed-v1', activity: 'dbq', topic: '1.1', prompt: 'Original heading', stimulus: null,
    documents: [{ number: 1, source: 'Fixture source', content: 'Fixture document' }],
    parts: [{ id: 'response', prompt: 'Original response prompt', reviewIfShort: true }],
  } satisfies ClassroomQuestion
  const vocab = {
    id: 'vocab-fixture', version: 'reviewed-v1', activity: 'vocab', topic: '1.1', prompt: 'Original definition', correctTerm: 'Original term',
  } satisfies ClassroomQuestion
  const questionDraft = [
    { kind: 'bank', id: written.id, version: written.version, edit: { prompt: 'New heading', parts: ['New response prompt'] } },
    { kind: 'bank', id: vocab.id, version: vocab.version, edit: { prompt: 'New definition', correctTerm: 'New term' } },
  ]
  const inventory = [written, vocab]
  expect(buildAssignmentSnapshot({ ...input, questionDraft }, inventory).questions).toEqual([
    { ...written, prompt: 'New heading', parts: [{ ...written.parts[0], prompt: 'New response prompt' }] },
    { ...vocab, prompt: 'New definition', correctTerm: 'New term' },
  ])
  expect(written.parts[0].prompt).toBe('Original response prompt')
  expect(() => buildAssignmentSnapshot({ ...input, questionDraft: [
    { ...questionDraft[0], edit: { prompt: 'New heading', parts: ['Extra part', 'Unexpected part'] } },
  ] }, inventory)).toThrow('Keep all original parts')
  expect(() => buildAssignmentSnapshot({ ...input, questionDraft: [
    { ...questionDraft[1], edit: { prompt: 'New heading', choices: ['First', 'Second'], correctIndex: 1 } },
  ] }, inventory)).toThrow('Only multiple-choice questions')
})

test('keeps legacy previews and supports an empty starter plus custom-only written practice', async () => {
  const legacy = await POST(request({ action: 'preview', ...input }))
  expect((await legacy.json()).questions.map(({ id }: { id: string }) => id)).toEqual(['bank-one', 'bank-two'])
  const empty = await POST(request({ action: 'preview', ...input, count: 0, questionDraft: [] }))
  expect(empty.status).toBe(200)
  expect((await empty.json()).questions).toEqual([])

  const failedPublish = await POST(request({ action: 'publish', ...input, questionDraft: [], publishKey }))
  expect(failedPublish.status).toBe(400)
  const written = await POST(request({
    action: 'preview', ...input, count: 0,
    questionDraft: [{ kind: 'custom', id: customId, topic: '1.1', prompt: 'Write a response' }],
  }))
  expect((await written.json()).questions).toEqual([expect.objectContaining({
    activity: 'leq', parts: [{ id: 'response', prompt: 'Write a response', reviewIfShort: true }],
  })])
})

test('rejects a class outside the teacher’s account when using an explicit draft', async () => {
  const result = await POST(request({
    action: 'preview', ...input, questionDraft: [custom], schedules: [{ ...schedules[0], classId: otherClass }],
  }))
  expect(result.status).toBe(400)
  expect(await result.json()).toMatchObject({ error: 'invalid_period' })
})

test('approved AP World released writing is listed once at unit scope and freezes its official source', async () => {
  jest.mocked(loadUnitWrittenPractice).mockResolvedValue({
    staging: false,
    units: [{ unit: '1', entries: [dbq, { ...dbq, id: 'world-2024-set1-dbq-1',
      questionUrl: 'https://apcentral.collegeboard.org/media/pdf/ap24-frq-world-history-set-1.pdf' }] }],
  })
  const catalog = await GET(new NextRequest(origin + '/api/v2/classroom?view=catalog&course=world'))
  expect(catalog.status).toBe(200)
  const { units } = await catalog.json()
  expect(units[0].topics).toEqual([
    expect.objectContaining({ id: '1.1', counts: { mcq: 3, vocab: 0, saq: 0, dbq: 0, leq: 0 } }),
    expect.objectContaining({ id: '1.2', counts: { mcq: 1, vocab: 0, saq: 0, dbq: 0, leq: 0 } }),
    { id: '1.0', title: 'Released writing', counts: { mcq: 0, vocab: 0, saq: 0, dbq: 2, leq: 0 } },
  ])

  const draft = { ...input, topics: ['1.0'], count: 0, dbqCount: 2 }
  const preview = await POST(request({ action: 'preview', ...draft }))
  expect(preview.status).toBe(200)
  const data = await preview.json()
  expect(data.questions).toHaveLength(2)
  expect(data.questions[0]).toMatchObject({
    id: dbq.id, activity: 'dbq', topic: '1.0',
    parts: [{ id: 'Essay', prompt: expect.any(String), reviewIfShort: true }],
    source: { label: 'Read the documents', url: dbq.questionUrl + '#page=7' },
  })
  expect(data.questions[0]).not.toHaveProperty('correctChoiceId')
  expect(data.questions[0]).not.toHaveProperty('rubricUrl')

  const edited = await POST(request({ action: 'preview', ...draft,
    questionDraft: [{ kind: 'bank', id: dbq.id, version: data.questions[0].version,
      edit: { prompt: 'Teacher label', source: { url: 'https://untrusted.invalid' } } }] }))
  const editedData = await edited.json()
  expect(editedData.questions[0].source).toEqual(data.questions[0].source)
  const publish = await POST(request({ action: 'publish', ...draft, version: data.version, publishKey }))
  expect(publish.status).toBe(200)
  expect(rpc).toHaveBeenCalledWith('v2_classroom_request', {
    p_actor: teacherId, p_action: 'publish', p_data: expect.objectContaining({ questions: data.questions }),
  })
  const subtopicOnly = await POST(request({ action: 'preview', ...draft, topics: ['1.1'] }))
  expect(subtopicOnly.status).toBe(400)
})

test.each([
  { staging: true, entry: dbq },
  { staging: false, entry: { ...dbq, questionPage: 8 } },
])('a staged or source-mismatched writing task stays out of the teacher catalog', async ({ staging, entry }) => {
  jest.mocked(loadUnitWrittenPractice).mockResolvedValue({ staging, units: [{ unit: '1', entries: [entry] }] })
  const response = await GET(new NextRequest(origin + '/api/v2/classroom?view=catalog&course=world'))
  const { units } = await response.json()
  expect(units[0].topics.some(({ id }: { id: string }) => id === '1.0')).toBe(false)
  const preview = await POST(request({ action: 'preview', ...input, topics: ['1.0'], count: 0, dbqCount: 1 }))
  expect(preview.status).toBe(400)
})

test('shared vocabulary is exposed only as counts and repeated IDs and is assigned once', async () => {
  const shared = { id: 'shared', prompt: 'Shared prompt', answer: 'Private answer' }
  const packets = [content('1.1', ['bank-one']), content('1.2', ['bank-two'])]
  packets.forEach(item => { item.activities.vocab = { practiceIds: [shared.id], cards: [shared] } })
  jest.mocked(getServerStudyPackages).mockResolvedValue(packets)
  const response = await GET(new NextRequest(origin + '/api/v2/classroom?view=catalog&course=world'))
  const result = await response.json()
  expect(result.units[0].topics).toEqual([
    expect.objectContaining({ id: '1.1', counts: expect.objectContaining({ vocab: 1 }), sharedVocabIds: ['shared'] }),
    expect.objectContaining({ id: '1.2', counts: expect.objectContaining({ vocab: 1 }), sharedVocabIds: ['shared'] }),
  ])
  expect(JSON.stringify(result)).not.toContain(shared.answer)
  const draft = { ...input, topics: ['1.1', '1.2'], count: 0 }
  const preview = await POST(request({ action: 'preview', ...draft, vocabCount: 1 }))
  const data = await preview.json()
  expect(data.questions).toEqual([expect.objectContaining({ id: 'shared', topic: '1.1' })])
  const duplicate = await POST(request({ action: 'preview', ...draft, vocabCount: 2 }))
  expect(duplicate.status).toBe(400)
  const second = await POST(request({ action: 'preview', ...draft, topics: ['1.2'], vocabCount: 1 }))
  expect((await second.json()).questions).toEqual([expect.objectContaining({ id: 'shared', topic: '1.2' })])
})

test('selecting 71 subtopics and nine unit writing rows fits the topic limit', () => {
  const topics = Array.from({ length: 80 }, (_, index) => `${1 + Math.floor(index / 9)}.${index % 9}`)
  expect(readTopics(topics)).toEqual(topics)
  expect(() => readTopics([...topics, ...Array(21).fill('1.1')])).toThrow()
})
