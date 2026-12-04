// Pure MCQ workspace rules shared by the study route and its tests.
// Outcomes come only from the confirmed answer receipt stored in `checked`.

export type McqOutcome = 'correct' | 'incorrect'
export type McqQuestionStatus = McqOutcome | 'draft' | 'unanswered'

export function questionStatus(checked: Record<string, boolean>, choices: Record<string, string>, id: string): McqQuestionStatus {
  if (Object.hasOwn(checked, id)) return checked[id] ? 'correct' : 'incorrect'
  return choices[id] ? 'draft' : 'unanswered'
}

/** Row colour for one choice. Unchecked selections stay neutral; only a confirmed check reveals green/red. */
export function choiceResult(confirmed: boolean, selected: boolean, isCorrect: boolean): McqOutcome | undefined {
  if (!confirmed) return undefined
  if (isCorrect) return 'correct'
  return selected ? 'incorrect' : undefined
}

export type McqPrimary =
  | { kind: 'back'; label: 'Back to results'; disabled: false }
  | { kind: 'check'; label: 'Check answer' | 'Check again' | 'Checking…'; disabled: boolean }
  | { kind: 'continue'; label: 'Continue'; disabled: boolean }
  | { kind: 'results'; label: 'View results'; disabled: boolean }

/** Exactly one primary action per state: Check → Continue, or View results on the last checked question. */
export function mcqPrimaryAction(state: { reviewing: boolean; checked: boolean; chosen: boolean; pending: boolean; last: boolean; failed: boolean }): McqPrimary {
  if (state.reviewing) return { kind: 'back', label: 'Back to results', disabled: false }
  if (state.checked) return state.last
    ? { kind: 'results', label: 'View results', disabled: state.pending }
    : { kind: 'continue', label: 'Continue', disabled: state.pending }
  return {
    kind: 'check',
    label: state.pending ? 'Checking…' : state.failed ? 'Check again' : 'Check answer',
    disabled: state.pending || !state.chosen,
  }
}

/** Visual fill ratio for the fluid bar. The accessible value stays the true count. */
export function progressRatio(value: number, total: number) {
  if (!total || !Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value / total))
}

/** Arrow/Home/End movement inside the question grid; disabled targets are skipped. */
export function moveFocusIndex(current: number, key: string, enabled: boolean[], columns = 3) {
  const last = enabled.length - 1
  const step = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : key === 'ArrowDown' ? columns : key === 'ArrowUp' ? -columns : 0
  if (key === 'Home') return enabled.findIndex(Boolean)
  if (key === 'End') return enabled.findLastIndex(Boolean)
  if (!step) return current
  for (let index = current + step; index >= 0 && index <= last; index += step) {
    if (enabled[index]) return index
  }
  return current
}
