import { checkNumericAnswer } from './numeric-answers'

export type StudyActivity = 'guide' | 'vocab' | 'mcq' | 'numeric' | 'saq' | 'dbq' | 'leq'
export type ScoredActivity = Exclude<StudyActivity, 'guide'>
type PracticeReceiptActivity = ScoredActivity | 'calc_self_check'
export type CalcSelfGrade = 'right' | 'wrong'
export type WrittenActivity = 'saq' | 'dbq' | 'leq'
export type StudyScope = { course: string; topics: string[] }

/**
 * A cleared source image shown with MCQ or SAQ source text. Every field is supplied by provenance, never
 * generated. `credit` includes any required disclosure of changes to the source image.
 */
export type StimulusImage = { src: string; alt: string; credit?: string; sourceUrl?: string; licenseUrl?: string }
export type CalcFigure = StimulusImage & { caption?: string }
/** A table stimulus split for rendering: ordered prose (literal text plus **bold**) and tables, with provenance. */
export type McqStimulusTable = { title: string; blocks: GuideBlock[]; references: WrittenReference[] }
export type McqContent = {
  questions: {
    id: string
    question: string
    reviewedExplanation?: string
    stimulusAfterPrompt?: boolean
    /** `content` is always the verbatim editorial stimulus; when `table` is present it is what gets rendered. */
    stimulus?: { content: string; image?: StimulusImage; table?: McqStimulusTable } | null
    choices: { id: string; text: string; is_correct: boolean; explanation: string; image?: StimulusImage }[]
  }[]
}
export type VocabContent = { practiceIds: string[]; cards: { id: string; prompt: string; answer: string; kind?: 'formula' | 'concept'; aliases?: string[] }[] }
export type NumericContent = {
  questions: Array<{
    id: string
    prompt: string
    answer: string
    response: 'numeric' | 'expression' | 'self-check'
    fields?: { label: string }[]
    figure?: CalcFigure
    promptBlocks?: GuideBlock[]
  }>
}
export type MixedVocab = {
  version: string
  topics: string[]
  sources: Record<string, { topic: string; version: string }>
}
/** Ordered guide content. Table cells hold single-line inline Markdown; the first column is the row header. */
export type GuideBlock =
  | { type: 'markdown'; markdown: string }
  | { type: 'table'; columns: string[]; rows: string[][] }
/** An unscored pointer to an official released task: canonical links and metadata only, never its text. */
export type PracticeReference = {
  id: string
  activity: WrittenActivity
  label: string
  questionUrl: string
  rubricUrl: string
  questionPage?: number
  rubricPage?: number
  maxPoints?: number
}
export type GuideContent = {
  /** Each section uses exactly one of markdown, blocks (imported packages) or html (staging fixture). */
  sections: { id: string; title: string; markdown?: string; blocks?: GuideBlock[]; html?: string; figure?: CalcFigure; figures?: CalcFigure[] }[]
  prompts: { id: string; title: string; prompt: string }[]
  youtubeId?: string
  practiceReferences?: PracticeReference[]
}
/** A reference cited by an original passage or table. Every field is copied from editorial provenance. */
export type WrittenReference = {
  title: string
  creator?: string
  publisher?: string
  date?: string
  url?: string
  locator?: string
  note?: string
}
/** A plain-text table stimulus: 2–6 columns, every row has one cell per column. */
export type WrittenTable = { columns: string[]; rows: string[][] }
/**
 * One scoring criterion. The optional lists are additive scoring-guide detail from an original
 * GetA5 rubric: supported responses, acceptable alternatives, responses that do not earn the point,
 * and criterion-specific notes. They are shown in the self-check and included in the grading prompt.
 */
export type WrittenCriterion = {
  id: string
  description: string
  max: number
  examples?: string[]
  alternatives?: string[]
  boundaries?: string[]
  notes?: string[]
}
/** General scoring notes that apply to every criterion of one task. */
export type WrittenRubric = { label?: string; notes?: string[] }
export type WrittenPassage = {
  /** SAQ passage text. A table or image stimulus may have none. */
  text?: string
  attribution: string
  title?: string
  table?: WrittenTable
  image?: StimulusImage
  note?: string
  references?: WrittenReference[]
}
export type WrittenContent = {
  id: string
  label: string
  instructions?: string
  parts: { letter: string; prompt: string; pointValue?: number }[]
  criteria: WrittenCriterion[]
  rubric?: WrittenRubric
  passage?: WrittenPassage
  questionUrl?: string
  rubricUrl?: string
  documents?: { number: number; source: string; content: string | null; image?: string | null }[]
}
export type StudyActivities = {
  guide: GuideContent
  vocab: VocabContent
  mcq: McqContent
  numeric: NumericContent
  saq: WrittenContent
  dbq: WrittenContent
  leq: WrittenContent
}
export type StudyPackage = {
  course: string
  topic: string
  title: string
  version: string
  staging?: boolean
  activities: Partial<StudyActivities>
  /** Server catalog keys. Only activities may be projected to the student screen. */
  numericAnswers?: Record<string, string[][]>
}
export type StudyTopic = Pick<StudyPackage, 'course' | 'topic' | 'title' | 'version' | 'staging'>

export const STUDY_LABELS: Record<StudyActivity, string> = {
  guide: 'Study Guide', vocab: 'Vocab', mcq: 'MCQs', numeric: 'Practice questions', saq: 'SAQ', dbq: 'DBQ', leq: 'LEQ',
}
/** Version of the saved Topic 1.1 layout fixture (`study-catalog.ts`); client-safe, so it does not bundle the fixture. */
export const STAGING_FIXTURE_VERSION = 'world-1.1-staging-1'
export const courseKey =/^[a-z][a-z0-9-]{0,31}$/
export const topicKey = /^[1-9]\d?\.[1-9]\d?$/

/** HTTPS only, no embedded credentials. Shared by the package loader and the renderers. */
export function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > 2000) return false
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

/** Released exam tasks are linked only at their official publisher host. */
export const OFFICIAL_REFERENCE_HOSTS = ['apcentral.collegeboard.org']
export function isOfficialReferenceUrl(value: unknown): value is string {
  return isHttpsUrl(value) && OFFICIAL_REFERENCE_HOSTS.includes(new URL(value).hostname)
}

const label = (value: unknown, max: number) => typeof value === 'string' && !!value.trim() && value.length <= max
const localStudyImagePath = /^\/study-media\/[a-f0-9]{64}\.(?:jpg|png|gif)$/

/** An image may render only with a safe URL and alt text. Optional attribution fields must also be valid. */
export function isLabeledStimulusImage(value: unknown): value is StimulusImage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const image = value as Record<string, unknown>
  const hasImageSrc = typeof image.src === 'string' && (localStudyImagePath.test(image.src) || isHttpsUrl(image.src))
  return hasImageSrc && label(image.alt, 1000) && (image.credit === undefined || label(image.credit, 1000)) &&
    (image.sourceUrl === undefined || isHttpsUrl(image.sourceUrl)) &&
    (image.licenseUrl === undefined || (isHttpsUrl(image.licenseUrl) && /^https:\/\/[^/?#\\\s][^\\\s]*$/i.test(image.licenseUrl)))
}

/** The image fields a classroom freezes; no other package key can travel with them. */
export function frozenStimulusImage({ src, alt, credit, sourceUrl, licenseUrl }: StimulusImage): StimulusImage {
  return {
    src, alt,
    ...(credit !== undefined ? { credit } : {}),
    ...(sourceUrl !== undefined ? { sourceUrl } : {}),
    ...(licenseUrl !== undefined ? { licenseUrl } : {}),
  }
}

export function isStudyActivity(value: string): value is StudyActivity {
  return Object.hasOwn(STUDY_LABELS, value)
}

export function parseStudyScope(course?: string, value?: string): StudyScope | null {
  if (!course || !courseKey.test(course) || !value || value.length > 750) return null
  const topics = value.split(',').map((topic) => topic.trim())
  if (topics.some((topic) => !topicKey.test(topic))) return null
  return { course, topics: [...new Set(topics)].sort((left, right) => left.localeCompare(right, 'en', { numeric: true })) }
}

function normalizeRecall(value: string) {
  return value.toLowerCase().trim().replace(/[-‐‑–—]/g, ' ').replace(/\s+/g, ' ')
}

function normalizeVocabTerm(value: string) {
  return normalizeRecall(value.normalize('NFD').replace(/\p{M}/gu, '').replace(/\p{White_Space}/gu, ' '))
    .replace(/['‘’ʼ＇]/g, '')
    .replace(/[.!?…]+$/, '')
    .trim()
    .replace(/^the /, '')
}

function withinRecallDistance(input: string, answer: string, maxDistance: number) {
  if (Math.abs(input.length - answer.length) > maxDistance) return false
  let previous = Array.from({ length: answer.length + 1 }, (_, index) => index)
  for (let i = 1; i <= input.length; i += 1) {
    const row = [i]
    for (let j = 1; j <= answer.length; j += 1) {
      row[j] = input[i - 1] === answer[j - 1] ? previous[j - 1] :
        1 + Math.min(previous[j], row[j - 1], previous[j - 1])
    }
    previous = row
  }
  return previous[answer.length] <= maxDistance
}

function matchesVocabTerm(input: string, answer: string) {
  if (input === answer) return true
  const words = input.split(' ')
  const expected = answer.split(' ')
  if (words.length !== expected.length) return false
  const different = expected.flatMap((word, index) => word === words[index] ? [] : [[word, words[index]]])
  if (different.length !== 1) return false
  const [word, typed] = different[0]
  // Keep dates, short abbreviations, and terms like realignment and dealignment distinct.
  if (word.length < 5 || word[0] !== typed[0] || !/^\p{L}+$/u.test(word) ||
    !/^\p{L}+$/u.test(typed) || /^[ivxlcdm]+$/.test(word)) return false
  if (withinRecallDistance(typed, word, 1)) return true
  if (word.length !== typed.length) return false
  const index = word.split('').findIndex((letter, position) => letter !== typed[position])
  return word[index] === typed[index + 1] && word[index + 1] === typed[index] &&
    word.slice(index + 2) === typed.slice(index + 2)
}

// The existing World catalog writes alternate names inline for these terms.
const worldVocabAliases: Record<string, string[]> = {
  'whist-u1-d076': ['Mexica', 'Aztec', 'Aztecs'],
  'whist-u2-d038': ['Genghis Khan', 'Chinggis Khan', 'Chinggis Khaan'],
  'whist-u8-d012': ['Mohandas Karamchand Gandhi', 'Mohandas K Gandhi', 'Mohandas K. Gandhi', 'Mahatma Gandhi'],
  'wh81-wc-vocab-005': ['UN Security Council', 'UNSC'],
}

export function checkRecall(value: string, canonical: string, aliases: readonly string[] = []): boolean {
  const input = normalizeVocabTerm(value)
  return !!input && [canonical, ...aliases].some(term => matchesVocabTerm(input, normalizeVocabTerm(term)))
}

export function checkVocabCard(course: string, answer: string, card: VocabContent['cards'][number]) {
  const alternateNames = course === 'world' ? worldVocabAliases[card.id] ?? [] : []
  return checkRecall(answer, card.answer, [...(card.aliases ?? []), ...alternateNames])
}

function requireText(value: unknown, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error('Invalid response')
  return value.trim()
}

export function readCalcSelfGrade(value: unknown): CalcSelfGrade | null {
  return value === 'right' || value === 'wrong' ? value : null
}

export function findStudyItem(packet: StudyPackage, id: string): {
  id: string; version: string; activity: PracticeReceiptActivity; check: (answer: unknown) => boolean | null
} | undefined {
  const base = { id, version: packet.version }
  const numeric = packet.activities.numeric?.questions.find(question => question.id === id)
  const keys = packet.numericAnswers?.[id]
  if (numeric?.response === 'numeric' && keys) {
    return { ...base, activity: 'numeric', check: answer => checkNumericAnswer(answer, keys) }
  }
  if (packet.course === 'calc-ab' && !packet.staging &&
      (numeric?.response === 'expression' || numeric?.response === 'self-check')) {
    return { ...base, activity: 'calc_self_check', check(answer) {
      if (!answer || typeof answer !== 'object' || Array.isArray(answer)) throw new Error('Invalid response')
      const completion = answer as Record<string, unknown>
      if (completion.completed !== true || !Object.hasOwn(completion, 'completed') ||
          Object.keys(completion).some(key => key !== 'completed' && key !== 'selfGrade')) {
        throw new Error('Invalid response')
      }
      if (Object.hasOwn(completion, 'selfGrade') && readCalcSelfGrade(completion.selfGrade) === null) {
        throw new Error('Invalid response')
      }
      return null
    } }
  }
  const mcq = packet.activities.mcq?.questions.find((question) => question.id === id)
  if (mcq) return { ...base, activity: 'mcq', check(answer) {
    const choice = mcq.choices.find((option) => option.id === answer)
    if (!choice) throw new Error('Invalid answer choice')
    return choice.is_correct
  } }
  const vocab = packet.activities.vocab
  const card = vocab?.cards.find((entry) => entry.id === id)
  if (card && vocab?.practiceIds.includes(id)) {
    return { ...base, activity: 'vocab', check: (answer) => checkVocabCard(packet.course, requireText(answer, 240), card) }
  }
  for (const activity of ['saq', 'dbq', 'leq'] as const) {
    const writing = packet.activities[activity]
    if (writing?.id !== id) continue
    return { ...base, activity, check(answer) {
      if (activity !== 'saq') {
        requireText(answer, 20000)
      } else {
        if (!answer || typeof answer !== 'object' || Array.isArray(answer)) throw new Error('Invalid response')
        const responses = answer as Record<string, unknown>
        if (Object.keys(responses).length !== writing.parts.length) throw new Error('Invalid response')
        writing.parts.forEach(({ letter }) => requireText(responses[letter], 12000))
      }
      return null
    } }
  }
}

export function writtenTableText(table: WrittenTable): string {
  return [table.columns, ...table.rows].map((row) => row.join(' | ')).join('\n')
}

export function writtenReferenceText(reference: WrittenReference): string {
  const name = [reference.creator, reference.title, reference.publisher, reference.date].filter(Boolean).join(', ')
  return [name, reference.locator, reference.url, reference.note].filter(Boolean).join(' · ')
}

/** An image as plain text for the copy-out grading prompt, which cannot carry the picture itself. */
export function writtenImageText(image: StimulusImage): string {
  return [
    'Source image description: ' + image.alt,
    'Image address: ' + image.src,
    image.credit ? 'Image credit: ' + image.credit : '',
    image.sourceUrl ? 'Image source record: ' + image.sourceUrl : '',
    image.licenseUrl ? 'Image license: ' + image.licenseUrl : '',
    'If you cannot open the image, rely only on this description and say so.',
  ].filter(Boolean).join('\n')
}

/** True when a passage carries original-source detail beyond the plain text and attribution. */
function enrichedPassage(passage: WrittenPassage) {
  return Boolean(passage.title || passage.table || passage.image || passage.note || passage.references?.length)
}

/**
 * The passage a classroom freezes with an SAQ, or undefined when the plain text and attribution already say
 * everything. Fields are picked one by one so nothing else in a package can reach an assignment.
 */
export function classroomPassage(passage: WrittenPassage | undefined): WrittenPassage | undefined {
  if (!passage || !enrichedPassage(passage)) return undefined
  const { text, attribution, title, table, image, note, references } = passage
  return {
    ...(title ? { title } : {}),
    ...(text !== undefined ? { text } : {}),
    ...(table ? { table: { columns: [...table.columns], rows: table.rows.map((row) => [...row]) } } : {}),
    ...(image ? { image: frozenStimulusImage(image) } : {}),
    attribution,
    ...(note ? { note } : {}),
    ...(references?.length ? { references: references.map(({ title, creator, publisher, date, url, locator, note }) =>
      JSON.parse(JSON.stringify({ title, creator, publisher, date, url, locator, note })) as WrittenReference) } : {}),
  }
}

/**
 * The source material exported in the grading prompt. A released task that links to its original question
 * exports a plain passage's text only, as before; every other passage keeps its source credit.
 */
export function writtenSourceText(activity: WrittenActivity, content: WrittenContent): string | null {
  if (activity === 'leq') return null
  if (activity === 'dbq') {
    return (content.documents ?? []).map((entry) => 'Document ' + entry.number + '\n' + entry.source + '\n' +
      (entry.content || '[See document image in the workspace]')).join('\n\n')
  }
  const passage = content.passage
  if (!passage) return null
  if (content.questionUrl && !enrichedPassage(passage)) return passage.text ?? null
  return [
    passage.title,
    passage.text,
    passage.table ? writtenTableText(passage.table) : '',
    passage.image ? writtenImageText(passage.image) : '',
    'Attribution: ' + passage.attribution,
    passage.note,
    passage.references?.length ? 'References:\n' + passage.references.map((entry) => '- ' + writtenReferenceText(entry)).join('\n') : '',
  ].filter(Boolean).join('\n\n')
}

const criterionLists = [
  ['examples', 'Responses that earn this point include'],
  ['alternatives', 'Also accept'],
  ['boundaries', 'Does not earn this point'],
  ['notes', 'Scoring notes'],
] as const

export function writtenCriterionDetails(criterion: WrittenCriterion) {
  return criterionLists.flatMap(([key, heading]) => criterion[key]?.length ? [{ key, heading, items: criterion[key]! }] : [])
}

/** The complete copy-out grading prompt: every criterion, example, boundary and scoring note the package carries. */
export function writtenGradingPrompt(activity: WrittenActivity, content: WrittenContent, responses: Record<string, string>, courseTitle = 'AP World History'): string {
  const max = content.criteria.reduce((total, criterion) => total + criterion.max, 0)
  const source = writtenSourceText(activity, content)
  const notes = content.rubric?.notes ?? []
  return [
    'Review my ' + courseTitle + ' ' + activity.toUpperCase() + ' response using the criteria below. Award at most ' + max + ' points. Explain which criteria were met and what to improve. State any uncertainty.',
    content.instructions ? 'Instructions:\n' + content.instructions : '',
    source ? 'Source material:\n' + source : '',
    content.parts.map((entry) => entry.prompt + '\nMy response:\n' + (responses[entry.letter] ?? '')).join('\n\n'),
    'Criteria:\n' + content.criteria.map((criterion) => [
      criterion.description + ' (' + criterion.max + ' point maximum)',
      ...writtenCriterionDetails(criterion).map(({ heading, items }) => '  ' + heading + ':\n' + items.map((item) => '  - ' + item).join('\n')),
    ].join('\n')).join('\n'),
    notes.length ? (content.rubric?.label ?? 'Scoring notes') + ':\n' + notes.map((note) => '- ' + note).join('\n') : '',
  ].filter(Boolean).join('\n\n')
}

export function assignableMcqs(packet: StudyPackage) {
  return (packet.activities.mcq?.questions ?? []).map((question) => ({
    id: question.id,
    version: packet.version,
    topic: packet.topic,
    prompt: question.question,
    stimulus: question.stimulus?.content ?? null,
    ...(question.stimulus?.table ? { stimulusTable: question.stimulus.table } : {}),
    ...(question.stimulus?.image ? { stimulusImage: frozenStimulusImage(question.stimulus.image) } : {}),
    choices: question.choices.map(({ id, text, image }) => ({ id, text, ...(image ? { image: frozenStimulusImage(image) } : {}) })),
    correctChoiceId: question.choices.find((choice) => choice.is_correct)!.id,
  }))
}
