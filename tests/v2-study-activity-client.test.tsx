/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useStudyActivity, type StudyClock } from '@/components/v2/useStudyActivity'

let mockPath = '/v2/study/mcq'
jest.mock('next/navigation', () => ({ usePathname: () => mockPath }))

function Tracker({ clock }: { clock?: { current: StudyClock | null } }) {
  useStudyActivity('local-test-account', clock)
  return null
}

const originalFetch = globalThis.fetch
let root: Root
let host: HTMLDivElement

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  mockPath = '/v2/study/mcq'
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  jest.useRealTimers()
  jest.restoreAllMocks()
  globalThis.fetch = originalFetch
})

test('tracks focused study, stops at tab blur, resumes on focus and flushes on navigation', () => {
  jest.useFakeTimers()
  jest.setSystemTime(1_800_000_000_000)
  const send = jest.fn((_input: string, _options: RequestInit) => Promise.resolve({ status: 200, ok: true }))
  globalThis.fetch = send as unknown as typeof fetch
  let focused = true
  jest.spyOn(document, 'hasFocus').mockImplementation(() => focused)
  jest.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  act(() => root.render(<Tracker />))
  const durations = () => send.mock.calls.map(call => {
    const { start, end } = JSON.parse(call[1].body as string)
    return (end - start) / 1000
  })

  act(() => jest.advanceTimersByTime(20_000))
  act(() => jest.advanceTimersByTime(5_000))
  act(() => { focused = false; window.dispatchEvent(new Event('blur')) })
  act(() => jest.advanceTimersByTime(60_000))
  expect(durations()).toEqual([20, 5])

  act(() => { focused = true; window.dispatchEvent(new Event('focus')) })
  act(() => jest.advanceTimersByTime(12_000))
  mockPath = '/v2/dashboard'
  act(() => root.render(<Tracker />))
  act(() => jest.advanceTimersByTime(40_000))
  expect(durations()).toEqual([20, 5, 12])
})

test('pauses an untouched study tab after the reading window', () => {
  jest.useFakeTimers()
  jest.setSystemTime(1_800_000_000_000)
  mockPath = '/v2/study/guide'
  const send = jest.fn((_input: string, _options: RequestInit) => Promise.resolve({ status: 200, ok: true }))
  globalThis.fetch = send as unknown as typeof fetch
  jest.spyOn(document, 'hasFocus').mockReturnValue(true)
  jest.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  act(() => root.render(<Tracker />))

  act(() => jest.advanceTimersByTime(480_000))
  expect(send).toHaveBeenCalledTimes(6)
  act(() => window.dispatchEvent(new KeyboardEvent('keydown')))
  act(() => jest.advanceTimersByTime(20_000))
  expect(send).toHaveBeenCalledTimes(7)
})

test('uses the server offset and starts fresh after the browser suspends', () => {
  jest.useFakeTimers()
  const clientStart = 1_800_000_000_000
  const serverTime = clientStart - 60_000
  jest.setSystemTime(clientStart)
  const send = jest.fn((_input: string, _options: RequestInit) => Promise.resolve({ status: 200, ok: true }))
  globalThis.fetch = send as unknown as typeof fetch
  jest.spyOn(document, 'hasFocus').mockReturnValue(true)
  jest.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const clock = { current: { serverTime, receivedAt: clientStart } }
  act(() => root.render(<Tracker clock={clock} />))

  act(() => jest.setSystemTime(clientStart + 90_000))
  act(() => window.dispatchEvent(new KeyboardEvent('keydown')))
  act(() => jest.advanceTimersByTime(20_000))

  expect(send).toHaveBeenCalledTimes(1)
  expect(JSON.parse(String(send.mock.calls[0][1].body))).toEqual({ start: serverTime + 90_000, end: serverTime + 110_000 })
})
