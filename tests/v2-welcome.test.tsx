/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { V2Welcome } from '@/components/v2/V2Welcome'

const mockReplace = jest.fn()
const mockSaveCourses = jest.fn()
const mockScriptLoaded = jest.fn()
let mockCourses: string[] | null
let mockReady: boolean
let reducedMotion: boolean

jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: mockReplace }) }))
jest.mock('next/script', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react')
  return function MockScript({ src, onReady }: { src: string; onReady?: () => void }) {
    useEffect(() => {
      mockScriptLoaded(src)
      onReady?.()
    }, [src])
    return null
  }
})
jest.mock('@/components/v2/V2Provider', () => ({
  useV2: () => ({ ready: mockReady, authenticated: false, courses: mockCourses, saveCourses: mockSaveCourses }),
}))

beforeEach(() => {
  jest.replaceProperty(process, 'env', {
    ...process.env, GETA5_V2_WORLD_ROUTES: '1', GETA5_V2_CALC_AB_ROUTES: '0', GETA5_V2_HISTORY_COURSES_ROUTES: '0',
  })
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  window.matchMedia = jest.fn(() => ({
    matches: reducedMotion, addEventListener: jest.fn(), removeEventListener: jest.fn(),
  })) as unknown as typeof window.matchMedia
  mockReplace.mockReset()
  mockSaveCourses.mockReset().mockResolvedValue(undefined)
  mockScriptLoaded.mockReset()
  mockCourses = null
  mockReady = true
  reducedMotion = false
  sessionStorage.clear()
})

afterEach(() => {
  delete window.GetA5WelcomeOllie
  delete window.GetA5Zipline
  jest.restoreAllMocks()
})

async function withWelcome(check: (host: HTMLElement, rerender: () => Promise<void>) => Promise<void>) {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const rerender = async () => { await act(async () => root.render(<V2Welcome />)) }
  try {
    await rerender()
    await check(host, rerender)
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
}

test('the homepage shows the course picker immediately without waiting for an intro', async () => {
  await withWelcome(async host => {
    const entry = host.querySelector<HTMLElement>('.v2-entry-body')!
    expect(host.querySelector('.v2-splash')).toBeNull()
    expect(entry.style.opacity).toBe('')
    expect(entry.hasAttribute('inert')).toBe(false)
    expect(host.querySelector('h1')?.textContent).toBe('What are you studying?')
  })
})

test('the first welcome plays the zipline without blocking course selection and cleans up on leave', async () => {
  const cancel = jest.fn()
  const start = jest.fn((_ollie: HTMLElement, _view: HTMLElement) => ({ cancel }))
  const mount = jest.fn()
  window.GetA5Zipline = { start }
  window.GetA5WelcomeOllie = { mount }

  await withWelcome(async host => {
    const view = host.querySelector('.entry-view')!
    const ollie = view.querySelector('[data-welcome-ollie]')
    expect(start).toHaveBeenCalledTimes(1)
    expect(start.mock.calls[0].slice(0, 2)).toEqual([ollie, view])
    expect(view.classList.contains('is-entering')).toBe(true)
    expect(mount).toHaveBeenCalledWith(view, undefined, false)
    expect(view.querySelector('input[type="checkbox"]')?.matches(':enabled')).toBe(true)
  })
  expect(cancel).toHaveBeenCalledTimes(1)
  await withWelcome(async () => {
    expect(start).toHaveBeenCalledTimes(1)
  })
})

test('a returning student never sees the welcome picker while saved courses load', async () => {
  mockReady = false
  await withWelcome(async (host, rerender) => {
    expect(host.querySelector('.v2-welcome-form')).toBeNull()
    expect(mockReplace).not.toHaveBeenCalled()
    mockCourses = ['world']
    mockReady = true
    await rerender()
    expect(host.querySelector('.v2-welcome-form')).toBeNull()
    expect(mockReplace).toHaveBeenCalledWith('/dashboard')
    expect(mockScriptLoaded).not.toHaveBeenCalled()
  })
})

test('reduced motion shows the original checkbox picker and Continue saves the selected course', async () => {
  reducedMotion = true
  await withWelcome(async (host, rerender) => {
    expect(host.querySelector('.v2-splash')).toBeNull()
    expect(mockScriptLoaded.mock.calls.flat().some(src => src.includes('zipline-entry'))).toBe(false)
    const unavailable = [...host.querySelectorAll<HTMLButtonElement>('.v2-picker-unavailable')]
    expect(unavailable).toHaveLength(9)
    const apush = unavailable.find(option => option.firstElementChild?.textContent === 'AP U.S. History')
    expect(apush?.getAttribute('aria-disabled')).toBe('true')
    expect(apush?.lastElementChild?.textContent).toBe('Coming soon')
    const upcoming = host.querySelector<HTMLButtonElement>('.v2-picker-unavailable')!
    expect(upcoming.getAttribute('aria-disabled')).toBe('true')
    expect(host.querySelector('a[href="/onboarding"], a[href="/courses"]')).toBeNull()
    const course = host.querySelector<HTMLInputElement>('.v2-picker-options input[type="checkbox"]')!
    const continueButton = host.querySelector<HTMLButtonElement>('.v2-welcome-continue button')!
    expect(course.labels?.[0].textContent).toBe('AP World History: Modern')
    expect(continueButton.disabled).toBe(true)
    await act(async () => upcoming.click())
    expect(course.checked).toBe(false)
    expect(continueButton.disabled).toBe(true)
    await act(async () => course.click())
    expect(continueButton.disabled).toBe(false)
    expect(mockSaveCourses).not.toHaveBeenCalled()
    await act(async () => continueButton.click())
    expect(mockSaveCourses).toHaveBeenCalledWith(['world'])
    mockCourses = ['world']
    await rerender()
    expect(mockReplace).toHaveBeenCalledWith('/dashboard')
  })
})
