/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { V2AuthGate, V2Provider } from '@/components/v2/V2Provider'

const mockGoogle = jest.fn()
jest.mock('@/lib/supabase-browser', () => ({
  createClient: () => ({ auth: { signInWithOAuth: mockGoogle } }),
}))
jest.mock('next/navigation', () => ({
  usePathname: () => '/study/guide',
  useRouter: () => ({ replace: jest.fn() }),
}))

const destination = '/study/guide?course=world&topics=1.1&topic=1.1#overview'
const guestReturn = 'geta5-v2-guest-return'
const originalLaunchRoutes = process.env.GETA5_V2_WORLD_ROUTES
const originalFetch = globalThis.fetch

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true } },
    close: { configurable: true, value(this: HTMLDialogElement) {
      this.open = false
      this.dispatchEvent(new Event('close'))
    } },
  })
})

beforeEach(() => {
  process.env.GETA5_V2_WORLD_ROUTES = '1'
  globalThis.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ configured: true, authenticated: false, questionTotal: null, courses: null, guestRemaining: 2 }),
  })) as unknown as typeof fetch
  localStorage.setItem('geta5-v2-guest-courses', '["world"]')
  sessionStorage.setItem(guestReturn, '/study/mcq?course=world&topics=1.1')
  mockGoogle.mockReset()
})

afterEach(() => {
  if (originalLaunchRoutes === undefined) delete process.env.GETA5_V2_WORLD_ROUTES
  else process.env.GETA5_V2_WORLD_ROUTES = originalLaunchRoutes
  globalThis.fetch = originalFetch
  localStorage.clear()
  sessionStorage.clear()
})

async function checkDialog(run: (view: { host: HTMLElement; trigger: HTMLButtonElement; dialog: HTMLDialogElement }) => Promise<void>,
  { configured = true, demoAllowed = false, href = destination } = {}) {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  try {
    await act(async () => root.render(<V2Provider configured={configured} demoAllowed={demoAllowed}>
      <V2AuthGate href={href} />
    </V2Provider>))
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!
    await act(async () => trigger.click())
    const dialog = host.querySelector<HTMLDialogElement>('dialog[open]')!
    await run({ host, trigger, dialog })
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
}

function action(dialog: HTMLDialogElement, label: string) {
  const button = Array.from(dialog.querySelectorAll('button')).find(candidate => candidate.textContent === label)
  if (!button) throw new Error('Missing dialog action ' + label)
  return button
}

test('opening and dismissing the guide sign-in prompt keeps the current page, focus, and previous return target', async () => {
  await checkDialog(async ({ host, trigger, dialog }) => {
    const place = window.location.href
    expect(document.activeElement).toBe(action(dialog, 'Sign in with Google'))
    expect(document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent).toContain('study guide')
    expect(mockGoogle).not.toHaveBeenCalled()
    await act(async () => action(dialog, 'Keep browsing').click())
    expect(host.querySelector('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    expect(window.location.href).toBe(place)
    expect(sessionStorage.getItem(guestReturn)).toBe('/study/mcq?course=world&topics=1.1')
  })
})

test('Google runs once after an explicit action, saves the destination, and offers email after a provider error', async () => {
  let cancelGoogle!: (result: { error: Error }) => void
  mockGoogle.mockReturnValue(new Promise(resolve => { cancelGoogle = resolve }))
  await checkDialog(async ({ dialog }) => {
    const google = action(dialog, 'Sign in with Google')
    await act(async () => google.click())
    await act(async () => google.click())
    expect(mockGoogle).toHaveBeenCalledTimes(1)
    const callback = new URL(mockGoogle.mock.calls[0][0].options.redirectTo)
    expect(callback.origin).toBe(window.location.origin)
    expect(callback.pathname).toBe('/v2/account/callback')
    expect(callback.searchParams.get('returnTo')).toBe(destination)
    expect(mockGoogle.mock.calls[0][0].provider).toBe('google')
    expect(mockGoogle.mock.calls[0][0].options.queryParams).toEqual({ prompt: 'select_account' })
    expect(sessionStorage.getItem(guestReturn)).toBe(destination)
    expect(action(dialog, 'Log in with email').disabled).toBe(true)
    expect(action(dialog, 'Create an account').disabled).toBe(true)
    await act(async () => cancelGoogle({ error: new Error('Provider unavailable') }))
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain('Try again or use email.')
    const emailButton = action(dialog, 'Log in with email')
    expect(emailButton.disabled).toBe(false)
    expect(action(dialog, 'Create an account').disabled).toBe(false)
    expect(document.getElementById(emailButton.getAttribute('aria-describedby')!)?.textContent).toContain('use your school email')
  })
})

test('the local demo shows an explicitly local account action and never offers Google', async () => {
  await checkDialog(async ({ dialog }) => {
    const demo = action(dialog, 'Use local test account')
    expect(document.activeElement).toBe(demo)
    expect(dialog.textContent).toContain('Your work stays in this browser.')
    expect(dialog.textContent).not.toContain('Google')
    expect(mockGoogle).not.toHaveBeenCalled()
  }, { configured: false, demoAllowed: true })
})
