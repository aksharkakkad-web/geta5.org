/** @jest-environment jsdom */

import { renderToStaticMarkup } from 'react-dom/server'
import { V2Dashboard } from '@/components/v2/V2Dashboard'

const mockSession = {
  courses: ['world', 'calc-ab', 'gov', 'psych', 'chem', 'csp'],
  authenticated: false,
  configured: false,
  ready: true,
  accountError: null,
  questionTotal: 128,
  studyMetrics: { activeSeconds: 5640, streakDays: 3 },
}

jest.mock('@/components/v2/V2Provider', () => ({ useV2: () => mockSession }))

it('uses a dense grid for five or more saved courses and preserves availability rules', () => {
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(<V2Dashboard worldOnly />)

  const courses = host.querySelector('.v2-dashboard-courses')
  expect(courses?.getAttribute('data-layout')).toBe('grid')
  expect(courses?.children).toHaveLength(6)
  expect(courses?.querySelector('a')?.getAttribute('href')).toContain('course=world')
  const chemistry = Array.from(courses?.children ?? []).find(card => card.textContent?.includes('AP Chemistry'))
  expect(chemistry?.tagName).toBe('ARTICLE')
  expect(chemistry?.textContent).toContain('Coming soon')
  expect(host.textContent).toContain('Manage courses')
  expect(host.textContent).not.toContain('Browse all AP courses')
  expect(host.textContent).not.toContain('Questions answered')
})
