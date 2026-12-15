/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import ClassroomWorkspace from '@/components/v2/classroom/ClassroomWorkspace'
import { ClassroomRequestError } from '@/lib/v2/classroom-client'
import type { ClassroomSnapshot } from '@/lib/v2/classroom-model'

const mockClassroomRequest = jest.fn()
const mockGoogleSignIn = jest.fn()
const mockEmailAuth = jest.fn()
let mockAuthenticated: boolean

jest.mock('@/components/v2/v2-account-client', () => ({
  ...jest.requireActual('@/components/v2/v2-account-client'),
  authenticateV2WithEmail: (...args: unknown[]) => mockEmailAuth(...args),
  startV2GoogleSignIn: (...args: unknown[]) => mockGoogleSignIn(...args),
}))

jest.mock('@/components/v2/study/CalcMath', () => ({
  CalcMath: ({ children }: { children: string }) => children,
  CalcBlocks: () => null,
  CalcFigure: () => null,
}))

jest.mock('@/components/v2/V2Provider', () => ({
  useV2: () => ({ ready: true, configured: true, authenticated: mockAuthenticated }),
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
  mockGoogleSignIn.mockReset().mockResolvedValue(undefined)
  mockEmailAuth.mockReset().mockResolvedValue('confirmation')
  mockAuthenticated = true
  localStorage.clear()
  jest.replaceProperty(process, 'env', { ...process.env, GETA5_V2_CALC_AB_ROUTES: '0' })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  jest.restoreAllMocks()
})

function button(name: string) {
  return [...host.querySelectorAll('button')].find(element => element.textContent === name)!
}

async function openTeacherHome(setup?: string) {
  await act(async () => root.render(<ClassroomWorkspace teacherView join={false} builder={false} setup={setup} />))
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
  expect([...host.querySelectorAll<HTMLInputElement>('input[name=course]:enabled')].map(input => input.value)).toEqual(['world'])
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
  process.env.GETA5_V2_CALC_AB_ROUTES = '1'
  mockClassroomRequest.mockResolvedValueOnce(empty)
    .mockResolvedValueOnce({ enabled: true })
    .mockResolvedValueOnce({ id: period.id })
    .mockRejectedValueOnce(new ClassroomRequestError('Connection lost.', 'network'))
    .mockResolvedValueOnce({ id: secondPeriod.id })
    .mockResolvedValueOnce({ ...opened, classes: [period, secondPeriod] })

  await openTeacherHome()
  expect([...host.querySelectorAll<HTMLInputElement>('input[name=course]:enabled')].map(input => input.value)).toEqual(['calc-ab', 'world'])
  const unavailable = [...host.querySelectorAll<HTMLInputElement>('input[name=course]:disabled')]
  expect(unavailable.map(input => input.value)).toEqual(['gov', 'apush', 'psych', 'chem', 'calc-bc', 'precalc', 'csp'])
  expect(unavailable.find(input => input.value === 'apush')?.labels?.[0].textContent).toContain('Coming soon')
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

test('signed-out teachers name their classes first and resume creation after signing in', async () => {
  mockAuthenticated = false
  await openTeacherHome()
  await enterClassDetails()
  await act(async () => button('Continue').click())
  expect(host.querySelector('h1')?.textContent).toBe('Create an account')
  expect(host.textContent).toContain('You can use your school email here.')
  expect(host.querySelector('input[type=email]')).toBeTruthy()
  expect(button('Create account')).toBeDefined()
  expect(mockClassroomRequest).not.toHaveBeenCalled()

  await act(async () => host.querySelector<HTMLButtonElement>('.v2-google-sign-in')!.click())
  const returnTo = new URL(mockGoogleSignIn.mock.calls[0][0], window.location.origin)
  const setup = returnTo.searchParams.get('setup')
  expect(returnTo.searchParams.get('teacher')).toBe('1')
  expect(returnTo.href).not.toContain('Period')
  expect(setup).toBeTruthy()
  expect(mockClassroomRequest).not.toHaveBeenCalled()

  await act(async () => root.unmount())
  root = createRoot(host)
  mockAuthenticated = true
  mockClassroomRequest.mockResolvedValueOnce(empty)
    .mockResolvedValueOnce({ enabled: true })
    .mockResolvedValueOnce({ id: period.id })
    .mockResolvedValueOnce(opened)
  await openTeacherHome(setup!)
  expect(host.querySelector('h1')?.textContent).toBe('Share your join code')
  expect(host.querySelector('code')?.textContent).toBe(period.code)
  expect(mockClassroomRequest).toHaveBeenCalledWith('', { action: 'create-class', course: 'world', name: 'Period 2' })

  await act(async () => root.unmount())
  root = createRoot(host)
  mockClassroomRequest.mockResolvedValueOnce(opened)
  const created = mockClassroomRequest.mock.calls.filter(([, body]) => body?.action === 'create-class').length
  await openTeacherHome(setup!)
  expect(host.querySelector('h1')?.textContent).toBe('Your classes')
  expect(mockClassroomRequest.mock.calls.filter(([, body]) => body?.action === 'create-class')).toHaveLength(created)
})

test('submits email signup from the setup card and offers email sign-in for returning accounts', async () => {
  mockAuthenticated = false
  await openTeacherHome()
  await enterClassDetails()
  await act(async () => button('Continue').click())
  const form = host.querySelector<HTMLFormElement>('.v2-teacher-account-form')!
  const email = form.elements.namedItem('email') as HTMLInputElement
  const password = form.elements.namedItem('password') as HTMLInputElement
  email.value = 'teacher@example.test'
  password.value = 'local-test-password'
  await act(async () => form.requestSubmit())
  expect(mockEmailAuth).toHaveBeenCalledWith('signup', email.value, password.value, expect.stringContaining('setup='))
  expect(host.querySelector('[role=status]')?.textContent).toContain('Check your inbox')
  expect(mockClassroomRequest).not.toHaveBeenCalled()

  await act(async () => button('Sign in').click())
  expect(host.querySelector('h1')?.textContent).toBe('Sign in')
  expect(form.querySelector('input[type=email]')).toBe(email)
  const loginPassword = form.elements.namedItem('password') as HTMLInputElement
  expect(loginPassword.value).toBe('')
  loginPassword.value = 'local-test-password'
  mockEmailAuth.mockResolvedValueOnce('invalid-credentials')
  await act(async () => form.requestSubmit())
  expect(mockEmailAuth).toHaveBeenLastCalledWith('login', email.value, loginPassword.value, expect.stringContaining('setup='))
  expect(host.querySelector('[role=alert]')?.textContent).toContain('Check your email and password')
})
