import type { ClassPeriod, TeacherRelease } from '@/lib/v2/classroom-model'

export const ASSIGNMENT_PAGE_SIZE = 6

export type AssignmentStatus = 'Scheduled' | 'Open' | 'Past due' | 'Archived'

export type ListState = {
  query: string
  status: 'all' | AssignmentStatus
  unit?: number
  descending: boolean
  page: number
}

export const defaultListState: ListState = { query: '', status: 'all', descending: true, page: 0 }

export function assignmentStatus(release: Pick<TeacherRelease, 'releaseAt' | 'dueAt' | 'archivedAt'>, now: number): AssignmentStatus {
  if (release.archivedAt) return 'Archived'
  if (Date.parse(release.releaseAt) > now) return 'Scheduled'
  if (Date.parse(release.dueAt) < now) return 'Past due'
  return 'Open'
}

export function assignmentUnit(release: TeacherRelease) {
  return release.unitIds?.length === 1 ? release.unitIds[0] : release.unitIds?.length ? 'multiple' : 'unknown'
}

export function groupAssignmentRows(releases: TeacherRelease[]) {
  const groups = new Map<ReturnType<typeof assignmentUnit>, TeacherRelease[]>()
  for (const release of releases) {
    const unit = assignmentUnit(release)
    const group = groups.get(unit)
    if (group) group.push(release)
    else groups.set(unit, [release])
  }
  const order = (unit: ReturnType<typeof assignmentUnit>) => typeof unit === 'number' ? unit : unit === 'multiple' ? 100 : 101
  return [...groups].sort(([a], [b]) => order(a) - order(b))
}

/** Scoped to one period, then searched, filtered, sorted by due date and paged. */
export function assignmentPage(releases: TeacherRelease[], classId: string, state: ListState, now = Date.now()) {
  const scoped = releases.filter(item => item.classId === classId)
  const query = state.query.trim().toLowerCase()
  const archivedCount = scoped.filter(item => item.archivedAt).length
  const showingArchive = state.status === 'Archived' && archivedCount > 0
  const pool = scoped.filter(item => Boolean(item.archivedAt) === showingArchive)
  const units = [...new Set(pool.flatMap(item => item.unitIds ?? []))].sort((a, b) => a - b)
  const sorted = pool
    .filter(item => (!query || item.title.toLowerCase().includes(query))
      && (state.unit === undefined || item.unitIds?.includes(state.unit))
      && (state.status === 'all' || state.status === 'Archived' || assignmentStatus(item, now) === state.status))
    .sort((a, b) => {
      const order = Date.parse(a.dueAt) - Date.parse(b.dueAt)
      return (state.descending ? -order : order) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id)
    })
  const matches = groupAssignmentRows(sorted).flatMap(([, group]) => group)
  const pages = Math.max(1, Math.ceil(matches.length / ASSIGNMENT_PAGE_SIZE))
  const page = Math.min(Math.max(0, state.page), pages - 1)
  const offset = page * ASSIGNMENT_PAGE_SIZE
  return {
    scopedCount: scoped.length,
    archivedCount,
    showingArchive,
    units,
    total: matches.length,
    page,
    pages,
    offset,
    visible: matches.slice(offset, offset + ASSIGNMENT_PAGE_SIZE),
  }
}

/** Courses in first-seen order, each with its periods in snapshot order. */
export function groupByCourse(classes: ClassPeriod[]) {
  const groups = new Map<string, ClassPeriod[]>()
  for (const period of classes) groups.set(period.course, [...(groups.get(period.course) || []), period])
  return [...groups]
}

export type SubmissionState = 'on-time' | 'late' | 'missing' | 'in-progress' | 'not-submitted'

export function submissionState(
  person: { receivedAt: string | null; receiptDueAt: string | null; started: boolean },
  dueAt: string,
  now: number,
): SubmissionState {
  if (person.receivedAt) {
    return Date.parse(person.receivedAt) > Date.parse(person.receiptDueAt ?? dueAt) ? 'late' : 'on-time'
  }
  if (Date.parse(dueAt) < now) return 'missing'
  return person.started ? 'in-progress' : 'not-submitted'
}

export const submissionLabels: Record<SubmissionState, string> = {
  'on-time': 'Submitted on time',
  late: 'Submitted late',
  missing: 'Missing',
  'in-progress': 'In progress',
  'not-submitted': 'Not submitted',
}

const storageKey = 'geta5-v2-teacher-assignment-list'

/** Remember the list view when a teacher opens an assignment, so Back restores it. */
export function rememberListState(classId: string, state: ListState, releaseId: string) {
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify({ classId, state, releaseId }))
  } catch { /* Storage can be unavailable; the list then opens with defaults. */ }
}

export function takeListState(classId: string): { state: ListState; releaseId: string } | null {
  try {
    const raw = window.sessionStorage.getItem(storageKey)
    if (!raw) return null
    window.sessionStorage.removeItem(storageKey)
    const value = JSON.parse(raw)
    if (value?.classId !== classId || typeof value.releaseId !== 'string') return null
    const state = value.state || {}
    return {
      releaseId: value.releaseId,
      state: {
        query: typeof state.query === 'string' ? state.query.slice(0, 120) : '',
        status: ['Open', 'Scheduled', 'Past due', 'Archived'].includes(state.status) ? state.status : 'all',
        unit: Number.isInteger(state.unit) && state.unit > 0 ? state.unit : undefined,
        descending: state.descending !== false,
        page: Number.isSafeInteger(state.page) && state.page >= 0 ? state.page : 0,
      },
    }
  } catch {
    return null
  }
}
