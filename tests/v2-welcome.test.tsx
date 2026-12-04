/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { V2Welcome } from '@/components/v2/V2Welcome'

const mockReplace = jest.fn()
const mockSaveCourses = jest.fn()
let mockCourses: string[] | null
let reducedMotion: boolean

jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: mockReplace }) }))
jest.mock('next/script', () => () => null)
jest.mock('@/components/v2/V2Provider', () => ({
  useV2: () => ({ ready: true, authenticated: false, courses: mockCourses, saveCourses: mockSaveCourses }),
}))

beforeEach(() => {
  jest.replaceProperty(process, 'env', { ...process.env, GETA5_V2_WORLD_ROUTES: '1' })
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  window.matchMedia = jest.fn(() => ({
    matches: reducedMotion, addEventListener: jest.fn(), removeEventListener: jest.fn(),
  })) as unknown as typeof window.matchMedia
  HTMLImageElement.prototype.decode = jest.fn().mockResolvedValue(undefined)
  mockReplace.mockReset()
  mockSaveCourses.mockReset().mockResolvedValue(undefined)
  mockCourses = null
  reducedMotion = false
  sessionStorage.clear()
  jest.useFakeTimers()
})

afterEach(() => {
  delete window.GetA5WelcomeOllie
  jest.useRealTimers()
  jest.restoreAllMocks()
})

async function withWelcome(check: (host: HTMLElement, rerender: () => Promise<void>) => Promise<void>) {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const rerender = async () => { await act(async () => root.render(<V2Welcome replay={false} />)) }
  try {
    await rerender()
    await check(host, rerender)
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
}

test('the settled welcome stays hidden through the splash and zipline until Ollie lands', async () => {
  let reveal: (() => void) | undefined
  window.GetA5WelcomeOllie = { mount: (_root, callback) => { reveal = callback } }
  await withWelcome(async host => {
    const entry = host.querySelector<HTMLElement>('.v2-entry-body')!
    expect(entry.style.opacity).toBe('0')
    expect(entry.hasAttribute('inert')).toBe(true)
    await act(async () => { jest.advanceTimersByTime(1700) })
    expect(host.querySelector('.v2-splash')).toBeNull()
    expect(entry.style.opacity).toBe('0')
    expect(entry.hasAttribute('inert')).toBe(true)
    expect(reveal).toBeDefined()
    await act(async () => { reveal?.() })
    expect(entry.style.opacity).toBe('')
    expect(entry.hasAttribute('inert')).toBe(false)
  })
})

test('reduced motion shows the original checkbox picker and Continue saves the selected course', async () => {
  reducedMotion = true
  await withWelcome(async (host, rerender) => {
    expect(host.querySelector('.v2-splash')).toBeNull()
    expect(host.querySelectorAll('.v2-picker-unavailable')).toHaveLength(8)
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
