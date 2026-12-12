/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { V2Account } from '@/components/v2/V2Account'

const mockSignIn = jest.fn()
const mockSignUp = jest.fn()

jest.mock('@/lib/supabase-browser', () => ({
  createClient: () => ({ auth: { signInWithPassword: mockSignIn, signUp: mockSignUp } }),
}))
jest.mock('@/components/v2/V2Provider', () => ({
  useV2: () => ({ ready: true, configured: true, authenticated: false, demo: false }),
}))
jest.mock('@/components/v2/V2Chrome', () => ({ V2Backdrop: () => null, V2Header: () => null }))

async function renderAccount(run: (host: HTMLDivElement) => Promise<void>, mode?: string, reduced = false) {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: reduced, addEventListener: jest.fn(), removeEventListener: jest.fn() }),
  })
  await act(async () => root.render(<V2Account mode={mode} returnTo="/v2" hasRecovery={false} demoAllowed={false} />))
  try {
    await run(host)
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
}

async function submit(host: HTMLDivElement) {
  await act(async () => {
    host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
}

test('credential rejection links a repeatable shake to the same field while rate limits stay a form error', async () => {
  await renderAccount(async host => {
    const password = host.querySelector<HTMLInputElement>('#v2-account-password')!
    const reveal = host.querySelector<HTMLButtonElement>('[aria-label="Show password"]')!
    await act(async () => { reveal.click() })
    expect(host.querySelector('#v2-account-password')).toBe(password)
    expect(password.type).toBe('text')
    await act(async () => { reveal.click() })
    expect(password.type).toBe('password')

    mockSignIn.mockResolvedValue({ error: { code: 'invalid_credentials', status: 400 } })
    await submit(host)
    expect(password.classList.contains('v2-invalid-shake')).toBe(true)
    expect(password.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(password.getAttribute('aria-describedby')!)?.textContent).toContain('Check your email and password')
    password.dispatchEvent(new Event('animationend'))
    expect(password.classList.contains('v2-invalid-shake')).toBe(false)
    await submit(host)
    expect(password.classList.contains('v2-invalid-shake')).toBe(true)

    mockSignIn.mockResolvedValue({ error: { code: 'over_request_rate_limit', status: 429 } })
    await submit(host)
    expect(password.hasAttribute('aria-invalid')).toBe(false)
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Too many attempts')
  })
})

test('reduced motion keeps the field error and pending email verification has its own confirmation', async () => {
  await renderAccount(async host => {
    mockSignIn.mockResolvedValue({ error: { code: 'invalid_credentials', status: 400 } })
    await submit(host)
    expect(host.querySelector('input[aria-invalid=true]')).not.toBeNull()
    expect(host.querySelector('.v2-invalid-shake')).toBeNull()
  }, undefined, true)

  await renderAccount(async host => {
    mockSignUp.mockResolvedValue({ data: { session: null, user: { identities: [{ provider: 'email' }] } }, error: null })
    await submit(host)
    const action = host.querySelector('form button.g5-button--primary')
    expect(action?.querySelector('svg.v2-confirmed-mark')).not.toBeNull()
    expect(action?.textContent).toBe('Request received')
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Check your inbox for a link to confirm your email')
    expect(host.querySelector('a[href*="mode=login"]')).not.toBeNull()
    expect(host.querySelector('a[href*="mode=forgot"]')).not.toBeNull()
    expect(new URL(mockSignUp.mock.calls[0][0].options.emailRedirectTo).searchParams.get('mode')).toBe('confirm')
  }, 'signup')
})

test.each([
  ['user_already_exists', { data: { session: null, user: null }, error: { code: 'user_already_exists' } }],
  ['email_exists', { data: { session: null, user: null }, error: { code: 'email_exists' } }],
  ['a user without identities', { data: { session: null, user: { identities: [] } }, error: null }],
])('account creation directs the student to log in after %s', async (_case, signupResult) => {
  await renderAccount(async host => {
    expect(host.querySelector('h1')?.textContent).toBe('Create an account')
    expect(host.querySelector('input[type="email"]')?.getAttribute('aria-describedby')).toBe('v2-account-email-help')
    expect(host.querySelector('#v2-account-email-help')?.textContent).toContain('enter your school email below')
    mockSignUp.mockResolvedValue(signupResult)
    await submit(host)
    expect(host.querySelector('[role="status"]')).toBeNull()
    expect(host.querySelector('form button.g5-button--primary')?.textContent).toBe('Create an account')
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('This email may already have an account. Try logging in or resetting your password.')
    expect(host.querySelector('a[href*="mode=login"]')?.textContent).toBe('Log in instead')
    expect(host.querySelector('a[href*="mode=forgot"]')).not.toBeNull()

    mockSignUp.mockResolvedValue({ data: { session: null }, error: { code: 'unexpected_failure' } })
    await submit(host)
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Could not create the account')
  }, 'signup')
})

test('the login page offers account creation with the same return destination', async () => {
  await renderAccount(async host => {
    expect(host.querySelector('h1')?.textContent).toBe('Log in')
    const create = host.querySelector<HTMLAnchorElement>('a[href*="mode=signup"]')!
    expect(create.textContent).toBe('Create an account')
    expect(new URL(create.href).searchParams.get('returnTo')).toBe('/v2')
  }, 'login')
})
