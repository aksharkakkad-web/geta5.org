import { v2Route } from '@/lib/v2/routes'
import { v2TeacherCourseAvailable, v2TeacherCourses } from '@/lib/v2/shell'

const key = 'geta5:teacher-setup'
const lifetime = 7 * 24 * 60 * 60 * 1000

export type TeacherSetupDraft = {
  id: string
  createdAt: number
  classes: Record<string, string>
}

export function readTeacherSetup(id: string): TeacherSetupDraft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(key) ?? 'null') as TeacherSetupDraft | null
    if (!draft || draft.id !== id || !Number.isFinite(draft.createdAt) || draft.createdAt > Date.now()
      || Date.now() - draft.createdAt > lifetime || !draft.classes) return null
    const classes = Object.entries(draft.classes).filter(([course, name]) =>
      v2TeacherCourses.some(item => item.id === course) && v2TeacherCourseAvailable(course)
      && typeof name === 'string' && name.trim() && name.length <= 60)
    return classes.length ? { ...draft, classes: Object.fromEntries(classes) } : null
  } catch {
    return null
  }
}

export function saveTeacherSetup(classes: Record<string, string>, existingId?: string) {
  const draft: TeacherSetupDraft = { id: existingId ?? crypto.randomUUID(), createdAt: Date.now(), classes }
  localStorage.setItem(key, JSON.stringify(draft))
  return draft.id
}

export function clearTeacherSetup(id: string) {
  try {
    if (readTeacherSetup(id)) localStorage.removeItem(key)
  } catch {
    // The classroom can still open once the classes have been created.
  }
}

export function teacherSetupHref(id: string) {
  return v2Route('/v2/classroom?' + new URLSearchParams({ teacher: '1', setup: id }))
}
