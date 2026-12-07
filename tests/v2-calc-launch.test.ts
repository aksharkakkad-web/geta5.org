import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { calcNativeQuestions } from '@/lib/v2/calc-released-bank'
import { readReleasedMarks, updateReleasedMarks } from '@/lib/v2/released-frq-score'
import { releasedGradingPrompt } from '@/lib/v2/released-question'
import { calcReleasedScoreLimits, parseDraftScope, validateReleasedMarks } from '@/lib/v2/progress-validation'
import { isCalcAbLaunch, v2Route, worldLaunchRewrites } from '@/lib/v2/routes'
import { safeV2Return, v2CourseComingSoon } from '@/lib/v2/shell'
import { loadCalcReleasedPractice } from '@/lib/v2/unit-written'

const world = { GETA5_V2_ENABLED: '1', GETA5_V2_WORLD_LAUNCH: '1' }

afterEach(() => jest.restoreAllMocks())

test('Calc can be launched independently of other courses', () => {
  expect(isCalcAbLaunch(world)).toBe(false)
  expect(worldLaunchRewrites(world)).not.toContainEqual(expect.objectContaining({ source: '/ap-calculus-ab' }))
  expect(v2CourseComingSoon('calc-ab', false)).toBe(true)

  const launch = { ...world, GETA5_V2_CALC_AB_LAUNCH: '1' }
  expect(isCalcAbLaunch(launch)).toBe(true)
  expect(worldLaunchRewrites(launch)).toContainEqual({
    source: '/ap-calculus-ab', destination: '/v2/course?course=calc-ab',
  })
  jest.replaceProperty(process, 'env', { ...process.env, GETA5_V2_WORLD_ROUTES: '1', GETA5_V2_CALC_AB_ROUTES: '1' })
  expect(v2CourseComingSoon('calc-ab', true)).toBe(false)
  expect(v2CourseComingSoon('world', true)).toBe(false)
  expect(v2CourseComingSoon('chem', true)).toBe(true)
  expect(v2Route('/v2/course?course=calc-ab&topics=6.2')).toBe('/ap-calculus-ab?topics=6.2')
  expect(safeV2Return('/ap-calculus-ab?topics=6.2')).toBe('/ap-calculus-ab?topics=6.2')
  expect(v2Route('/v2/study/numeric?course=calc-ab')).toBe('/study/numeric?course=calc-ab')
})

test('released FRQs use existing reviewed and inherited tags, with a complete all-questions list', () => {
  const { units, allReleased } = loadCalcReleasedPractice()
  const tagged = new Set(units.flatMap(unit => unit.entries.map(entry => entry.id)))
  expect(units).toHaveLength(8)
  expect(allReleased?.length).toBe(138)
  expect(new Set(allReleased?.map(entry => entry.id)).size).toBe(138)
  expect(tagged.size).toBe(138)
  expect(tagged.has('calc-ab-2011-form-b-frq-5')).toBe(true)
  const first = allReleased?.find(entry => entry.id === 'calc-ab-2026-frq-1')
  expect(first).toMatchObject({ activity: 'frq', formatNote: 'Calculator required', questionPage: 3, rubricPage: 2 })
  expect(units.filter(unit => unit.entries.some(entry => entry.id === first?.id)).map(unit => unit.unit)).toEqual(['1', '2', '6', '8'])
})

test('one Calc mark applies in every unit containing the same released question', () => {
  expect(parseDraftScope(new URLSearchParams({ course: 'calc-ab', activity: 'material', topics: 'written:all' })))
    .toEqual({ course: 'calc-ab', activity: 'material', topics: 'written:all' })
  expect(parseDraftScope(new URLSearchParams({ course: 'world', activity: 'material', topics: 'written:1' })))
    .toEqual({ course: 'world', activity: 'material', topics: 'written:1' })
  expect(() => parseDraftScope(new URLSearchParams({ course: 'world', activity: 'material', topics: 'written:all' }))).toThrow()
})

test('released Calc responses use a separate draft for each catalog question', () => {
  const params = new URLSearchParams({ course: 'calc-ab', activity: 'material', topics: 'released:calc-ab-2026-frq-1' })
  expect(parseDraftScope(params)).toEqual({ course: 'calc-ab', activity: 'material', topics: 'released:calc-ab-2026-frq-1' })
  params.set('topics', 'released:calc-ab-2026-frq-2')
  expect(parseDraftScope(params).topics).toBe('released:calc-ab-2026-frq-2')
  params.set('course', 'world')
  expect(() => parseDraftScope(params)).toThrow()
  params.set('course', 'calc-ab')
  params.set('topics', 'released:calc-ab-2099-frq-1')
  expect(() => parseDraftScope(params)).toThrow()
})

test('native FRQs map to released questions with usable tables and figures', () => {
  const { allReleased } = loadCalcReleasedPractice()
  for (const year of [2025, 2026]) {
    const latestRelease = allReleased?.filter(entry => entry.id.startsWith(`calc-ab-${year}-`))
    expect(latestRelease).toHaveLength(6)
    expect(latestRelease?.every(entry => calcNativeQuestions[entry.id])).toBe(true)
  }
  for (const [id, question] of Object.entries(calcNativeQuestions)) {
    expect(allReleased).toContainEqual(expect.objectContaining({ id }))
    expect(question?.parts.map(part => part.label)).toEqual(['A', 'B', 'C', 'D'])
    for (const block of question?.context ?? []) {
      if (block.type === 'table') expect(block.rows.every(row => row.length === block.columns.length)).toBe(true)
    }
    for (const figure of question?.figures ?? []) {
      expect(existsSync(join(process.cwd(), 'public', figure.src))).toBe(true)
      expect(figure.alt.trim()).not.toBe('')
    }
  }
})

test('released grading prompt contains question context, official links and answers matched to their parts', () => {
  const date = '2026 · Question 1'
  const questionHref = 'https://example.com/questions.pdf#page=3'
  const rubricHref = 'https://example.com/rubric.pdf#page=2'
  const question = calcNativeQuestions['calc-ab-2026-frq-1']
  const target = { label: date, questionHref, rubricHref, course: 'AP Calculus AB', maxPoints: 9 }
  const prompt = releasedGradingPrompt({ ...target, draft: { A: 'My estimate', previous: 'My earlier work' }, question })
  expect(prompt).toContain('Bird arrivals')
  expect(prompt).toContain('0 | 5 | 10 | 15 | 20 | 25 | 30')
  expect(prompt).toContain('Part A:\nMy estimate')
  expect(prompt).toContain('Part B:\n(No response)')
  expect(prompt).toContain('Earlier combined draft:\nMy earlier work')
  expect(prompt).toContain(questionHref)
  expect(prompt).toContain(rubricHref)
  expect(releasedGradingPrompt({ ...target, draft: 'My combined response' })).toContain('My response:\nMy combined response')
})

test('released FRQ scores preserve older completion marks and distinguish zero from unscored work', () => {
  const first = 'calc-ab-2025-frq-1'
  const second = 'calc-ab-2025-frq-2'
  const limits = { [first]: 9, [second]: 9 }
  const older = [first]
  expect(() => validateReleasedMarks(older, calcReleasedScoreLimits)).not.toThrow()
  const marks = updateReleasedMarks(readReleasedMarks(older, limits), second, 0)
  expect(readReleasedMarks(marks, limits)).toEqual({ [first]: null, [second]: 0 })
  expect(() => validateReleasedMarks(marks, calcReleasedScoreLimits)).not.toThrow()
  expect(updateReleasedMarks(marks, second)).toEqual({ [first]: null })
  for (const invalid of [-1, 10, 1.5, '3']) {
    expect(() => validateReleasedMarks({ [first]: invalid }, calcReleasedScoreLimits)).toThrow('invalid_released_marks')
  }
  expect(() => validateReleasedMarks({ 'calc-ab-2025-frq-99': 3 }, calcReleasedScoreLimits)).toThrow('invalid_released_marks')
})
