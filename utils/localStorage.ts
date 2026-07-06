// utils/localStorage.ts
const isClient = typeof window !== 'undefined'

export function lsGet<T>(key: string, fallback: T): T {
  if (!isClient) return fallback
  try {
    const raw = window.localStorage.getItem(key)
    if (raw === null) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function lsSet<T>(key: string, value: T): void {
  if (!isClient) return
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // localStorage full or unavailable — fail silently
  }
}

export function lsClear(key: string): void {
  if (!isClient) return
  try {
    window.localStorage.removeItem(key)
  } catch {}
}

// Typed key helpers
export const LS_KEYS = {
  streak: 'ascendly_streak',
  mastery: (subject: string, unit: string) => `ascendly_mastery_${subject}_${unit}`,
  score: (subject: string) => `ascendly_score_${subject}`,
  totalQuestions: 'ascendly_total_questions',
  activeSubject: 'ascendly_active_subject',
  drillDraft: (subject: string) => `ascendly_draft_drill_${subject}`,
  mcqDraft: (subject: string) => `ascendly_draft_mcq_${subject}`,
  testDraft: (subject: string) => `ascendly_draft_test_${subject}`,
  migrated: 'ascendly_migrated',
  adiMessages: 'ascendly_adi_messages',
  adiDismissCount: 'ascendly_adi_dismiss_count',
  frqDraft: (subject: string) => `ascendly_draft_frq_${subject}`,
  frqMathTutorialSeen: 'ascendly_frq_math_tutorial_seen',
  drillCount: 'ascendly_drill_count',
  mcqCount: 'ascendly_mcq_count',
  frqCount: 'ascendly_frq_count',
  drillCorrect: 'ascendly_drill_correct',
  mcqCorrect: 'ascendly_mcq_correct',
  totalSeconds: 'ascendly_total_seconds',
  frqTimedMode: 'ascendly_frq_timed_mode',
  frqCompletions: (subject: string) => `ascendly_frq_completion_${subject}`,
  scoreReportPhone: 'ascendly_score_report_phone',
} as const
