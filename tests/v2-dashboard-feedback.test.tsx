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
    const contact = dialog.querySelector<HTMLInputElement>('input[name="contact_email"]')!
    expect(contact.labels?.[0].textContent).toContain('Contact email (optional)')
    expect(contact.value).toBe('')
    expect(contact.required).toBe(false)
    contact.value = 'student@example'
    expect(contact.checkValidity()).toBe(false)
    contact.value = 'student@example.test'
    expect(contact.checkValidity()).toBe(true)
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
    expect(contact.value).toBe('student@example.test')
    await submit()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [endpoint, request] = fetchMock.mock.calls[1]
    expect(endpoint).toBe('/api/feedback')
    expect(request.method).toBe('POST')
    expect(JSON.parse(request.body)).toEqual({
      category: 'content',
      message: 'Course, topic, or question: AP World 2.1, question 3\n\n' + report,
      contact_email: 'student@example.test',
      page_url: location.origin + '/dashboard',
    })
    expect(dialog.querySelector('h2')?.textContent).toBe('Feedback sent')
    expect(document.activeElement).toBe(dialog.querySelector('h2'))
    act(() => dialog.querySelector<HTMLButtonElement>('footer button')!.click())
    expect(dialog.open).toBe(false)
    expect(document.activeElement).toBe(trigger)

    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true }) })
    act(() => trigger.click())
    const reopenedContact = dialog.querySelector<HTMLInputElement>('input[name="contact_email"]')!
    expect(reopenedContact.value).toBe('')
    const reopenedCategory = dialog.querySelector('select')!
    act(() => {
      reopenedCategory.value = 'other'
      reopenedCategory.dispatchEvent(new Event('change', { bubbles: true }))
    })
    dialog.querySelector('textarea')!.value = 'Feedback without a reply address.'
    await submit()
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).not.toHaveProperty('contact_email')
    expect(dialog.querySelector('h2')?.textContent).toBe('Feedback sent')
  } finally {
    act(() => root.unmount())
    host.remove()
    history.replaceState(null, '', '/')
    globalThis.fetch = originalFetch
  }
})
