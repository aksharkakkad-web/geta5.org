import { parseStudyWindow, readStudyMetrics } from '@/lib/v2/study-activity'

test('study windows accept short millisecond intervals and reject impossible or suspended windows', () => {
  const start = Date.UTC(2026, 11, 7, 12)
  expect(parseStudyWindow({ start, end: start + 20_000 })).toEqual({ start, end: start + 20_000 })
  for (const end of [start - 1, start + 999, start + 25_001, Infinity]) {
    expect(parseStudyWindow({ start, end })).toBeNull()
  }
  expect(parseStudyWindow({ start: String(start), end: start + 10_000 })).toBeNull()
})

test('a missing summary never displays as zero, while a measured zero is displayed', async () => {
  await expect(readStudyMetrics(Promise.resolve({ error: null, data: [{ active_seconds: 0, streak_count: 0 }] })))
    .resolves.toEqual({ activeSeconds: 0, streakDays: 0 })
  await expect(readStudyMetrics(Promise.resolve({ error: {}, data: null }))).resolves.toBeNull()
})
