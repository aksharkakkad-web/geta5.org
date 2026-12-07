export const studyHeartbeatMs = 20_000
export const studyIdleMs = 120_000
export const studyWindowLimitMs = 25_000
export type StudyWindow = { start: number; end: number }
export type StudyMetrics = { activeSeconds: number; streakDays: number }

export function parseStudyWindow(value: unknown): StudyWindow | null {
  if (!value || typeof value !== 'object') return null
  const { start, end } = value as Partial<StudyWindow>
  if (typeof start !== 'number' || typeof end !== 'number' || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start < 0 || end > 8.64e15 || end - start < 1000 || end - start > studyWindowLimitMs) return null
  return { start, end }
}

export async function readStudyMetrics(
  result: PromiseLike<{ data: unknown; error: unknown }>,
): Promise<StudyMetrics | null> {
  const { data, error } = await result
  if (error || !Array.isArray(data) || data.length !== 1) return null
  const { active_seconds: activeSeconds, streak_count: streakDays } = data[0] ?? {}
  if (!Number.isSafeInteger(activeSeconds) || activeSeconds < 0 || !Number.isSafeInteger(streakDays) || streakDays < 0) return null
  return { activeSeconds, streakDays }
}
