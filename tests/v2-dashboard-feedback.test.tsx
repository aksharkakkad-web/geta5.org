/** @jest-environment jsdom */

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { V2DashboardFeedback } from '@/components/v2/V2DashboardFeedback'

test('keeps the report on failure and sends its category and context without URL parameters', async () => {
  const originalFetch = globalThis.fetch
  const fetchMock = jest.fn()
    .mockResolvedValueOnce({ ok: false, status: 500 })
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true }) })
  globalThis.fetch = fetchMock
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  history.replaceState(null, '', '/dashboard?sample=hidden#sample')
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true } },
    close: { configurable: true, value(this: HTMLDialogElement) {
      this.open = false
      this.dispatchEvent(new Event('close'))
    } },
  })
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)

  try {
    act(() => root.render(<V2DashboardFeedback />))
    const trigger = host.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')!
    act(() => trigger.click())
    const dialog = host.querySelector('dialog')!
    expect(dialog.open).toBe(true)
    expect(document.activeElement).toBe(dialog.querySelector('h2'))
    const category = dialog.querySelector('select')!
    act(() => {
      category.value = 'content'
      category.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(dialog.textContent).toContain('Course, topic, or question (optional)')
    const context = dialog.querySelector<HTMLInputElement>('input[name="context"]')!
    const details = dialog.querySelector('textarea')!
    const report = 'The dates in this question seem to disagree.'
    context.value = 'AP World 2.1, question 3'
    details.value = '          '
    const submit = async () => act(async () => {
      dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })

    await submit()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain('at least 10 characters')

    details.value = report
    await submit()
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain('Try again')
    expect(details.value).toBe(report)
    expect(context.value).toBe('AP World 2.1, question 3')
    await submit()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [endpoint, request] = fetchMock.mock.calls[1]
    expect(endpoint).toBe('/api/feedback')
    expect(request.method).toBe('POST')
    expect(JSON.parse(request.body)).toEqual({
      category: 'content',
      message: 'Course, topic, or question: AP World 2.1, question 3\n\n' + report,
      page_url: location.origin + '/dashboard',
    })
    expect(dialog.querySelector('h2')?.textContent).toBe('Feedback sent')
    expect(document.activeElement).toBe(dialog.querySelector('h2'))
    act(() => dialog.querySelector<HTMLButtonElement>('footer button')!.click())
    expect(dialog.open).toBe(false)
    expect(document.activeElement).toBe(trigger)
  } finally {
    act(() => root.unmount())
    host.remove()
    history.replaceState(null, '', '/')
    globalThis.fetch = originalFetch
  }
})
