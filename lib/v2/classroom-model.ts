import { v2Courses } from './shell'
import type { CalcFigure, GuideBlock, McqStimulusTable, StimulusImage, WrittenPassage } from './study-types'

export type Choice = { id: string; text: string; image?: StimulusImage }
export type AssignmentQuestion = {
  id: string
  version: string
  topic: string
  prompt: string
  stimulus: string | null
  /** Frozen with the assignment; when present it is rendered instead of the raw `stimulus` text. */
  stimulusTable?: McqStimulusTable
  /** Frozen with the assignment, so it still renders after the package is edited, archived or withdrawn. */
  stimulusImage?: StimulusImage
  choices: Choice[]
  correctChoiceId: string
  activity?: 'mcq'
}
export type WrittenQuestion = {
  id: string
  version: string
  topic: string
  prompt: string
  stimulus: string | null
  activity: 'saq' | 'dbq' | 'leq'
  mathPractice?: { kind: 'problem' | 'formula'; blocks?: GuideBlock[]; figure?: CalcFigure }
  /** Official question PDF for released writing, frozen with the assignment. */
  source?: { url: string; label: string }
  /** Frozen SAQ source with a title, table, image, note or references; rendered instead of the raw `stimulus` text. */
  passage?: WrittenPassage
  parts: { id: string; prompt: string; reviewIfShort: boolean }[]
  documents?: { number: number; source: string; content: string | null; image?: string | null }[]
}
export type VocabQuestion = {
  id: string
  version: string
  topic: string
  prompt: string
  activity: 'vocab'
  correctTerm: string
}
export type ClassroomQuestion = AssignmentQuestion | WrittenQuestion | VocabQuestion
export type AssignmentDraftQuestion =
  | { kind: 'bank'; id: string; version: string; edit?: {
    prompt: string; choices?: string[]; correctIndex?: number; correctTerm?: string; parts?: string[]
  } }
  | { kind: 'custom'; id: string; topic: string; prompt: string; stimulus?: string;
    choices?: string[]; correctIndex?: number
  }
type WorkQuestion = (PublicQuestion & { correctChoiceId?: string })
  | WrittenQuestion | (Omit<VocabQuestion, 'correctTerm'> & { correctTerm?: string })
export const classroomFormats = ['mcq', 'vocab', 'saq', 'dbq', 'leq', 'calcPractice', 'calcFormula', 'calcFrq'] as const
export type ClassroomFormat = typeof classroomFormats[number]
export const classroomLabels: Record<ClassroomFormat, string> = {
  mcq: 'MCQs', vocab: 'Vocab terms', saq: 'SAQs', dbq: 'DBQs', leq: 'LEQs',
  calcPractice: 'Math problems', calcFormula: 'Formulas & concepts', calcFrq: 'Released FRQs',
}
export const classroomFormatLimits: Record<ClassroomFormat, number> = {
  mcq: 100, vocab: 100, saq: 100, dbq: 100, leq: 100, calcPractice: 100, calcFormula: 100, calcFrq: 100,
}
export type ClassroomInventory = {
  units: { id: number; title: string; topics: {
    id: string; title: string; counts: Partial<Record<ClassroomFormat, number>>; sharedVocabIds?: string[]; sharedWritingIds?: string[]
  }[] }[]
}
export function isWrittenQuestion(question: WorkQuestion): question is WrittenQuestion {
  return question.activity === 'saq' || question.activity === 'dbq' || question.activity === 'leq'
}
export function assignmentFormat(question: ClassroomQuestion, course: string): ClassroomFormat {
  if (course === 'calc-ab' && isWrittenQuestion(question)) {
    if (question.mathPractice) return question.mathPractice.kind === 'formula' ? 'calcFormula' : 'calcPractice'
    if (question.source) return 'calcFrq'
  }
  return question.activity ?? 'mcq'
}

export type PublicQuestion = Omit<AssignmentQuestion, 'correctChoiceId'>
export type Schedule = { classId: string; releaseAt: string; dueAt: string; dashboardFrom?: string }
export type WrittenAnswer = Record<string, string>
export type Answers = Record<string, string | WrittenAnswer>

export function dashboardStart(schedule: { releaseAt: string; dueAt: string; dashboardFrom?: string | null }): number {
  const release = Date.parse(schedule.releaseAt)
  const normal = Date.parse(schedule.dueAt) - 72 * 60 * 60 * 1000
  const override = Date.parse(schedule.dashboardFrom || '')
  return Math.max(release, Number.isFinite(override) ? Math.min(normal, override) : normal)
}

export type ClassPeriod = {
  id: string
  name: string
  course: string
  code?: string
  studentCount?: number
}
export type ClassRelease = {
  id: string
  title: string
  classId: string
  className: string
  course: string
  releaseAt: string
  dueAt: string
  dashboardFrom?: string | null
  questionCount: number
}
/** `archivedAt` is set while a teacher has archived this period's release. */
export type TeacherRelease = ClassRelease & { eligible: number; submitted: number; archivedAt?: string | null; unitIds?: number[] }
export type RosterStudent = { id: string; name: string; joinedAt: string }
export type RemovedStudent = RosterStudent & { removedAt: string }
export type ClassRoster = { id: string; name: string; students: RosterStudent[]; removed?: RemovedStudent[] }
export type StudentRelease = ClassRelease & { answered: number; started: boolean; receivedAt: string | null }
export type ClassroomSnapshot = {
  teacher: boolean
  classes: ClassPeriod[]
  memberships: ClassPeriod[]
  teacherReleases: TeacherRelease[]
  studentReleases: StudentRelease[]
}
export type AssignmentWork = ClassRelease & {
  instructions: string
  questions: WorkQuestion[]
  answers: Answers
  revision: number
  receivedAt: string | null
  correct: number | null
  scoredCount: number
  graded: Record<string, boolean>
}

export class ClassroomInputError extends Error {}

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ClassroomInputError('Enter valid assignment details.')
  }
  return value as Record<string, unknown>
}

export function readId(value: unknown): string {
  if (typeof value === 'string' && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)) return value
  throw new ClassroomInputError('Choose an available class or assignment.')
}

export function readText(value: unknown, label: string, max: number, optional = false): string {
  if (optional && value === undefined) return ''
  if (typeof value === 'string') {
    const text = value.trim()
    if ((optional || text) && text.length <= max) return text
  }
  throw new ClassroomInputError(`${label} must be ${optional ? 'at most' : 'between 1 and'} ${max} characters.`)
}

export function readCourse(value: unknown): string {
  if (typeof value === 'string' && v2Courses.some(course => course.id === value)) return value
  throw new ClassroomInputError('Choose a supported course.')
}

function readInstant(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    throw new ClassroomInputError('Enter a valid release and due time.')
  }
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== value) {
    throw new ClassroomInputError('Enter a valid release and due time.')
  }
  return value
}

export function readSchedule(value: unknown): Schedule {
  const schedule = record(value)
  const classId = readId(schedule.classId)
  const releaseAt = readInstant(schedule.releaseAt)
  const dueAt = readInstant(schedule.dueAt)
  if (releaseAt >= dueAt) throw new ClassroomInputError('The due time must be after the release time.')
  const dashboardFrom = schedule.dashboardFrom == null ? undefined : readInstant(schedule.dashboardFrom)
  return { classId, releaseAt, dueAt, ...(dashboardFrom ? { dashboardFrom } : {}) }
}

export function readTopics(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length || value.length > 100
    || value.some(topic => typeof topic !== 'string' || !/^\d{1,2}\.\d{1,2}$/.test(topic))) {
    throw new ClassroomInputError('Choose at least one available subunit.')
  }
  return [...new Set(value)] as string[]
}

function readDraftChoices(value: unknown, originals?: Choice[]): Choice[] {
  const choiceIds = ['A', 'B', 'C', 'D', 'E', 'F']
  if (!Array.isArray(value) || value.length < 2 || value.length > choiceIds.length) {
    throw new ClassroomInputError('Enter between 2 and 6 answer choices.')
  }
  const texts = value.map(text => readText(text, 'Answer choice', 1200))
  if (new Set(texts).size !== texts.length) throw new ClassroomInputError('Enter different answer choices.')
  return texts.map((text, index) => ({
    ...(originals?.length === texts.length ? originals[index] : { id: choiceIds[index] }),
    text,
  }))
}

function readCorrectChoice(value: unknown, choices: Choice[]): string {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value >= choices.length) {
    throw new ClassroomInputError('Select the correct answer choice.')
  }
  return choices[value].id
}

function editBankQuestion(question: ClassroomQuestion, input: unknown): ClassroomQuestion {
  const edit = record(input)
  const prompt = readText(edit.prompt, 'Question prompt', 4000)
  if (edit.choices !== undefined || edit.correctIndex !== undefined) {
    if (!('choices' in question)) throw new ClassroomInputError('Only multiple-choice questions have answer choices.')
  }
  if (edit.correctTerm !== undefined && question.activity !== 'vocab') {
    throw new ClassroomInputError('Only vocabulary questions have an expected term.')
  }
  if (edit.parts !== undefined && !isWrittenQuestion(question)) {
    throw new ClassroomInputError('Only written questions have response prompts.')
  }
  if (isWrittenQuestion(question) && edit.parts !== undefined) {
    if (!Array.isArray(edit.parts) || edit.parts.length !== question.parts.length) {
      throw new ClassroomInputError('Keep all original parts of the written question.')
    }
    const parts = edit.parts.map((part, index) => ({
      ...question.parts[index], prompt: readText(part, 'Response prompt', 8000),
    }))
    return { ...question, prompt, parts }
  }
  if (question.activity === 'vocab' && edit.correctTerm !== undefined) {
    return { ...question, prompt, correctTerm: readText(edit.correctTerm, 'Expected term', 240) }
  }
  if ('choices' in question && (edit.choices !== undefined || edit.correctIndex !== undefined)) {
    const choices = edit.choices === undefined ? question.choices : readDraftChoices(edit.choices, question.choices)
    return { ...question, prompt, choices, correctChoiceId: readCorrectChoice(edit.correctIndex, choices) }
  }
  return { ...question, prompt }
}

function readDraftQuestion(input: unknown, topics: string[], eligible: ClassroomQuestion[]): ClassroomQuestion {
  const draft = record(input)
  if (draft.kind === 'bank') {
    const question = eligible.find(item => item.id === draft.id && item.version === draft.version)
    if (!question) throw new ClassroomInputError('A bank question is unavailable. Rebuild the preview to update it.')
    return draft.edit === undefined ? question : editBankQuestion(question, draft.edit)
  }
  if (draft.kind !== 'custom') throw new ClassroomInputError('Choose a valid question type.')
  if (typeof draft.topic !== 'string' || !topics.includes(draft.topic)) {
    throw new ClassroomInputError('Choose a selected subunit for the question.')
  }
  const question = {
    id: `teacher-${readId(draft.id).toLowerCase()}`,
    version: 'teacher-v1',
    topic: draft.topic,
    prompt: readText(draft.prompt, 'Question prompt', 4000),
    stimulus: readText(draft.stimulus, 'Passage', 12000, true) || null,
  }
  if (draft.choices !== undefined) {
    const choices = readDraftChoices(draft.choices)
    return { ...question, choices, correctChoiceId: readCorrectChoice(draft.correctIndex, choices) }
  }
  if (draft.correctIndex !== undefined) throw new ClassroomInputError('Enter answer choices for the selected answer.')
  return { ...question, activity: 'leq', parts: [{ id: 'response', prompt: question.prompt, reviewIfShort: true }] }
}

function readQuestionDraft(input: unknown, topics: string[], eligible: ClassroomQuestion[], allowEmpty: boolean) {
  if (!Array.isArray(input)) throw new ClassroomInputError('Enter a valid question list.')
  if (input.length > 100) throw new ClassroomInputError('Choose up to 100 questions in total.')
  if (!input.length && !allowEmpty) throw new ClassroomInputError('Choose at least one question.')
  const questions = input.map(question => readDraftQuestion(question, topics, eligible))
  if (new Set(questions.map(question => question.id)).size !== questions.length) {
    throw new ClassroomInputError('Include each question only once.')
  }
  return questions
}

export function buildAssignmentSnapshot(input: unknown, inventory: ClassroomQuestion[], { allowEmptyDraft = false } = {}) {
  const data = record(input)
  const title = readText(data.title, 'Title', 90)
  const instructions = readText(data.instructions, 'Instructions', 2000, true)
  const course = readCourse(data.course)
  const topics = readTopics(data.topics)
  if (!Array.isArray(data.schedules) || !data.schedules.length || data.schedules.length > 20) {
    throw new ClassroomInputError('Select between 1 and 20 periods.')
  }
  const schedules = data.schedules.map(readSchedule)
  if (new Set(schedules.map(period => period.classId)).size !== schedules.length) {
    throw new ClassroomInputError('Choose each period only once.')
  }
  const eligible = inventory.filter(question => topics.includes(question.topic))
  if (topics.some(topic => !eligible.some(item => item.topic === topic))) {
    throw new ClassroomInputError('Choose subunits with available practice.')
  }
  const assignment = { title, instructions, course, topics, schedules }
  if (data.questionDraft !== undefined) {
    return { ...assignment, questions: readQuestionDraft(data.questionDraft, topics, eligible, allowEmptyDraft) }
  }
  const requests = {
    mcq: data.count ?? 0, vocab: data.vocabCount ?? 0,
    saq: data.saqCount ?? data.writtenCount ?? 0, dbq: data.dbqCount ?? 0, leq: data.leqCount ?? 0,
    calcPractice: data.calcPracticeCount ?? 0, calcFormula: data.calcFormulaCount ?? 0, calcFrq: data.calcFrqCount ?? 0,
  }
  // A reused vocabulary card stays selectable in either topic and appears once in the assignment.
  const unique = new Map<string, ClassroomQuestion>()
  for (const question of eligible) if (!unique.has(question.id)) unique.set(question.id, question)
  const questions = classroomFormats.flatMap(activity => {
    const items = [...unique.values()].filter(question => assignmentFormat(question, course) === activity)
    const count = requests[activity]
    const max = Math.min(items.length, classroomFormatLimits[activity])
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0 || count > max) {
      throw new ClassroomInputError(`Choose up to ${max} available ${classroomLabels[activity]} for this material.`)
    }
    return items.slice(0, count)
  })
  if (!questions.length) throw new ClassroomInputError('Choose at least one question.')
  if (questions.length > 100) throw new ClassroomInputError('Choose up to 100 questions in total.')
  return { ...assignment, questions }
}

export function readAnswers(value: unknown): Answers {
  const entries = Object.entries(record(value))
  if (entries.length > 100) throw new ClassroomInputError('There are too many answers.')
  return Object.fromEntries(entries.map(([id, answer]) => {
    if (!/^[a-z\d_.:-]{1,120}$/i.test(id)) throw new ClassroomInputError('Choose a valid item.')
    if (typeof answer === 'string' && answer.trim() && answer.length <= 240) return [id, answer]
    const parts = Object.entries(record(answer))
    if (
      !parts.length || parts.length > 8
      || parts.some(([key, text]) => !/^[a-z\d_.:-]{1,120}$/i.test(key) || typeof text !== 'string' || !text.trim() || text.length > 20_000)
      || new TextEncoder().encode(JSON.stringify(answer)).length > 65_000
    ) throw new ClassroomInputError('Enter a valid written response. The response exceeds the permitted length or has an invalid part.')
    return [id, Object.fromEntries(parts)]
  })) as Answers
}

export function answerComplete(question: AssignmentWork['questions'][number], answer: Answers[string] | undefined): boolean {
  if (isWrittenQuestion(question)) {
    return !!answer && typeof answer !== 'string' && question.parts.every(part => !!answer[part.id]?.trim())
  }
  if (typeof answer !== 'string') return false
  return question.activity === 'vocab' ? !!answer.trim() : question.choices.some(choice => choice.id === answer)
}

export function readRevision(value: unknown): number {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < 2_147_483_647) return value
  throw new ClassroomInputError('Reload your assignment and try again.')
}

/** Weighted MCQ result: correct submitted responses over submitted responses. */
export type OverviewMcq = { correct: number; answered: number; accuracy: number | null }
export type OverviewRelease = {
  id: string
  title: string
  releaseAt: string
  dueAt: string
  /** `due` once the deadline has passed; `open` while released and not yet due. */
  status: 'open' | 'due'
  questionCount: number
  mcqCount: number
  /** Roster eligibility snapshot for this release. */
  eligible: number
  /** Receipts, including late receipts. */
  submitted: number
  late: number
  /** Past-due eligible work without a receipt; always 0 while open. */
  missing: number
  /** Open eligible work without a receipt yet; always 0 once due. */
  awaiting: number
  mcq: OverviewMcq
}
export type OverviewStudent = {
  id: string
  name: string
  /** False for a past roster row that is no longer a class member. */
  current: boolean
  joinedAt: string | null
  /** When a teacher removed this student, if the removal is recorded. */
  removedAt: string | null
  due: { expected: number; submitted: number; missing: number; late: number }
  /** `late` counts receipts submitted after their recorded deadline whose release was later reopened. */
  open: { expected: number; submitted: number; late: number }
  mcq: OverviewMcq
  /** Open each with `view=report&id=<releaseId>`; newest deadline first. */
  missingReleaseIds: string[]
  lateReleaseIds: string[]
}
export type OverviewTopic = {
  topic: string
  title: string | null
  correct: number
  answered: number
  accuracy: number
  releaseIds: string[]
}
export type ClassroomOverview = {
  class: { id: string; name: string; course: string; studentCount: number }
  /** Server time used to separate open from due work. */
  generatedAt: string
  /** Scheduled releases that have not opened; excluded from every figure. */
  scheduled: number
  /** Archived releases; excluded from every figure. */
  archived: number
  due: { releases: number; expected: number; submitted: number; missing: number; late: number }
  /** `late`: late receipts on releases whose deadline was extended and that are open again. */
  open: { releases: number; expected: number; submitted: number; late: number }
  mcq: OverviewMcq
  /** Released work only, latest deadline first. */
  releases: OverviewRelease[]
  /** MCQ topics, lowest weighted accuracy first, each with its denominator. */
  weakestTopics: OverviewTopic[]
  /** Students with past-due missing work, most missing first. */
  missingByStudent: { studentId: string; name: string; releases: { id: string; title: string; dueAt: string }[] }[]
  students: OverviewStudent[]
}

class OverviewDataError extends Error {}

function overviewCount(value: unknown): number {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
  throw new OverviewDataError('Invalid classroom overview count')
}

function overviewRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  throw new OverviewDataError('Invalid classroom overview record')
}

function overviewText(value: unknown): string {
  if (typeof value === 'string') return value
  throw new OverviewDataError('Invalid classroom overview text')
}

function overviewList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  throw new OverviewDataError('Invalid classroom overview list')
}

function overviewIds(value: unknown): string[] {
  return overviewList(value).map(overviewText)
}

function mcqResult(correct: unknown, answered: unknown): OverviewMcq {
  const result = { correct: overviewCount(correct), answered: overviewCount(answered) }
  if (result.correct > result.answered) throw new OverviewDataError('Invalid classroom overview MCQ count')
  return { ...result, accuracy: result.answered ? result.correct / result.answered : null }
}

/**
 * Shapes the authoritative `v2_classroom_overview` result. Totals are sums of
 * per-release rows, so class, release and student figures always reconcile.
 */
export function classroomOverview(raw: unknown, topicTitles: Record<string, string> = {}): ClassroomOverview {
  const data = overviewRecord(raw)
  const period = overviewRecord(data.class)
  const releases = overviewList(data.releases).map((value): OverviewRelease => {
    const row = overviewRecord(value)
    const due = row.due === true
    const eligible = overviewCount(row.eligible)
    const submitted = overviewCount(row.submitted)
    const late = overviewCount(row.late)
    if (submitted > eligible || late > submitted) throw new OverviewDataError('Invalid classroom overview release')
    return {
      id: overviewText(row.id), title: overviewText(row.title),
      releaseAt: overviewText(row.releaseAt), dueAt: overviewText(row.dueAt),
      status: due ? 'due' : 'open',
      questionCount: overviewCount(row.questionCount), mcqCount: overviewCount(row.mcqCount),
      eligible, submitted, late,
      missing: due ? eligible - submitted : 0,
      awaiting: due ? 0 : eligible - submitted,
      mcq: mcqResult(row.mcqCorrect, row.mcqAnswered),
    }
  })
  const byId = new Map(releases.map(release => [release.id, release]))
  const dueReleases = releases.filter(release => release.status === 'due')
  const openReleases = releases.filter(release => release.status === 'open')
  const sum = (rows: OverviewRelease[], pick: (release: OverviewRelease) => number) => rows.reduce((total, row) => total + pick(row), 0)

  const openFigures = (row: Record<string, unknown>) => {
    const expected = overviewCount(row.openExpected)
    const submitted = overviewCount(row.openSubmitted)
    const late = overviewCount(row.openLate)
    if (submitted > expected || late > submitted) throw new OverviewDataError('Invalid classroom overview student')
    return { expected, submitted, late }
  }
  const students = overviewList(data.students).map((value): OverviewStudent => {
    const row = overviewRecord(value)
    // Former students keep the name recorded at removal; older rows have none.
    const current = typeof row.current === 'boolean' ? row.current : typeof row.name === 'string'
    const named = typeof row.name === 'string'
    const expected = overviewCount(row.dueExpected)
    const submitted = overviewCount(row.dueSubmitted)
    const late = overviewCount(row.dueLate)
    if (submitted > expected || late > submitted) throw new OverviewDataError('Invalid classroom overview student')
    return {
      id: overviewText(row.id),
      name: named ? overviewText(row.name) : 'Former student',
      current,
      joinedAt: typeof row.joinedAt === 'string' ? row.joinedAt : null,
      removedAt: typeof row.removedAt === 'string' ? row.removedAt : null,
      due: { expected, submitted, missing: expected - submitted, late },
      open: openFigures(row),
      mcq: mcqResult(row.mcqCorrect, row.mcqAnswered),
      missingReleaseIds: overviewIds(row.missingReleaseIds).filter(id => byId.has(id)),
      lateReleaseIds: overviewIds(row.lateReleaseIds).filter(id => byId.has(id)),
    }
  })

  const weakestTopics = overviewList(data.topics).map((value): OverviewTopic => {
    const row = overviewRecord(value)
    const topic = overviewText(row.topic)
    const mcq = mcqResult(row.correct, row.answered)
    return {
      topic, title: Object.hasOwn(topicTitles, topic) ? topicTitles[topic] : null,
      correct: mcq.correct, answered: mcq.answered, accuracy: mcq.accuracy ?? 0,
      releaseIds: overviewIds(row.releaseIds).filter(id => byId.has(id)),
    }
  }).filter(topic => topic.answered > 0).sort((a, b) => a.accuracy - b.accuracy
    || b.answered - a.answered
    || a.topic.localeCompare(b.topic, 'en', { numeric: true }))

  const missingByStudent = students
    .filter(student => student.missingReleaseIds.length)
    .map(student => ({
      studentId: student.id,
      name: student.name,
      releases: student.missingReleaseIds.map(id => byId.get(id)!).map(({ id, title, dueAt }) => ({ id, title, dueAt })),
    }))
    .sort((a, b) => b.releases.length - a.releases.length || a.name.localeCompare(b.name) || a.studentId.localeCompare(b.studentId))

  return {
    class: {
      id: overviewText(period.id), name: overviewText(period.name), course: overviewText(period.course),
      studentCount: students.filter(student => student.current).length,
    },
    generatedAt: overviewText(data.generatedAt),
    scheduled: overviewCount(data.scheduled),
    archived: data.archived === undefined ? 0 : overviewCount(data.archived),
    due: {
      releases: dueReleases.length,
      expected: sum(dueReleases, row => row.eligible),
      submitted: sum(dueReleases, row => row.submitted),
      missing: sum(dueReleases, row => row.missing),
      late: sum(dueReleases, row => row.late),
    },
    open: {
      releases: openReleases.length,
      expected: sum(openReleases, row => row.eligible),
      submitted: sum(openReleases, row => row.submitted),
      late: sum(openReleases, row => row.late),
    },
    mcq: mcqResult(sum(releases, row => row.mcq.correct), sum(releases, row => row.mcq.answered)),
    releases,
    weakestTopics,
    missingByStudent,
    students,
  }
}

export function classroomReport(questions: ClassroomQuestion[], roster: {
  receivedAt: string | null
  answers: Answers
  answered?: number
  started?: boolean
  graded?: Record<string, boolean>
}[]) {
  const completed = roster.filter(row => row.receivedAt)
  const inProgress = roster.filter(row => !row.receivedAt && (row.started ?? ((row.answered ?? Object.keys(row.answers).length) > 0))).length
  return {
    eligible: roster.length,
    submitted: completed.length,
    inProgress,
    pending: roster.length - completed.length - inProgress,
    writing: questions.filter((question): question is WrittenQuestion => isWrittenQuestion(question)),
    vocab: questions.filter(question => question.activity === 'vocab').map(question => {
      const results = completed.map(row => row.graded?.[question.id]).filter(result => typeof result === 'boolean')
      return { ...question, answered: results.length, correct: results.filter(Boolean).length }
    }),
    questions: questions.filter((question): question is AssignmentQuestion => 'choices' in question).map(question => {
      const distribution = Object.fromEntries(question.choices.map(choice => [choice.id, 0]))
      for (const row of completed) {
        const choice = row.answers[question.id]
        if (typeof choice === 'string' && Object.hasOwn(distribution, choice)) distribution[choice]++
      }
      return {
        ...question,
        choices: distribution,
        options: question.choices,
        answered: Object.values(distribution).reduce((sum, count) => sum + count, 0),
        correct: distribution[question.correctChoiceId] ?? 0,
      }
    }),
  }
}
