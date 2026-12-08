/** @jest-environment jsdom */

import { renderToStaticMarkup } from 'react-dom/server'
import { McqStudy } from '@/components/v2/study/McqStudy'
import { StudyCompletion } from '@/components/v2/study/StudyShared'
import type { McqContent } from '@/lib/v2/study-types'

const mockDraft = {
  sessionId: null, index: 0, choices: {}, checked: {} as Record<string, boolean>,
  attemptIds: {}, finished: true,
}

jest.mock('@/components/v2/V2Provider', () => ({
  useStudyDraft: () => ({ draft: mockDraft, ready: true }),
  useV2: () => ({ authenticated: true, remaining: 3 }),
}))
jest.mock('@/components/v2/study/CalcMath', () => ({}))

const content: McqContent = {
  questions: ['first', 'second'].map(id => ({
    id, question: 'Prompt ' + id,
    choices: [{ id: 'A', text: 'Answer', explanation: 'Explanation', is_correct: true }],
  })),
}
const activities = '/v2/activities?course=world&topics=1.1%2C1.2'
const milestone = {
  topic: '1.1',
  next: {
    topic: '1.2', title: 'Developments in Dar al-Islam',
    href: '/v2/study/mcq?course=world&topics=1.1%2C1.2&topic=1.2',
  },
}

function resultsWith(checked: Record<string, boolean>) {
  mockDraft.checked = checked
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(<McqStudy course="world" topics="1.1" href="/practice" version="test"
    activities={activities} content={content} milestone={milestone} />)
  return host
}

it('shows a partial score without unlocking the topic milestone', () => {
  const result = resultsWith({ first: true, stale: true })
  expect(result.querySelector('h2')?.textContent).toBe('Practice results')
  expect(result.querySelector('.completion-milestone')).toBeNull()
})

it('continues to the next selected topic after every question is checked, even with a mistake', () => {
  const result = resultsWith({ first: true, second: false })
  expect(result.querySelector('h2')?.textContent).toBe('Nice work! You finished 1.1.')
  expect(result.querySelector('.completion-summary')?.textContent).toBe('1 out of 2 correct')
  const primary = result.querySelector('.completion-next a')
  expect(primary?.textContent).toBe('Continue to 1.2')
  expect(primary?.getAttribute('href')).toBe(milestone.next.href)
  expect(result.querySelector('.completion-milestone')?.getAttribute('data-celebrate')).toBe('false')
  expect(result.querySelector('.completion-sparks')).toBeNull()
  expect(Array.from(result.querySelectorAll('button'), button => button.textContent)).toEqual(['Review answers', 'Practice again'])
})

it('celebrates the last selected topic and points back to Activities', () => {
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(<StudyCompletion summary="2 out of 2 correct" activities={activities}
    milestone={{ topic: '1.2' }} animate />)
  expect(host.querySelector('.completion-milestone')?.getAttribute('data-celebrate')).toBe('true')
  expect(host.querySelectorAll('.completion-sparks i')).toHaveLength(6)
  expect(host.querySelector('.completion-next a')?.getAttribute('href')).toBe(activities)
  expect(host.querySelector('a')?.textContent).toBe('Back to activities')
})
