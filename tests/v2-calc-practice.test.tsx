/** @jest-environment jsdom */

import { act, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useStudyDraft, useV2 } from '@/components/v2/V2Provider'
import { CalcPractice } from '@/components/v2/study/CalcPractice'

jest.mock('@/components/v2/V2Provider', () => ({ useStudyDraft: jest.fn(), useV2: jest.fn() }))
jest.mock('@/components/v2/study/CalcMath', () => ({ CalcMath: ({ children }: { children: ReactNode }) => <>{children}</> }))
jest.mock('@/components/v2/study/CalcMathField', () => ({
  CalcMathField: ({ value, onChange, readOnly }: { value: string; onChange: (value: string) => void; readOnly?: boolean }) =>
    <div className="calc-study-math-entry"><input aria-label="Your expression" value={value} readOnly={readOnly}
      onChange={event => onChange(event.currentTarget.value)} /></div>,
}))

const submitAttempt = jest.fn()
const question = { id: 'expression', prompt: 'Find the derivative.', answer: 'Worked answer', response: 'expression' } as const
const notebook = { id: 'notebook', prompt: 'Sketch the graph.', answer: 'Worked sketch', response: 'self-check' } as const
const props = { course: 'calc-ab', topics: '5.4', href: '/study', activities: '/study', version: 'v1' }
let saved: unknown
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  saved = { sessionId: null, index: 0, attempts: {} } // Legacy drafts preserve catalog order.
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  submitAttempt.mockReset().mockResolvedValue({ correct: null, questionTotal: 1 })
  jest.mocked(useV2).mockReturnValue({
    demo: true, ready: true, configured: false, authenticated: true, claimedGuest: false,
    remaining: Infinity, questionTotal: 0, courses: ['calc-ab'], accountError: null, draftCache: new Map(),
    submitAttempt, saveCourses: jest.fn(), beginSignIn: jest.fn(), openSignIn: jest.fn(), enableDemo: jest.fn(),
  })
  jest.mocked(useStudyDraft).mockImplementation(() => {
    const [draft, setDraft] = useState(saved)
    saved = draft
    return { draft, setDraft, ready: true, saveError: null }
  })
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

function button(label: string) {
  const control = [...host.querySelectorAll('button')].find(element => element.textContent === label)
  if (!control) throw new Error(`Could not find ${label}`)
  return control
}

async function click(label: string) {
  await act(async () => button(label).click())
}

async function enter(target: HTMLElement) {
  await act(async () => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
}

async function typeExpression(value: string) {
  const input = host.querySelector<HTMLInputElement>('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  return input
}

const keyedPractice = {
  ...props,
  content: { questions: [question] },
  expressionQuestionIds: [question.id],
  localExpressionKeys: { [question.id]: { variable: 'x', expression: '3x^2' } },
}

function useServerReceipts() {
  jest.mocked(useV2).mockReturnValue({ ...jest.mocked(useV2).getMockImplementation()!(), demo: false })
}

it('requires an explicit self-grade after revealing via Enter, then advances on Enter', async () => {
  await act(async () => root.render(<CalcPractice {...props} content={{ questions: [question, notebook] }} />))
  const expression = host.querySelector<HTMLInputElement>('input')!
  await enter(expression)

  expect(host.textContent).toContain('Worked answer')
  expect(submitAttempt).not.toHaveBeenCalled()
  expect(document.activeElement?.textContent).toBe('Worked solution')
  await enter(document.activeElement as HTMLElement)
  expect(submitAttempt).not.toHaveBeenCalled()
  expect(button('I got it wrong').disabled).toBe(false)
  await click('I got it right')

  expect(submitAttempt).toHaveBeenCalledTimes(1)
  expect(submitAttempt).toHaveBeenCalledWith({
    id: expect.any(String), itemId: question.id, itemVersion: props.version,
    sessionId: expect.any(String), answer: { completed: true, selfGrade: 'right' },
  })
  expect(host.querySelector('[role=status]')?.textContent).toBe('Self-graded as right')
  expect(document.activeElement).toBe(button('Next'))
  await enter(document.activeElement as HTMLElement)

  expect(host.textContent).toContain('Question 2 of 2')
  await click('View worked solution')
  await click('Skip')
  expect(host.textContent).toContain('Self-graded (1 right, 0 wrong)')
  expect(host.textContent).not.toContain('checked answers correct')
  expect(submitAttempt).toHaveBeenCalledTimes(1)
})

it('retries a notebook self-grade with the same attempt ID and choice after resuming', async () => {
  submitAttempt.mockRejectedValueOnce(new Error('network'))
  const content = { questions: [notebook] }
  await act(async () => root.render(<CalcPractice key="first" {...props} content={content} />))
  await click('View worked solution')
  await click('I got it wrong')
  expect(host.querySelector('[role=alert]')?.textContent).toContain('Your self-check wasn’t saved')
  expect(host.querySelector('[role=status]')).toBeNull()
  expect(document.activeElement).toBe(button('Retry saving'))

  await act(async () => root.render(<CalcPractice key="resumed" {...props} content={content} />))
  expect(host.textContent).toContain('Worked sketch')
  await click('Retry saving')
  expect(submitAttempt).toHaveBeenCalledTimes(2)
  expect(submitAttempt.mock.calls[1][0]).toEqual(submitAttempt.mock.calls[0][0])
  expect(submitAttempt.mock.calls[1][0].answer).toEqual({ completed: true, selfGrade: 'wrong' })

  await act(async () => root.render(<CalcPractice key="completed" {...props} content={content} />))
  expect(host.querySelector('[role=status]')?.textContent).toBe('Self-graded as wrong')
  await click('View results')
  expect(submitAttempt).toHaveBeenCalledTimes(2)
  expect(host.textContent).toContain('Self-graded (0 right, 1 wrong)')
})

it('resumes a legacy pending completion without assigning a grade', async () => {
  saved = { sessionId: 'old-session', index: 0, attempts: { [notebook.id]: { id: 'old-attempt', completed: false } } }
  await act(async () => root.render(<CalcPractice {...props} content={{ questions: [notebook] }} />))
  expect(host.textContent).toContain('Worked sketch')
  await click('Retry saving')

  expect(submitAttempt).toHaveBeenCalledWith({
    id: 'old-attempt', itemId: notebook.id, itemVersion: props.version,
    sessionId: 'old-session', answer: { completed: true },
  })
  expect(host.querySelector('[role=status]')?.textContent).toBe('Marked complete')
  await click('View results')
  expect(host.textContent).toContain('1 self-check completed')
  expect(host.textContent).not.toContain('Self-graded')
})

it.each([
  ['wrong', 'Self-graded as wrong', 'Self-graded (0 right, 1 wrong)'],
  [null, 'Marked complete', '1 self-check completed'],
])('shows the canonical self-grade from a replayed receipt (%s)', async (selfGrade, status, summary) => {
  submitAttempt.mockResolvedValueOnce({ correct: null, questionTotal: 1, selfGrade })
  await act(async () => root.render(<CalcPractice {...props} content={{ questions: [question] }} />))
  await click('View worked solution')
  await click('I got it right')
  expect(host.querySelector('[role=status]')?.textContent).toBe(status)
  await click('View results')
  expect(host.textContent).toContain(summary)
})

it('reports self-grades separately from numeric accuracy', async () => {
  const numeric = { id: 'numeric', prompt: 'Find the value.', answer: '4', response: 'numeric' } as const
  saved = {
    sessionId: 'mixed-session', index: 3, attempts: {
      [question.id]: { id: 'expression-attempt', completed: true, selfGrade: 'right' },
      [notebook.id]: { id: 'notebook-attempt', completed: true, selfGrade: 'wrong' },
      [numeric.id]: { id: 'numeric-attempt', answer: ['4'], correct: true },
    },
  }
  await act(async () => root.render(<CalcPractice {...props} content={{ questions: [question, notebook, numeric] }} />))
  expect(host.textContent).toContain('1 out of 1 checked answers correct · Self-graded (1 right, 1 wrong)')
})

it('checks equivalent expressions on Enter in demo and advances on a fresh Enter', async () => {
  submitAttempt.mockResolvedValueOnce({ correct: true, questionTotal: 1 })
  await act(async () => root.render(<CalcPractice {...keyedPractice} />))
  expect(button('Check answer').disabled).toBe(true)
  expect(button('View worked solution').disabled).toBe(false)
  await enter(await typeExpression('x^2+x^2+x^2'))

  expect(submitAttempt).toHaveBeenCalledWith(expect.objectContaining({ answer: { expression: 'x^2+x^2+x^2' }, correct: true }))
  expect(host.querySelector('[role=status]')?.textContent).toBe('Correct')
  expect(document.activeElement?.textContent).toBe('Worked solution')
  await enter(document.activeElement as HTMLElement)
  expect(host.textContent).toContain('1 out of 1 checked answers correct')
})

it('leaves an unsupported response editable and lets the student self-grade', async () => {
  useServerReceipts()
  submitAttempt.mockRejectedValueOnce(Object.assign(new Error('unsupported'), { code: 'expression_not_supported' }))
  await act(async () => root.render(<CalcPractice {...keyedPractice} localExpressionKeys={undefined} />))
  const input = await typeExpression('sin(x)')
  await click('Check answer')

  expect(host.querySelector('[role=alert]')?.textContent).toContain('This expression couldn’t be checked')
  expect(host.querySelector('[role=status]')).toBeNull()
  expect(input.readOnly).toBe(false)
  expect(input.value).toBe('sin(x)')
  await click('View worked solution')
  await click('I got it wrong')
  expect(submitAttempt.mock.calls.map(([entry]) => entry.answer)).toEqual([{ expression: 'sin(x)' }, { completed: true, selfGrade: 'wrong' }])
  expect(submitAttempt.mock.calls[0][0].id).not.toBe(submitAttempt.mock.calls[1][0].id)
  expect(host.querySelector('[role=status]')?.textContent).toBe('Self-graded as wrong')
})

it('retries the same expression after a lost response and shows the saved self-grade', async () => {
  useServerReceipts()
  submitAttempt.mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce({ correct: null, questionTotal: 1, selfGrade: 'right' })
  await act(async () => root.render(<CalcPractice key="first" {...keyedPractice} />))
  await typeExpression('3x^2')
  await click('Check answer')

  await act(async () => root.render(<CalcPractice key="reloaded" {...keyedPractice} />))
  expect(host.querySelector<HTMLInputElement>('input')?.readOnly).toBe(true)
  expect(host.querySelector<HTMLInputElement>('input')?.value).toBe('3x^2')
  await click('Check again')
  expect(submitAttempt.mock.calls[1][0]).toEqual(submitAttempt.mock.calls[0][0])
  expect(host.querySelector('[role=status]')?.textContent).toBe('Self-graded as right')
})

it('shows a saved automatic result when a self-grade replays it', async () => {
  submitAttempt.mockResolvedValueOnce({ correct: false, questionTotal: 1 })
  await act(async () => root.render(<CalcPractice {...keyedPractice} />))
  await click('View worked solution')
  await click('I got it right')
  expect(host.querySelector('[role=status]')?.textContent).toBe('Incorrect')
  await click('View results')
  expect(host.textContent).toContain('0 out of 1 checked answers correct')
})
