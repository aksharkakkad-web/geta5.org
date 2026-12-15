import type { CalcFigure, GuideBlock } from './study-types'

export type ReleasedStimulus = GuideBlock | { type: 'figure'; figure: CalcFigure & { description?: string } }

export type ReleasedQuestion = {
  title: string
  instructions?: string
  stimulus?: ReleasedStimulus[]
  context?: GuideBlock[]
  figures?: CalcFigure[]
  parts: { label: string; prompt: string }[]
  sourceLinkLabel?: string
}

type ResponseDraft = string | Record<string, string>

export function releasedGradingPrompt({
  label, questionHref, rubricHref, draft, question, course, maxPoints, includeQuestionText = true,
}: {
  label: string; questionHref: string; rubricHref: string; draft: ResponseDraft
  question?: ReleasedQuestion; course: string; maxPoints: number; includeQuestionText?: boolean
}) {
  const source = includeQuestionText && question && [
    question.title,
    ...(question.context ?? []).map(block => block.type === 'markdown' ? block.markdown
      : [block.columns, ...block.rows].map(row => row.join(' | ')).join('\n')),
    ...(question.figures ?? []).map(figure => `Figure description: ${figure.alt}`),
    ...question.parts.map(part => `${part.label === 'Essay' ? 'Essay prompt' : 'Part ' + part.label}: ${part.prompt}`),
  ].join('\n\n')
  const work = typeof draft === 'string' ? draft : [
    ...(question?.parts ?? []).map(part => `Part ${part.label}:\n${draft[part.label]?.trim() ? draft[part.label] : '(No response)'}`),
    ...(draft.previous?.trim() ? ['Earlier combined draft:\n' + draft.previous] : []),
  ].join('\n\n')
  return [
    `Give feedback on my ${course} response to ${label}. Use the official scoring guidelines and give a total out of ${maxPoints}. Explain each rubric point using only the published criteria, show which points my work earns, and explain any missing points. If you cannot access the scoring guidelines or need a source, graph, or table from the official question, ask me to attach the relevant pages before scoring.`,
    `Official question: ${questionHref}\nOfficial scoring guidelines: ${rubricHref}`,
    ...(source ? ['Question as shown on GetA5:\n' + source] : []),
    'My response:\n' + work,
  ].join('\n\n')
}
