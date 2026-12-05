import { NextRequest } from 'next/server'
import { POST } from '@/app/api/v2/classroom/route'
import { buildAssignmentSnapshot, type ClassroomQuestion } from '@/lib/v2/classroom-model'
import { getProgressSession } from '@/lib/v2/progress-server'
import { getServerStudyPackages } from '@/lib/v2/study-server'
import type { StudyPackage } from '@/lib/v2/study-types'

jest.mock('@/lib/v2/progress-server', () => ({ getProgressSession: jest.fn() }))
jest.mock('@/lib/v2/study-server', () => ({ getServerStudyPackages: jest.fn() }))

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
