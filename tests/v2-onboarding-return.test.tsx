/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { V2Onboarding } from '@/components/v2/V2Onboarding'

const mockReplace = jest.fn()
const mockBeginSignIn = jest.fn()
let mockProgress: { ready: boolean; authenticated: boolean; courses: string[] | null }

jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: mockReplace }) }))
jest.mock('next/script', () => () => null)
jest.mock('@/components/v2/V2Provider', () => ({
  useV2: () => ({ ...mockProgress, beginSignIn: mockBeginSignIn }),
}))

beforeEach(() => {
  jest.replaceProperty(process, 'env', { ...process.env, GETA5_V2_WORLD_ROUTES: '1' })
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  mockReplace.mockClear()
  mockBeginSignIn.mockClear()
  mockProgress = { ready: false, authenticated: false, courses: null }
})

afterEach(() => jest.restoreAllMocks())

async function withOnboarding(check: (host: HTMLElement, render: (edit?: boolean, returnTo?: string) => Promise<void>) => Promise<void>) {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const render = async (edit = false, returnTo = '/course?course=world') => {
    await act(async () => root.render(<V2Onboarding edit={edit} returnTo={returnTo} worldOnly />))
  }
  try { await check(host, render) }
  finally {
    await act(async () => root.unmount())
    host.remove()
  }
}

test('onboarding waits for the account and sends a returning student directly to the requested page', async () => {
  await withOnboarding(async (host, render) => {
    await render()
    expect(host.querySelector('.v2-onboarding-dialog')).toBeNull()
    expect(mockReplace).not.toHaveBeenCalled()
    mockProgress = { ready: true, authenticated: true, courses: ['world'] }
    await render()
    expect(host.querySelector('.v2-onboarding-dialog')).toBeNull()
    expect(mockReplace).toHaveBeenCalledWith('/course?course=world')
  })
})

test('new students and returning students explicitly editing courses can still see the picker', async () => {
  await withOnboarding(async (host, render) => {
    mockProgress = { ready: true, authenticated: true, courses: null }
    await render()
    expect(host.querySelector('.v2-onboarding-dialog h1')?.textContent).toBe('Which AP classes are you taking?')
    mockProgress.courses = ['world']
    await render(true)
    expect(host.querySelector('.v2-onboarding-dialog h1')?.textContent).toBe('Manage courses')
    expect(mockReplace).not.toHaveBeenCalled()
  })
})

test('a nested onboarding return goes to the dashboard for a student with saved courses', async () => {
  await withOnboarding(async (_host, render) => {
    mockProgress = { ready: true, authenticated: true, courses: ['world'] }
    await render(false, '/onboarding?returnTo=%2Fdashboard')
    expect(mockReplace).toHaveBeenCalledWith('/dashboard')
  })
})
