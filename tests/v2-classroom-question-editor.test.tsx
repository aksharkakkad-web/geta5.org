/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import AssignmentBuilder from '@/components/v2/classroom/AssignmentBuilder'
import AssignmentEditor from '@/components/v2/classroom/AssignmentEditor'
import type { AssignmentDraftQuestion, AssignmentQuestion } from '@/lib/v2/classroom-model'

const mockRequest = jest.fn()

function viewQuestion(host: HTMLElement, index: number) {
  const match = host.querySelector<HTMLButtonElement>(`button[aria-label^="View question ${index}:"]`)
  if (!match) throw new Error('Question is missing from the review list')
  return match
}

jest.mock('@/components/v2/study/CalcMath', () => ({
  CalcMath: ({ children }: { children: string }) => children,
  CalcBlocks: () => null,
  CalcFigure: () => null,
}))

jest.mock('@/lib/v2/classroom-client', () => ({
  ...jest.requireActual('@/lib/v2/classroom-client'),
  classroomRequest: (...args: unknown[]) => mockRequest(...args),
}))

const classes = [{ id: 'period-1', name: 'Target period', course: 'world' }]
const bank: AssignmentQuestion[] = ['first', 'second'].map(id => ({
  id, version: 'v1', topic: '1.1', prompt: `Bank ${id} question`, stimulus: 'Shared source material',
  choices: [{ id: 'a', text: 'First choice' }, { id: 'b', text: 'Second choice' }], correctChoiceId: 'a',
}))

type Input = { action: 'preview' | 'publish'; count: number; questionDraft?: AssignmentDraftQuestion[]; version?: string }

function control(host: HTMLElement, label: string) {
  const match = Array.from(host.querySelectorAll('label')).find(item => item.textContent?.trim().startsWith(label))
  if (!match?.control) throw new Error('Control unavailable: ' + label)
  return match.control as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
}

function button(host: HTMLElement, label: string) {
  const match = Array.from(host.querySelectorAll('button')).find(item => (item.getAttribute('aria-label') || item.textContent) === label)
  if (!match) throw new Error('Button unavailable: ' + label)
  return match
}

async function set(control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), 'value')?.set?.call(control, value)
    control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

async function submit(form: HTMLFormElement) {
  await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
}

beforeEach(() => {
  mockRequest.mockReset()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value: function(this: HTMLDialogElement) { this.open = true } },
    close: { configurable: true, value: function(this: HTMLDialogElement) { this.open = false } },
  })
  let preview = 0
  mockRequest.mockImplementation((_url: string, input?: Input) => {
    if (!input) return Promise.resolve({ units: [{ id: 1, title: 'First unit', topics: [{
      id: '1.1', title: 'First topic', counts: { mcq: 2, vocab: 0, saq: 0, leq: 0, dbq: 0 },
    }] }] })
    if (input.action === 'publish') return new Promise(() => {})
    const questions = input.questionDraft?.map(draft => {
      if (draft.kind === 'bank') {
        const item = bank.find(question => question.id === draft.id)!
        return { ...item, ...(draft.edit ? { prompt: draft.edit.prompt } : {}) }
      }
      return { id: `teacher-${draft.id}`, version: 'teacher-v1', topic: draft.topic, prompt: draft.prompt,
        activity: 'leq', stimulus: draft.stimulus ?? null, parts: [{ id: 'response', prompt: draft.prompt }] }
    }) ?? bank.slice(0, input.count)
    return Promise.resolve({ title: 'Topic homework', instructions: '', course: 'world', schedules: [], questions, version: `preview-${++preview}` })
  })
})

async function runBuilder(count: string, run: (host: HTMLElement) => Promise<void>) {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    await act(async () => root.render(<AssignmentBuilder classes={classes} />))
    await set(control(host, 'Title'), 'Topic homework')
    await act(async () => control(host, '1.1 First topic').click())
    await set(control(host, 'MCQs'), count)
    await act(async () => control(host, 'Target period').click())
    await submit(host.querySelector('form')!)
    await run(host)
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
}

function lastInput(): Input {
  return mockRequest.mock.calls.at(-1)?.[1]
}

test('new assignment opens with the chosen class and course selected', async () => {
  jest.useFakeTimers({ now: new Date(2026, 2, 6, 23, 45) })
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    const calc = { id: 'period-2', name: 'Calculus period', course: 'calc-ab' }
    await act(async () => root.render(<AssignmentBuilder classes={[...classes, calc]} periodId={calc.id} />))
    expect(control(host, 'Course').value).toBe(calc.course)
    expect((control(host, 'Calculus period') as HTMLInputElement).checked).toBe(true)
    expect(host.querySelectorAll('input[type="datetime-local"]')).toHaveLength(2)
    expect(control(host, 'Visible from').value).toBe('2026-03-06T23:45')
    expect(control(host, 'Due').value).toBe('2026-03-09T23:59')
    expect(host.querySelector('a')?.href).toContain('period=period-2')
    expect(mockRequest).toHaveBeenCalledWith('?view=catalog&course=calc-ab')
  } finally {
    jest.useRealTimers()
    await act(async () => root.unmount())
    host.remove()
  }
})

test('editing an assignment preserves a saved early To do time without showing the field', async () => {
  const settings = {
    id: 'release-1', className: 'Target period', title: 'Topic homework', instructions: '',
    releaseAt: '2026-12-09T14:00:00Z', dueAt: '2026-12-16T14:00:00Z',
    dashboardFrom: '2026-12-10T14:00:00Z', assignmentRevision: 1, releaseRevision: 1, canEditRelease: true, history: [],
  }
  mockRequest.mockResolvedValue(settings)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    await act(async () => root.render(<AssignmentEditor id={settings.id} />))
    expect(host.querySelectorAll('input[type="datetime-local"]')).toHaveLength(2)
    await submit(host.querySelector('form')!)
    expect(mockRequest).toHaveBeenLastCalledWith('', expect.objectContaining({
      action: 'edit-assignment', dashboardFrom: '2026-12-10T14:00:00.000Z',
    }))
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
})

test('workload appears after selecting material and counts overlapping vocab only once', async () => {
  mockRequest.mockResolvedValueOnce({ units: [{ id: 1, title: 'First unit', topics: [
    { id: '1.1', title: 'First topic', counts: { mcq: 2, vocab: 2, saq: 0, dbq: 0, leq: 0 }, sharedVocabIds: ['shared'] },
    { id: '1.2', title: 'Second topic', counts: { mcq: 2, vocab: 2, saq: 0, dbq: 0, leq: 0 }, sharedVocabIds: ['shared'] },
    { id: '1.0', title: 'Released writing', counts: { mcq: 0, vocab: 0, saq: 0, dbq: 1, leq: 0 } },
  ] }] })
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    await act(async () => root.render(<AssignmentBuilder classes={classes} />))
    expect(host.textContent).toContain('Select a unit or topic under Material')
    expect(host.textContent).not.toContain('0 available')
    const unit = control(host, 'Unit 1 · First unit') as HTMLInputElement
    await act(async () => unit.click())
    expect((control(host, 'Vocab terms') as HTMLInputElement).max).toBe('3')
    expect((control(host, 'DBQs') as HTMLInputElement).max).toBe('1')
    await set(control(host, 'Vocab terms'), '3')
    await act(async () => control(host, '1.2 Second topic').click())
    expect(unit.indeterminate).toBe(true)
    expect(control(host, 'Vocab terms').value).toBe('2')
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
})

test('assignment review publishes the exact restaged list after editing and removing bank questions', async () => {
  await runBuilder('2', async host => {
    await act(async () => viewQuestion(host, 1).click())
    expect(host.querySelector('dialog[open]')?.textContent).toContain('Shared source material')
    expect(host.querySelector('dialog[open]')?.textContent).toContain('Correct answer')
    await act(async () => button(host, 'Edit question 1').click())
    const dialog = host.querySelector<HTMLDialogElement>('dialog[open]')!
    await set(control(dialog, 'Question prompt'), 'Teacher revised question')
    await submit(dialog.querySelector('form')!)
    expect(lastInput().questionDraft).toEqual([
      { kind: 'bank', id: 'first', version: 'v1', edit: { prompt: 'Teacher revised question', choices: ['First choice', 'Second choice'], correctIndex: 0 } },
      { kind: 'bank', id: 'second', version: 'v1' },
    ])
    expect(viewQuestion(host, 1).textContent).toContain('Teacher revised question')
    await act(async () => button(host, 'Preview as student').click())
    expect(host.querySelector('dialog[open]')?.textContent).toContain('Shared source material')
    expect(host.querySelector('dialog[open]')?.textContent).not.toContain('Correct answer')
    await act(async () => button(host, 'Back to review').click())

    await act(async () => button(host, 'Remove question 2').click())
    expect(host.querySelectorAll('.v2-assignment-rows li')).toHaveLength(1)
    const finalDraft = lastInput().questionDraft
    await act(async () => button(host, 'Edit assignment details').click())
    await set(control(host, 'Instructions'), 'Please answer before class.')
    await submit(host.querySelector('form')!)
    expect(lastInput().questionDraft).toEqual(finalDraft)
    await act(async () => button(host, 'Publish assignment').click())
    expect(lastInput()).toMatchObject({ action: 'publish', questionDraft: finalDraft, version: 'preview-4' })
  })
})

test('custom-only drafts can add a written question and disable publish when the last item is removed', async () => {
  await runBuilder('0', async host => {
    expect(lastInput()).toMatchObject({ action: 'preview', questionDraft: [] })
    expect(button(host, 'Publish assignment').disabled).toBe(true)
    await act(async () => button(host, 'Add questions').click())
    const importOption = host.querySelectorAll<HTMLButtonElement>('.v2-question-start-option')[1]
    await act(async () => importOption.click())
    await act(async () => button(host, 'Type a question instead').click())
    const dialog = host.querySelector<HTMLDialogElement>('dialog[open]')!
    await set(control(dialog, 'Question type'), 'written')
    await set(control(dialog, 'Question prompt'), 'Explain a change using the passage.')
    await set(control(dialog, 'Passage'), 'Teacher source')
    await submit(dialog.querySelector('form')!)
    expect(lastInput().questionDraft).toEqual([{ kind: 'custom', id: expect.any(String), topic: '1.1', prompt: 'Explain a change using the passage.', stimulus: 'Teacher source' }])
    await act(async () => button(host, 'Preview as student').click())
    const previewQuestion = host.querySelector('dialog[open]')
    expect(previewQuestion?.textContent).toContain('Teacher source')
    expect(previewQuestion?.querySelector('textarea')).toBeTruthy()
    await act(async () => button(host, 'Back to review').click())
    expect(button(host, 'Publish assignment').disabled).toBe(false)
    await act(async () => button(host, 'Remove question 1').click())
    expect(lastInput().questionDraft).toEqual([])
    expect(button(host, 'Publish assignment').disabled).toBe(true)
  })
})

test('imports reviewed PDF questions into the real draft and requires missing answer keys', async () => {
  await runBuilder('1', async host => {
    await act(async () => button(host, 'Add questions').click())
    const options = host.querySelectorAll<HTMLButtonElement>('.v2-question-start-option')
    expect(options).toHaveLength(2)
    await act(async () => options[1].click())
    const worksheet = {
      version: 'geta5-worksheet-v1',
      title: 'Worksheet',
      notes: [],
      questions: [
        { type: 'mcq', prompt: 'Which claim follows from the reading?', stimulus: 'A classroom reading', choices: ['Claim A', 'Claim B'], answer: null },
        { type: 'frq', prompt: 'Explain a change using the passage.', stimulus: 'Another excerpt' },
      ],
    }
    await set(control(host, 'Paste the reply'), JSON.stringify(worksheet))
    await act(async () => button(host, 'Preview questions').click())
    expect(button(host, 'Add 2 questions to draft').disabled).toBe(true)
    await set(control(host, 'Answer key for question 1'), 'B')
    await act(async () => button(host, 'Add 2 questions to draft').click())
    expect(lastInput().questionDraft).toEqual([
      { kind: 'bank', id: 'first', version: 'v1' },
      { kind: 'custom', id: expect.any(String), topic: '1.1', prompt: worksheet.questions[0].prompt,
        stimulus: 'A classroom reading', choices: ['Claim A', 'Claim B'], correctIndex: 1 },
      { kind: 'custom', id: expect.any(String), topic: '1.1', prompt: worksheet.questions[1].prompt, stimulus: 'Another excerpt' },
    ])
  })
})
