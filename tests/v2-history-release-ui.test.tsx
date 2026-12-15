/** @jest-environment jsdom */

import { renderToStaticMarkup } from 'react-dom/server'
import { ReleasedResponse } from '@/app/v2/study/written/ReleasedResponse'
import { V2CourseOptions } from '@/components/v2/V2CourseOptions'
import type { ReleasedQuestion } from '@/lib/v2/released-question'

jest.mock('@/components/v2/V2Provider', () => ({
  useStudyDraft: () => ({ draft: '', setDraft: jest.fn(), ready: true }),
}))

jest.mock('@/components/v2/study/CalcMath', () => ({
  CalcMath: ({ children }: { children: string }) => children,
  CalcBlocks: () => null,
  CalcFigure: ({ figure }: { figure: { src: string; alt: string } }) => <img src={figure.src} alt={figure.alt} />,
}))

afterEach(() => jest.restoreAllMocks())

function coursePicker(release: boolean) {
  jest.replaceProperty(process, 'env', {
    ...process.env,
    GETA5_V2_CALC_AB_ROUTES: '1',
    GETA5_V2_HISTORY_COURSES_ROUTES: release ? '1' : '0',
  })
  const picker = document.createElement('div')
  picker.innerHTML = renderToStaticMarkup(<V2CourseOptions picks={[]} onChange={jest.fn()} disabled={false} worldOnly />)
  return picker
}

test('history release puts both selectable courses after World and Calc, with unavailable courses last', () => {
  const picker = coursePicker(true)
  expect(Array.from(picker.querySelectorAll('label'), label => label.textContent)).toEqual([
    'AP World History: Modern', 'AP Calculus AB', 'AP U.S. Government & Politics', 'AP U.S. History',
  ])
  expect(picker.querySelector('fieldset > button')?.previousElementSibling?.textContent).toBe('AP U.S. History')
})

test('history courses remain unavailable with the release switch off', () => {
  const picker = coursePicker(false)
  expect(picker.querySelectorAll('input').length).toBe(2)
  const unavailable = Array.from(picker.querySelectorAll('button[aria-disabled=true]'), button => button.textContent)
  expect(unavailable).toContain('AP U.S. HistoryComing soon')
  expect(unavailable).toContain('AP U.S. Government & PoliticsComing soon')
})

test('native released questions put the cropped stimulus and its text alternative before the answer boxes', () => {
  const question: ReleasedQuestion = {
    title: 'Map question',
    stimulus: [{ type: 'figure', figure: { src: '/stimulus.png', alt: 'Source map', description: 'Map in text' } }],
    parts: [{ label: 'A', prompt: 'First prompt' }, { label: 'B', prompt: 'Second prompt' }],
  }
  const response = document.createElement('div')
  response.innerHTML = renderToStaticMarkup(<ReleasedResponse course="gov" courseTitle="AP U.S. Government & Politics"
    id="map" label={question.title} typeLabel="Quantitative Analysis" maxPoints={4} question={question}
    questionHref="https://apcentral.collegeboard.org/question.pdf" rubricHref="https://apcentral.collegeboard.org/rubric.pdf"
    useOfficialSourceLinks><button type="button">Mark as done</button></ReleasedResponse>)

  const source = response.querySelector('img[alt="Source map"]')
  expect(source).not.toBeNull()
  expect(response.querySelector('details summary')?.textContent).toBe('Data as text')
  expect(response.querySelector('iframe')).toBeNull()
  expect(Array.from(response.querySelectorAll('textarea'), field => field.getAttribute('aria-label'))).toEqual([
    'Response for part A', 'Response for part B',
  ])
  const firstAnswer = response.querySelector('textarea')
  expect(source!.compareDocumentPosition(firstAnswer!) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
})
