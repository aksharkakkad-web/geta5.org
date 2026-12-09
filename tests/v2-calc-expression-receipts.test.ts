import { POST as submitAttempt } from '@/app/api/v2/progress/attempts/route'
import { evaluateProgressAnswer } from '@/lib/v2/progress-item'
import { requireProgressSession } from '@/lib/v2/progress-server'
import { calcExpressionKeys, readApprovedStudyPackages } from '@/lib/v2/study-server'

jest.mock('@/lib/v2/progress-server', () => ({
  ...jest.requireActual('@/lib/v2/progress-server'),
  requireProgressSession: jest.fn(),
}))

const owner = '00000000-0000-4000-8000-000000000001'
const itemId = 'fm-ab-2.5-cfb47c91ebbf-p1-01'

function submission(answer: unknown, version: string | null, submittedItemId = itemId) {
  return new Request('https://geta5.org/api/v2/progress/attempts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: '00000000-0000-4000-8000-000000000011',
      sessionId: '00000000-0000-4000-8000-000000000020',
      itemId: submittedItemId, itemVersion: version ?? undefined, answer,
    }),
  })
}

async function practicePacket() {
  return (await readApprovedStudyPackages()).find(packet => packet.course === 'calc-ab' && packet.topic === '2.5')!
}

beforeEach(() => {
  jest.replaceProperty(process, 'env', { NODE_ENV: 'test', GETA5_V2_CALC_AB_ROUTES: '1' })
  jest.clearAllMocks()
})
afterEach(() => jest.restoreAllMocks())

test('expression keys require a published Calc expression item and the vetted revision', async () => {
  const packet = await practicePacket()
  expect(calcExpressionKeys(packet)[itemId]).toEqual({ variable: 'x', expression: '17x^16' })
  expect(calcExpressionKeys({ ...packet, staging: true })).toEqual({})
  expect(calcExpressionKeys({ ...packet, course: 'world' })).toEqual({})
  expect(calcExpressionKeys({ ...packet, version: 'another-version' })).toEqual({})
  const question = packet.activities.numeric!.questions.find(question => question.id === itemId)!
  for (const response of ['numeric', 'self-check'] as const) {
    expect(calcExpressionKeys({ ...packet, activities: {
      numeric: { questions: [{ ...question, response }] },
    } })).toEqual({})
  }
})

test('signed-in expression receipts record equivalent and wrong supported inputs without returning keys', async () => {
  const packet = await practicePacket()
  const rpc = jest.fn().mockImplementation((_name, parameters) => Promise.resolve({
    data: { status: 'accepted', questionTotal: 129, correct: parameters.p_correct }, error: null,
  }))
  const db = { rpc } as unknown as Awaited<ReturnType<typeof requireProgressSession>>['db']
  jest.mocked(requireProgressSession).mockResolvedValue({ db, userId: owner })

  for (const [expression, correct] of [[String.raw`(20-3)x^{16}`, true], ['16x^16', false]] as const) {
    const response = await submitAttempt(submission({ expression }, packet.version))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ questionTotal: 129, correct })
    expect(rpc).toHaveBeenLastCalledWith('v2_record_attempt', expect.objectContaining({
      p_activity: 'numeric', p_item_id: itemId, p_item_version: packet.version,
      p_answer: { expression }, p_correct: correct,
    }))
  }

  const unsupported = await submitAttempt(submission({ expression: String.raw`\sin(x)` }, packet.version))
  expect(unsupported.status).toBe(400)
  expect(await unsupported.json()).toEqual({ error: 'expression_not_supported' })
  const unknownRevision = await submitAttempt(submission({ expression: 'x' }, 'unknown-version'))
  expect(unknownRevision.status).toBe(404)
  const missingRevision = await submitAttempt(submission({ expression: 'x' }, null))
  expect(missingRevision.status).toBe(400)
  expect(await missingRevision.json()).toEqual({ error: 'expression_not_supported' })
  const vetted = calcExpressionKeys(packet)
  const unvetted = packet.activities.numeric!.questions.find(question =>
    question.response === 'expression' && !Object.hasOwn(vetted, question.id),
  )!
  const rejected = await submitAttempt(submission({ expression: 'x' }, packet.version, unvetted.id))
  expect(rejected.status).toBe(400)
  expect(await rejected.json()).toEqual({ error: 'expression_not_supported' })

  for (const answer of [{ expression: ' ' }, { expression: 4 }, { expression: 'x', completed: true },
    { expression: 'x'.repeat(1501) }]) {
    const invalid = await submitAttempt(submission(answer, packet.version))
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toEqual({ error: 'invalid_answer' })
  }
  expect(rpc).toHaveBeenCalledTimes(2)
  await expect(evaluateProgressAnswer(submission({ expression: '17x^16' }, packet.version), true)).rejects.toMatchObject({
    status: 403, code: 'sign_in_required',
  })
})

test('cross-mode retries return the first saved grade for the same question and session', async () => {
  const packet = await practicePacket()
  const rpc = jest.fn()
  const maybeSingle = jest.fn().mockResolvedValue({ data: { self_grade: 'wrong' }, error: null })
  const eq = jest.fn().mockImplementation(() => ({ eq, maybeSingle }))
  const from = jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ eq }) })
  const db = { rpc, from } as unknown as Awaited<ReturnType<typeof requireProgressSession>>['db']
  jest.mocked(requireProgressSession).mockResolvedValue({ db, userId: owner })

  rpc.mockResolvedValueOnce({ data: { status: 'replayed', questionTotal: 129, correct: false }, error: null })
  const autoReplay = await submitAttempt(submission({ completed: true, selfGrade: 'right' }, packet.version))
  expect(autoReplay.status).toBe(200)
  expect(await autoReplay.json()).toEqual({ questionTotal: 129, correct: false })
  expect(from).not.toHaveBeenCalled()

  rpc.mockResolvedValueOnce({ data: { status: 'replayed', questionTotal: 129, correct: null }, error: null })
  const selfReplay = await submitAttempt(submission({ expression: '17x^16' }, packet.version))
  expect(selfReplay.status).toBe(200)
  expect(await selfReplay.json()).toEqual({ questionTotal: 129, correct: null, selfGrade: 'wrong' })
  expect(maybeSingle).toHaveBeenCalledTimes(1)
})
