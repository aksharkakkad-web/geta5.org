import { readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { POST as submitAttempt } from '@/app/api/v2/progress/attempts/route'
import { checkNumericAnswer, isNumericAnswer } from '@/lib/v2/numeric-answers'
import { evaluateProgressAnswer } from '@/lib/v2/progress-item'
import { requireProgressSession } from '@/lib/v2/progress-server'
import { getServerStudyItem, readApprovedStudyPackages } from '@/lib/v2/study-server'
import { assignableMcqs } from '@/lib/v2/study-types'

jest.mock('@/lib/v2/progress-server', () => ({
  ...jest.requireActual('@/lib/v2/progress-server'),
  requireProgressSession: jest.fn(),
}))

const topic = '1.4'
const itemId = 'fm-ab-1.4-packet-001'
const owner = '00000000-0000-4000-8000-000000000001'

function submission(version: string, answer: unknown) {
  return new Request('https://geta5.org/api/v2/progress/attempts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: '00000000-0000-4000-8000-000000000011',
      sessionId: '00000000-0000-4000-8000-000000000020',
      itemId, itemVersion: version, answer, correct: true,
    }),
  })
}

beforeEach(() => {
  jest.replaceProperty(process, 'env', { NODE_ENV: 'test', GETA5_V2_CALC_AB_ROUTES: '1' })
  jest.clearAllMocks()
})
afterEach(() => jest.restoreAllMocks())

test('the production loader accepts all Calc topics and their reviewed activity payloads', async () => {
  const catalog = (await readApprovedStudyPackages()).filter(packet => packet.course === 'calc-ab')
  const topicIds = await readdir('content/v2-study/calc-ab')
  expect(topicIds.filter(file => !catalog.some(packet => file === packet.topic + '.json'))).toEqual([])
  expect(catalog).toHaveLength(81)
  expect(catalog.filter(({ activities }) =>
    (activities.numeric?.questions.length ?? 0) + (activities.mcq?.questions.length ?? 0) < 8,
  ).map(packet => packet.topic)).toEqual([])
  expect(catalog.every(({ activities }) => activities.guide?.youtubeId && activities.vocab?.practiceIds.length === 0)).toBe(true)
  expect(catalog.filter(({ activities }) => (activities.guide?.sections.length ?? 0) < 3).map(packet => packet.topic)).toEqual([])
  expect(catalog.filter(({ activities }) => (activities.vocab?.cards.length ?? 0) < 4).map(packet => packet.topic)).toEqual([])
  expect(catalog.flatMap(({ activities }) => activities.mcq?.questions ?? []).length).toBeGreaterThanOrEqual(30)
  expect(catalog.flatMap(assignableMcqs)).toEqual([])
  const calcMcqPacket = catalog.find(({ activities }) => activities.mcq)!
  expect(assignableMcqs({ ...calcMcqPacket, course: 'world' })).toHaveLength(calcMcqPacket.activities.mcq!.questions.length)
  const practice = catalog.flatMap(({ activities }) => activities.numeric!.questions)
  expect(practice.length).toBeGreaterThanOrEqual(358)
  expect(practice.filter(question => question.response === 'numeric').length).toBeGreaterThanOrEqual(198)
  expect(practice.filter(question => question.response === 'expression').length).toBeGreaterThanOrEqual(41)
  expect(practice.filter(question => question.response === 'self-check').length).toBeGreaterThanOrEqual(119)
  const questionsIn = (topic: string) => catalog.find(packet => packet.topic === topic)!.activities.numeric!.questions
  expect(questionsIn('5.4').length).toBeGreaterThanOrEqual(30)
  expect(questionsIn('5.5').length).toBeGreaterThanOrEqual(18)
  expect(questionsIn('1.2').filter(question => question.id.startsWith('fm-ab-') && question.figure)).toHaveLength(32)
  expect(questionsIn('2.5').filter(question => question.id.startsWith('fm-ab-') && question.response === 'expression')).toHaveLength(13)
  expect(JSON.stringify(practice)).not.toContain('"accepted"')
  expect(practice.some(question => question.promptBlocks?.some(block => block.type === 'table'))).toBe(true)
  expect(await getServerStudyItem(practice.find(question => question.response === 'expression')!.id)).toBeUndefined()
  const diagrams = catalog.flatMap(({ activities }) => [
    ...activities.guide!.sections.flatMap(section => section.figures ?? []),
    ...activities.numeric!.questions.flatMap(question => question.figure ? [question.figure] : []),
    ...(activities.mcq?.questions ?? []).flatMap(question => [
      ...(question.stimulus?.image ? [question.stimulus.image] : []),
      ...question.choices.flatMap(choice => choice.image ? [choice.image] : []),
    ]),
  ])
  expect(diagrams.length).toBeGreaterThanOrEqual(121)
  for (const { src } of diagrams) {
    expect((await stat(path.join(process.cwd(), 'public', src))).size).toBeGreaterThan(30)
  }
  const units = JSON.parse(await readFile('content/v2-study/calc-ab-units.json', 'utf-8'))
  expect(units.map((unit: { unit: number }) => unit.unit)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
})

test('numeric grading accepts exact alternate forms and rejects invalid or approximate values', () => {
  expect(checkNumericAnswer(['.50', '−2/−4', String.raw`-\frac{-3}{6}`], [['1/2'], ['.5'], ['.50']])).toBe(true)
  expect(checkNumericAnswer([String.raw`\frac12`, '1.'], [['2/4'], ['1']])).toBe(true)
  expect(checkNumericAnswer(['.33'], [['1/3']])).toBe(false)
  expect(checkNumericAnswer(['.333'], [['1/3', '0.333']])).toBe(true)
  expect(checkNumericAnswer(['9007199254740992'], [['9007199254740993']])).toBe(false)
  for (const value of ['1/0', String.raw`\frac{1}{0}`, '2x', '', '3.14e0', '1'.repeat(61)]) {
    expect(isNumericAnswer(value)).toBe(false)
    expect(() => checkNumericAnswer([value], [['1']])).toThrow()
  }
  expect(() => checkNumericAnswer(['1', '1'], [['1']])).toThrow()
})

test('the signed-in endpoint submits server correctness and never writes malformed answers', async () => {
  const packet = (await readApprovedStudyPackages()).find(entry => entry.course === 'calc-ab' && entry.topic === topic)!
  const rpc = jest.fn().mockImplementation((_name, payload) => Promise.resolve({
    data: { status: 'accepted', questionTotal: 129, correct: payload.p_correct }, error: null,
  }))
  const db = { rpc } as unknown as Awaited<ReturnType<typeof requireProgressSession>>['db']
  jest.mocked(requireProgressSession).mockResolvedValue({ db, userId: owner })

  const good = await submitAttempt(submission(packet.version, [String.raw`-\frac{10}{2}`]))
  expect(good.status).toBe(200)
  expect(await good.json()).toEqual({ questionTotal: 129, correct: true })
  const wrong = await submitAttempt(submission(packet.version, ['0']))
  expect(await wrong.json()).toEqual({ questionTotal: 129, correct: false })
  expect(rpc).toHaveBeenLastCalledWith('v2_record_attempt', expect.objectContaining({
    p_user_id: owner, p_activity: 'numeric', p_item_id: itemId, p_correct: false,
  }))

  const malformed = await submitAttempt(submission(packet.version, ['1/0']))
  expect(malformed.status).toBe(400)
  expect(rpc).toHaveBeenCalledTimes(2)
  await expect(evaluateProgressAnswer(submission(packet.version, ['-5']), true)).rejects.toMatchObject({
    status: 403, code: 'sign_in_required',
  })

  process.env.GETA5_V2_CALC_AB_ROUTES = '0'
  expect(await getServerStudyItem(itemId, packet.version)).toBeUndefined()
})
