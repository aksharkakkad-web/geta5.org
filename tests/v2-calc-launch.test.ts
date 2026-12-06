import { parseDraftScope } from '@/lib/v2/progress-validation'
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
