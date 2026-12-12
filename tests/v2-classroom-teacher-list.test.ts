import { assignmentPage, defaultListState, groupAssignmentRows } from '@/components/v2/classroom/teacher-list'
import type { TeacherRelease } from '@/lib/v2/classroom-model'

const open: TeacherRelease = {
  id: 'open',
  title: 'East Asia',
  classId: 'period-1',
  className: 'Period 1',
  course: 'ap-world-history',
  releaseAt: '2026-12-01T12:00:00Z',
  dueAt: '2026-12-10T04:59:00Z',
  questionCount: 5,
  eligible: 1,
  submitted: 0,
}
const scheduled = { ...open, id: 'scheduled', releaseAt: '2026-12-10T12:00:00Z', dueAt: '2026-12-12T04:59:00Z' }
const pastDue = { ...open, id: 'past-due', dueAt: '2026-12-05T04:59:00Z' }
const archived = { ...open, id: 'archived', archivedAt: '2026-12-08T19:20:00Z' }
const otherPeriod = { ...archived, id: 'other', classId: 'period-2' }
const releases = [open, scheduled, pastDue, archived, otherPeriod]
const archiveView = { ...defaultListState, status: 'Archived' as const }

test('keeps open, scheduled, and past-due assignments together and puts archived work in its own view', () => {
  const active = assignmentPage(releases, open.classId, defaultListState)
  expect(active.visible.map(item => item.id)).toEqual(['scheduled', 'open', 'past-due'])
  expect(active.archivedCount).toBe(1)
  expect(active.showingArchive).toBe(false)

  const archive = assignmentPage(releases, open.classId, archiveView)
  expect(archive.visible).toEqual([archived])
  expect(archive.showingArchive).toBe(true)
})

test('returns to active work when the last archived assignment is restored', () => {
  const page = assignmentPage([open, otherPeriod], open.classId, archiveView)
  expect(page.archivedCount).toBe(0)
  expect(page.showingArchive).toBe(false)
  expect(page.visible).toEqual([open])
})

test('groups by saved units and combines unit and status filters for multi-unit assignments', () => {
  const rows = [
    { ...open, unitIds: [2, 3] },
    { ...scheduled, unitIds: [3] },
    { ...pastDue, unitIds: [1] },
    { ...pastDue, id: 'legacy' },
  ]
  const now = Date.parse('2026-12-09T12:00:00Z')
  const grouped = groupAssignmentRows(assignmentPage(rows, open.classId, defaultListState, now).visible)
  expect(grouped.map(([key]) => key)).toEqual([1, 3, 'multiple', 'unknown'])
  const filtered = assignmentPage(rows, open.classId, { ...defaultListState, unit: 3, status: 'Open' }, now)
  expect(filtered.visible.map(item => item.id)).toEqual(['open'])
})
