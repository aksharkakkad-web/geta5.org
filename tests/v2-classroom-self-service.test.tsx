/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import ClassroomWorkspace from '@/components/v2/classroom/ClassroomWorkspace'
import { ClassroomRequestError } from '@/lib/v2/classroom-client'
import type { ClassroomSnapshot } from '@/lib/v2/classroom-model'

const mockClassroomRequest = jest.fn()

jest.mock('@/components/v2/V2Provider', () => ({
  useV2: () => ({ ready: true, configured: true, authenticated: true }),
}))
jest.mock('@/lib/v2/classroom-client', () => ({
  ...jest.requireActual('@/lib/v2/classroom-client'),
  classroomRequest: (...args: unknown[]) => mockClassroomRequest(...args),
}))
jest.mock('@/components/v2/classroom/TeacherWorkspace', () => ({
  __esModule: true,
  default: () => <h1>Your classes</h1>,
}))

const empty: ClassroomSnapshot = { teacher: false, classes: [], memberships: [], studentReleases: [], teacherReleases: [] }
const period = { id: 'class-1', course: 'world', name: 'Period 2', code: 'A13B57D02E610FA9' }
const secondPeriod = { id: 'class-2', course: 'calc-ab', name: 'Period 4', code: 'ACB4CF291D466DE0' }
const opened = { ...empty, teacher: true, classes: [period] }
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  mockClassroomRequest.mockReset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

function button(name: string) {
  return [...host.querySelectorAll('button')].find(element => element.textContent === name)!
}

async function openTeacherHome() {
  await act(async () => root.render(<ClassroomWorkspace teacherView join={false} builder={false} />))
}

async function enterClassDetails(periods = [period]) {
  expect(host.querySelector('h1')?.textContent).toBe('Choose your courses')
  expect(button('Continue').disabled).toBe(true)
  for (const item of periods) {
    await act(async () => host.querySelector<HTMLInputElement>(`input[name=course][value="${item.course}"]`)!.click())
  }
  await act(async () => button('Continue').click())
  expect(host.querySelector('h1')?.textContent).toMatch(/^Name your class(es)?$/)
  expect(document.activeElement).toBe(host.querySelector('h1'))
  for (const item of periods) {
    await act(async () => {
      const name = host.querySelector(`input[name=className][data-course="${item.course}"]`)!
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, `  ${item.name}  `)
      name.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
}

test('first-time teachers set up a class and can retry loading its join code without creating it again', async () => {
  mockClassroomRequest.mockResolvedValueOnce(empty)
    .mockResolvedValueOnce({ enabled: true })
    .mockResolvedValueOnce({ id: period.id })
    .mockRejectedValueOnce(new ClassroomRequestError('Connection lost.', 'network'))
    .mockResolvedValueOnce(opened)

  await openTeacherHome()
  await enterClassDetails()
  await act(async () => button('Back').click())
  expect(host.querySelector<HTMLInputElement>('input[name=course][value=world]')?.checked).toBe(true)
  await act(async () => button('Continue').click())
  expect(host.querySelector<HTMLInputElement>('input[name=className]')?.value).toBe('  Period 2  ')
  expect(mockClassroomRequest.mock.calls).toEqual([[]])

  await act(async () => button('Create class').click())
  expect(host.querySelector('h1')?.textContent).toBe('Share your join code')
  expect(host.querySelector('a[href*="period=class-1"]')?.textContent).toBe('Continue to class')
  expect(host.querySelector('[role=alert]')?.textContent).toContain('join code couldn’t load')
  await act(async () => button('Retry join code').click())
  expect(host.querySelector('code')?.textContent).toBe(period.code)
  expect(mockClassroomRequest.mock.calls).toEqual([
    [], ['', { action: 'enable-teacher' }], ['', { action: 'create-class', course: 'world', name: 'Period 2' }], [], [],
  ])
})

test('a duplicate response recovers the existing matching class and its code', async () => {
  mockClassroomRequest.mockResolvedValueOnce({ ...empty, teacher: true })
    .mockRejectedValueOnce(new ClassroomRequestError('Class already exists.', 'duplicate_class'))
    .mockResolvedValueOnce(opened)
    .mockResolvedValueOnce(opened)

  await openTeacherHome()
  await enterClassDetails()
  await act(async () => button('Create class').click())
  expect(host.querySelector('code')?.textContent).toBe(period.code)
  expect(mockClassroomRequest.mock.calls).toEqual([
    [], ['', { action: 'create-class', course: 'world', name: 'Period 2' }], [], [],
  ])
})

test('a returning teacher goes directly to their classes', async () => {
  mockClassroomRequest.mockResolvedValueOnce(opened)
  await openTeacherHome()
  expect(host.querySelector('h1')?.textContent).toBe('Your classes')
  expect(mockClassroomRequest.mock.calls).toEqual([[]])
})

test('retrying multi-course setup keeps the first class and fetches both join codes together', async () => {
  mockClassroomRequest.mockResolvedValueOnce(empty)
    .mockResolvedValueOnce({ enabled: true })
    .mockResolvedValueOnce({ id: period.id })
    .mockRejectedValueOnce(new ClassroomRequestError('Connection lost.', 'network'))
    .mockResolvedValueOnce({ id: secondPeriod.id })
    .mockResolvedValueOnce({ ...opened, classes: [period, secondPeriod] })

  await openTeacherHome()
  await enterClassDetails([period, secondPeriod])
  await act(async () => button('Create classes').click())
  expect(host.querySelector('[role=alert]')?.textContent).toContain('Connection lost.')
  const retry = [...host.querySelectorAll('button[type=submit]')].find(item => !(item as HTMLButtonElement).disabled) as HTMLButtonElement
  await act(async () => retry.click())
  expect([...host.querySelectorAll('.v2-teacher-onboarding-code code')].map(item => item.textContent))
    .toEqual([period.code, secondPeriod.code])
  expect(mockClassroomRequest.mock.calls).toEqual([
    [], ['', { action: 'enable-teacher' }],
    ['', { action: 'create-class', course: 'world', name: 'Period 2' }],
    ['', { action: 'create-class', course: 'calc-ab', name: 'Period 4' }],
    ['', { action: 'create-class', course: 'calc-ab', name: 'Period 4' }], [],
  ])
})
