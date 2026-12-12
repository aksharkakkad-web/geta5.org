/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import ClassroomWorkspace from '@/components/v2/classroom/ClassroomWorkspace'
import { ClassroomRequestError } from '@/lib/v2/classroom-client'
import type { ClassroomSnapshot } from '@/lib/v2/classroom-model'

const mockClassroomRequest = jest.fn()
let mockAuthenticated = true

jest.mock('@/components/v2/study/CalcMath', () => ({
  CalcMath: ({ children }: { children: string }) => children,
  CalcBlocks: () => null,
  CalcFigure: () => null,
}))

jest.mock('@/components/v2/V2Provider', () => ({
  useV2: () => ({ ready: true, configured: true, authenticated: mockAuthenticated }),
  V2AuthGate: ({ href }: { href: string }) => <a href={href}>Return after signing in</a>,
}))
jest.mock('@/lib/v2/classroom-client', () => ({
  ...jest.requireActual('@/lib/v2/classroom-client'),
  classroomRequest: (...args: unknown[]) => mockClassroomRequest(...args),
}))

const classroom = { id: 'class-1', name: 'Period 1', course: 'world' }
const assignment = {
  id: 'release-1', title: 'Practice for Friday', classId: classroom.id, className: classroom.name,
  course: classroom.course, releaseAt: '2026-12-06T12:00:00Z', dueAt: '2026-12-08T12:00:00Z',
  questionCount: 4, answered: 0, started: false, receivedAt: null,
}
const empty: ClassroomSnapshot = { teacher: false, classes: [], memberships: [], teacherReleases: [], studentReleases: [] }
const now = '2026-12-05T17:30:00Z'

let host: HTMLDivElement
let root: Root

function button(text: string, within: ParentNode = host) {
  return Array.from(within.querySelectorAll('button')).find(element => element.textContent === text)!
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: true }) })
  mockAuthenticated = true
  mockClassroomRequest.mockReset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

test('class code opens in a dialog and assignments refresh when the student returns after approval', async () => {
  let pending = false
  let approved = false
  mockClassroomRequest.mockImplementation(async (query?: string, body?: object) => {
    if (body) {
      if (!pending) {
        pending = true
        throw new ClassroomRequestError('Check your class code.', 'invalid_code')
      }
      return { name: classroom.name, pending: true }
    }
    if (query === '?view=pending-joins') return { requests: pending && !approved ? [{ classId: classroom.id, name: classroom.name }] : [] }
    return approved ? { ...empty, memberships: [classroom], studentReleases: [assignment] } : empty
  })

  await act(async () => root.render(<ClassroomWorkspace join teacherView={false} builder={false} />))
  expect(host.textContent).not.toMatch(/Teacher workspace|Pilot checks/)
  const dialog = host.querySelector('dialog[open]')!
  expect(dialog.querySelectorAll('input')).toHaveLength(1)
  const code = dialog.querySelector('input')!
  expect(document.activeElement).toBe(code)

  const enter = async (value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(code, value)
      code.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => button('Request to join', dialog).click())
  }
  await enter('WRONG')
  expect(code.getAttribute('aria-invalid')).toBe('true')
  expect(dialog.querySelector('[role="alert"]')?.textContent).toBe('Check your class code.')

  await enter('ABC123')
  expect(mockClassroomRequest).toHaveBeenCalledWith('', { action: 'join', code: 'ABC123' })
  expect(host.querySelector('dialog')).toBeNull()
  expect(document.activeElement?.textContent).toContain('Join request sent for Period 1.')
  expect(host.textContent).toContain('Assignments will appear after teacher approval.')
  expect(host.textContent).not.toContain(assignment.title)

  approved = true
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(host.textContent).toContain(assignment.title)
  expect(host.textContent).not.toContain('Check approval')

  await act(async () => button('Join a class').click())
  const close = host.querySelector<HTMLButtonElement>('[aria-label="Close join dialog"]')!
  await act(async () => close.click())
  expect(host.querySelector('dialog')).toBeNull()
  expect(document.activeElement).toBe(button('Join a class'))
})

test('a signed-out student keeps the open-dialog link after signing in', async () => {
  mockAuthenticated = false
  await act(async () => root.render(<ClassroomWorkspace join teacherView={false} builder={false} />))
  expect(host.querySelector('a')?.href).toMatch(/\/classroom\?join=1$/)
  expect(host.textContent).not.toMatch(/Teacher workspace|Pilot checks/)
  expect(mockClassroomRequest).not.toHaveBeenCalled()
})

test('a teacher sees the pending count and decides requests from the roster', async () => {
  let approved = false
  let declined = false
  mockClassroomRequest.mockImplementation(async (query?: string, body?: object) => {
    if (body) {
      if ('approve' in body && body.approve) approved = true
      else declined = true
      return { ok: true }
    }
    if (query === '?view=join-requests&classId=class-1') {
      return { requests: [
        ...(!approved ? [{ id: 'request-1', name: 'Student 7', requestedAt: now }] : []),
        ...(!declined ? [{ id: 'request-2', name: 'Student 9', requestedAt: now }] : []),
      ] }
    }
    if (query === '?view=roster&id=class-1') {
      return { id: classroom.id, name: classroom.name, students: approved ? [{ id: 'student-1', name: 'Student 7', joinedAt: now }] : [] }
    }
    return { ...empty, teacher: true, classes: [{ ...classroom, studentCount: Number(approved) }] }
  })

  await act(async () => root.render(<ClassroomWorkspace teacherView join={false} builder={false} />))
  expect(host.querySelector('nav[aria-label="Classroom"]')).toBeNull()
  expect(host.textContent).not.toContain('Pilot checks')
  expect(host.textContent).not.toContain('My student assignments')
  expect(host.querySelector('a[href*="new=1"]')?.getAttribute('href')).toContain('period=class-1')
  await act(async () => button('Students · 2 requests').click())
  const dialog = host.querySelector('dialog[open]')!
  const decline = dialog.querySelector<HTMLButtonElement>('[aria-label="Decline Student 9"]')!
  await act(async () => decline.click())
  expect(mockClassroomRequest).toHaveBeenCalledWith('', { action: 'decide-join', classId: classroom.id, requestId: 'request-2', approve: false })
  expect(button('Students · 1 request')).toBeTruthy()
  expect(dialog.querySelector('[aria-label="Remove Student 9"]')).toBeNull()

  const approve = dialog.querySelector<HTMLButtonElement>('[aria-label="Approve Student 7"]')!
  await act(async () => approve.click())

  expect(mockClassroomRequest).toHaveBeenCalledWith('', { action: 'decide-join', classId: classroom.id, requestId: 'request-1', approve: true })
  expect(button('Students')).toBeTruthy()
  expect(dialog.textContent).toContain('No pending join requests.')
  expect(dialog.querySelector('[aria-label="Remove Student 7"]')).toBeTruthy()
  expect(dialog.querySelector('[role="status"]')?.textContent).toContain('Student 7 can now see this class’s assignments.')
})

test('the student assignment header offers a return to the workspace for an enabled teacher', async () => {
  mockClassroomRequest.mockImplementation(async (query?: string) =>
    query === '?view=pending-joins' ? { requests: [] } : { ...empty, teacher: true })

  await act(async () => root.render(<ClassroomWorkspace join={false} teacherView={false} builder={false} />))
  const teacherLink = Array.from(host.querySelectorAll<HTMLAnchorElement>('header a')).find(link => link.textContent === 'My classes')
  expect(teacherLink?.href).toMatch(/\/classroom\?teacher=1$/)
  expect(button('Join a class')).toBeTruthy()
})
