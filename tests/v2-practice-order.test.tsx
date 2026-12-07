/** @jest-environment jsdom */

import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { restorePracticeQuestions, shufflePracticeQuestions, usePracticeQuestions } from '@/components/v2/study/practice-order'
import { scramble } from '@/utils/scramble'

jest.mock('@/utils/scramble', () => ({ scramble: jest.fn() }))

const bank = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]

it('keeps the position in a legacy draft and ignores invalid saved IDs', () => {
  expect(restorePracticeQuestions(bank)).toBe(bank)
  expect(restorePracticeQuestions(bank, ['c', 'deleted', 'c', 'a']).map(question => question.id)).toEqual(['c', 'a', 'b'])
})

it('shuffles once after a new draft loads and reuses that order on resume', async () => {
  type Draft = { questionOrder?: string[] | null; index: number }
  let saved: Draft = { questionOrder: null, index: 0 }
  const shuffle = jest.mocked(scramble).mockReturnValue(['b', 'c', 'a'])
  const host = document.createElement('div')
  const root = createRoot(host)
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

  function Session({ ready }: { ready: boolean }) {
    const [draft, setDraft] = useState(saved)
    const questions = usePracticeQuestions(bank, { draft, setDraft, ready })
    saved = draft
    return <p>{questions[draft.index].id}</p>
  }

  try {
    await act(async () => root.render(<Session ready={false} />))
    expect(saved.questionOrder).toBeNull()
    expect(shuffle).not.toHaveBeenCalled()

    await act(async () => root.render(<Session ready />))
    expect(saved.questionOrder).toEqual(['b', 'c', 'a'])
    expect(host.textContent).toBe('b')

    saved = { ...saved, index: 1 }
    shuffle.mockClear()
    await act(async () => root.render(<Session key="resume" ready />))
    expect(host.textContent).toBe('c')
    expect(shuffle).not.toHaveBeenCalled()

    shuffle.mockReturnValue(['a', 'b', 'c'])
    expect(shufflePracticeQuestions(bank)).toEqual(['a', 'b', 'c'])
    expect(saved.questionOrder).toEqual(['b', 'c', 'a'])
  } finally {
    await act(async () => root.unmount())
    shuffle.mockReset()
  }
})
