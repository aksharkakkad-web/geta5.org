/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { V2ReleaseUpdates } from '@/components/v2/V2ReleaseUpdates'
import { changelogStorageKey, type ChangelogEntry } from '@/utils/changelog'

const recent: ChangelogEntry = {
  id: 'calc-live', date: '2026-12-07', type: 'feature', title: 'AP Calculus AB is here', body: 'Study all eight units.',
}
const previous: ChangelogEntry = {
  id: 'world-update', date: '2026-12-05', type: 'improvement', title: 'Written practice', body: 'Practice more questions.',
}
const updates = [recent, previous]

let host: HTMLElement
let root: Root

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  jest.useFakeTimers()
  jest.setSystemTime(new Date('2026-12-07T18:00:00Z'))
  localStorage.clear()
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true } },
    close: { configurable: true, value(this: HTMLDialogElement) {
      this.open = false
      this.dispatchEvent(new Event('close'))
    } },
  })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  jest.useRealTimers()
})

test('shows unseen notes once using the existing GetA5 acknowledgment and keeps past updates available', () => {
  localStorage.setItem(changelogStorageKey, JSON.stringify(previous.id))
  act(() => root.render(<V2ReleaseUpdates entries={updates} />))
  const dialog = host.querySelector('dialog')!
  expect(dialog.open).toBe(true)
  expect(dialog.textContent).toContain(recent.title)
  expect(dialog.textContent).not.toContain(previous.title)
  act(() => Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Got it')!.click())
  expect(localStorage.getItem(changelogStorageKey)).toBe(JSON.stringify(recent.id))
  expect(dialog.open).toBe(false)
  act(() => root.render(<V2ReleaseUpdates entries={[...updates]} />))
  expect(dialog.open).toBe(false)
  act(() => host.querySelector('button')!.click())
  expect(dialog.open).toBe(true)
  expect(dialog.textContent).toContain(previous.title)
})

test('a V2 browser without a legacy acknowledgment sees the newest recent release only', () => {
  act(() => root.render(<V2ReleaseUpdates entries={updates} />))
  const dialog = host.querySelector('dialog')!
  expect(dialog.open).toBe(true)
  expect(dialog.textContent).toContain(recent.title)
  expect(dialog.textContent).not.toContain(previous.title)
  act(() => dialog.querySelector<HTMLButtonElement>('[aria-label="Close updates"]')!.click())
  expect(localStorage.getItem(changelogStorageKey)).toBe(JSON.stringify(recent.id))
})

test('a new browser does not get a backlog of old announcements', () => {
  jest.setSystemTime(new Date('2026-12-20T18:00:00Z'))
  act(() => root.render(<V2ReleaseUpdates entries={updates} />))
  expect(host.querySelector('dialog')?.open).toBe(false)
  expect(localStorage.getItem(changelogStorageKey)).toBe(JSON.stringify(recent.id))
})
