import { lstat, readdir, readFile, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import calcExpressionCatalog from '@/content/v2-study-keys/calc-ab-expressions.json'
import type { AlgebraicAnswerKey } from './algebraic-answers'
import { stagingStudyPackage } from './study-catalog'
import { isNumericAnswer } from './numeric-answers'
import { isHistoryReleaseCourse, usesCalcAbCourse, usesHistoryCourses } from './routes'
import { assignableMcqs, courseKey, findStudyItem, isHttpsUrl, isLabeledStimulusImage, isOfficialReferenceUrl, isStudyActivity, topicKey, type MixedVocab, type StudyActivity, type StudyActivities, type StudyPackage, type StudyScope, type StudyTopic, type VocabContent } from './study-types'

const contentRoot = path.join(process.cwd(), 'content', 'v2-study')
const archiveRoot = path.join(process.cwd(), 'content', 'v2-study-archive')
const itemKey = /^[a-z0-9][a-z0-9._:-]{0,119}$/i
type RecordValue = Record<string, unknown>
type ServerStudyItem = NonNullable<ReturnType<typeof findStudyItem>> & { calcExpressionKey?: AlgebraicAnswerKey }
const object = (value: unknown): value is RecordValue => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const text = (value: unknown, max = 40000): value is string => typeof value === 'string' && !!value.trim() && value.length <= max
const id = (value: unknown): value is string => text(value, 120) && itemKey.test(value)
const integer = (value: unknown, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max
const list = (value: unknown, max = 150): value is unknown[] => Array.isArray(value) && value.length > 0 && value.length <= max
const distinct = (values: unknown[]) => new Set(values).size === values.length

/** Keys stay on the server. Study screens can project the eligible question IDs. */
export function calcExpressionKeys(packet: StudyPackage): Record<string, AlgebraicAnswerKey> {
  const catalog: unknown = calcExpressionCatalog
  if (packet.course !== 'calc-ab' || packet.staging || !object(catalog)) return {}

  return Object.fromEntries((packet.activities.numeric?.questions ?? []).flatMap(question => {
    if (question.response !== 'expression' || !Object.hasOwn(catalog, question.id)) return []
    const key = catalog[question.id]
    if (!object(key) || key.version !== packet.version || !text(key.variable, 1) ||
        !/^[a-z]$/i.test(key.variable) || !text(key.expression, 1500)) return []
    return [[question.id, { variable: key.variable, expression: key.expression }]]
  }))
}

function findServerStudyItem(packet: StudyPackage, itemId: string): ServerStudyItem | undefined {
  const item = findStudyItem(packet, itemId)
  if (item?.activity !== 'calc_self_check') return item

  const expressionKeys = calcExpressionKeys(packet)
  return Object.hasOwn(expressionKeys, itemId) ? { ...item, calcExpressionKey: expressionKeys[itemId] } : item
}

const optionalHttps = (value: unknown) => value === undefined || value === null || isHttpsUrl(value)
const approvedStimulus = (value: unknown, allowImageOnly: boolean) => object(value) &&
  (text(value.content) || (allowImageOnly && value.content === '' && isLabeledStimulusImage(value.image))) &&
  (value.image === undefined || isLabeledStimulusImage(value.image)) &&
  (value.table === undefined || (value.image === undefined && stimulusTable(value.table)))

// A table cell is one line of inline Markdown; the renderer allows inline elements only.
const cell = (value: unknown) => text(value, 2000) && !/[\r\n]/.test(value)
const approvedBlock = (block: unknown) => object(block) && (
  (block.type === 'markdown' && text(block.markdown)) ||
  (block.type === 'table' && Array.isArray(block.columns) && block.columns.length >= 2 && block.columns.length <= 6 &&
    block.columns.every(cell) && list(block.rows, 60) &&
    block.rows.every((row) => Array.isArray(row) && row.length === (block.columns as unknown[]).length && row.every(cell))))
const approvedFigure = (value: unknown) => object(value) && optionalText(value.caption, 3000) &&
  isLabeledStimulusImage(value)
// Exactly one body per imported section: Markdown, or ordered blocks. Fixture HTML never imports.
const approvedSection = (section: unknown) => object(section) && id(section.id) && text(section.title, 240) &&
  (section.figure === undefined || approvedFigure(section.figure)) &&
  (section.figures === undefined || (list(section.figures, 5) && section.figures.every(approvedFigure))) &&
  section.html === undefined && (section.blocks === undefined
    ? text(section.markdown)
    : section.markdown === undefined && list(section.blocks, 40) && section.blocks.every(approvedBlock))
const referenceKeys = new Set(['id', 'activity', 'label', 'questionUrl', 'rubricUrl', 'questionPage', 'rubricPage', 'maxPoints'])
// Link-only: any other field (a prompt, passage or rubric text) rejects the package.
const approvedReference = (reference: unknown) => object(reference) && Object.keys(reference).every((key) => referenceKeys.has(key)) &&
  id(reference.id) && ['saq', 'dbq', 'leq'].includes(reference.activity as string) && text(reference.label, 240) &&
  isOfficialReferenceUrl(reference.questionUrl) && isOfficialReferenceUrl(reference.rubricUrl) &&
  (reference.questionPage === undefined || integer(reference.questionPage, 999)) &&
  (reference.rubricPage === undefined || integer(reference.rubricPage, 999)) &&
  (reference.maxPoints === undefined || integer(reference.maxPoints, 20))

// A stimulus table needs a title, at least one real table and provenance, or the whole package is rejected.
const stimulusTable = (value: unknown) => object(value) && text(value.title, 400) &&
  list(value.blocks, 12) && value.blocks.every(approvedBlock) &&
  value.blocks.some((block) => (block as RecordValue).type === 'table') &&
  list(value.references, 40) && value.references.every((reference) => writtenReference(reference))

// Additive written-task fields. Each is optional; a present field must be well formed or the package is rejected.
const optionalText = (value: unknown, max: number) => value === undefined || text(value, max)
const numericQuestionKeys = new Set(['id', 'prompt', 'answer', 'response', 'fields', 'figure', 'promptBlocks'])
const textList = (value: unknown, max: number) => value === undefined || (list(value, 20) && value.every((entry) => text(entry, max)))
const writtenTable = (value: unknown) => object(value) && Array.isArray(value.columns) && value.columns.length >= 2 &&
  value.columns.length <= 6 && value.columns.every(cell) && list(value.rows, 30) &&
  value.rows.every((row) => Array.isArray(row) && row.length === (value.columns as unknown[]).length && row.every(cell))
const writtenReference = (value: unknown) => object(value) && text(value.title, 400) &&
  ['creator', 'publisher', 'date'].every((key) => optionalText(value[key], 400)) &&
  optionalText(value.locator, 1000) && optionalText(value.note, 1000) && (value.url === undefined || isHttpsUrl(value.url))
const writtenCriterion = (value: unknown) => object(value) && id(value.id) && text(value.description, 8000) && integer(value.max, 20) &&
  ['examples', 'alternatives', 'boundaries', 'notes'].every((key) => textList(value[key], 4000))
const writtenRubric = (value: unknown) => value === undefined || (object(value) && optionalText(value.label, 240) && textList(value.notes, 4000))
const writtenPassage = (value: unknown) => object(value) && text(value.attribution, 2400) &&
  (value.text === undefined ? value.table !== undefined || value.image !== undefined : text(value.text)) &&
  (value.image === undefined || isLabeledStimulusImage(value.image)) &&
  optionalText(value.title, 240) && optionalText(value.note, 4000) &&
  (value.table === undefined || writtenTable(value.table)) &&
  (value.references === undefined || (list(value.references, 10) && value.references.every(writtenReference)))

function approvedActivity(activity: StudyActivity, value: unknown, course: string): boolean {
  if (!object(value)) return false
  if (activity === 'guide') {
    if (value.youtubeId !== undefined && !(text(value.youtubeId, 11) && /^[\w-]{11}$/.test(value.youtubeId))) return false
    if (value.practiceReferences !== undefined && !(list(value.practiceReferences, 6) &&
      value.practiceReferences.every(approvedReference))) return false
    if (!list(value.sections) || !value.sections.every(approvedSection)) return false
    const keys = value.sections.map((section) => (section as RecordValue).id)
    return distinct(keys) && Array.isArray(value.prompts) && value.prompts.length <= keys.length &&
      value.prompts.every((prompt) => object(prompt) && keys.includes(prompt.id) && text(prompt.title, 240) && text(prompt.prompt, 2000))
  }
  if (activity === 'mcq') {
    return list(value.questions) && value.questions.every((question) => {
      if (!object(question) || !id(question.id) || !text(question.question, 4000)) return false
      if (question.stimulus != null && !approvedStimulus(question.stimulus, course === 'calc-ab')) return false
      if (!optionalText(question.reviewedExplanation, 4000) ||
        (question.stimulusAfterPrompt !== undefined && (question.stimulusAfterPrompt !== true || !question.stimulus))) return false
      return list(question.choices, 8) && question.choices.length >= 2 &&
        question.choices.every((choice) => object(choice) && id(choice.id) &&
          (text(choice.text, 4000) || (choice.text === '' && isLabeledStimulusImage(choice.image))) &&
          (choice.image === undefined || isLabeledStimulusImage(choice.image)) &&
          typeof choice.is_correct === 'boolean' && text(choice.explanation, 4000)) &&
        distinct(question.choices.map((choice) => (choice as RecordValue).id)) &&
        question.choices.filter((choice) => (choice as RecordValue).is_correct).length === 1
    })
  }
  if (activity === 'vocab') {
    const formulas = course === 'calc-ab'
    const { practiceIds } = value
    if (!list(value.cards, 500) || !Array.isArray(practiceIds) ||
      (formulas ? practiceIds.length !== 0 : !list(practiceIds)) || !distinct(practiceIds)) return false
    const cardIds = value.cards.map((card) => object(card) && id(card.id) && text(card.prompt, 4000) &&
      text(card.answer, formulas ? 4000 : 240) &&
      (formulas ? card.kind === 'formula' || card.kind === 'concept' : card.kind === undefined) &&
      (card.aliases === undefined || (Array.isArray(card.aliases) && card.aliases.length <= 20 &&
        card.aliases.every(alias => text(alias, 240)) && distinct(card.aliases))) ? card.id : null)
    return !cardIds.includes(null) && distinct(cardIds) && practiceIds.every((key) => id(key) && cardIds.includes(key))
  }
  if (activity === 'numeric') {
    return course === 'calc-ab' && Object.keys(value).length === 1 && list(value.questions, 80) && value.questions.every(question => {
      if (!object(question) || !Object.keys(question).every(key => numericQuestionKeys.has(key)) ||
        !id(question.id) || !text(question.prompt, 8000) || !text(question.answer, 8000) ||
        (question.figure !== undefined && !approvedFigure(question.figure)) ||
        (question.promptBlocks !== undefined && !(list(question.promptBlocks, 20) && question.promptBlocks.every(approvedBlock)))) return false
      if (question.response === 'numeric') {
        return list(question.fields, 8) && question.fields.every(field =>
          object(field) && Object.keys(field).length === 1 && text(field.label, 240))
      }
      return (question.response === 'self-check' || question.response === 'expression') && question.fields === undefined
    })
  }
  if (!id(value.id) || !text(value.label, 240) || !list(value.parts, 8) || !list(value.criteria, 20) ||
      !optionalHttps(value.questionUrl) || !optionalHttps(value.rubricUrl) ||
      !optionalText(value.instructions, 2000) || !writtenRubric(value.rubric)) return false
  if (!value.parts.every((part) => object(part) && id(part.letter) && text(part.prompt, 8000) &&
       (part.pointValue === undefined || integer(part.pointValue, 20))) ||
      !distinct(value.parts.map((part) => (part as RecordValue).letter))) return false
  if (!value.criteria.every(writtenCriterion) ||
      !distinct(value.criteria.map((criterion) => (criterion as RecordValue).id))) return false
  if (activity === 'saq') return writtenPassage(value.passage)
  if (value.parts.length !== 1 || (value.parts[0] as RecordValue).letter !== 'response') return false
  if (activity === 'leq') return true
  return list(value.documents, 20) && value.documents.every((doc) => object(doc) && integer(doc.number, 99) &&
    text(doc.source, 4000) && (text(doc.content) || (doc.content === null && text(doc.image))) && optionalHttps(doc.image)) &&
    distinct(value.documents.map((doc) => (doc as RecordValue).number))
}

function packageIds(packet: StudyPackage): string[] {
  const { mcq, vocab, numeric, saq, leq, dbq, guide } = packet.activities
  return [
    ...(mcq?.questions.map((question) => question.id) ?? []),
    ...(vocab?.cards.map((card) => card.id) ?? []),
    ...(numeric?.questions.map((question) => question.id) ?? []),
    ...[saq?.id, leq?.id, dbq?.id].filter((value): value is string => !!value),
    // Unscored, but a reference belongs to one topic: a repeat anywhere is a collision.
    ...(guide?.practiceReferences?.map((reference) => reference.id) ?? []),
  ]
}

// Only a vocab card may appear in several packages, and only when course, prompt and answer
// are identical. Every other repeated ID is a collision with no safe grading owner.
function sharedVocabKey(packet: StudyPackage, key: string): string | null {
  const card = packet.activities.vocab?.cards.find((entry) => entry.id === key)
  return card ? JSON.stringify([packet.course, card.prompt, card.answer, [...(card.aliases ?? [])].sort()]) : null
}

function consistentOwners(keys: (string | null)[]) {
  return keys.length === 1 || (keys[0] !== null && keys.every((key) => key === keys[0]))
}

/**
 * `approved` packages must carry publicationApproved:true. `staged` candidates must carry exactly
 * publicationApproved:false and are tagged `staging`; they are only read from the explicit staging root.
 */
type Approval = 'approved' | 'staged'

function validNumericKeys(packet: StudyPackage, keys: unknown): keys is NonNullable<StudyPackage['numericAnswers']> {
  const graded = packet.activities.numeric?.questions.filter(question => question.response === 'numeric') ?? []
  if (!object(keys) || Object.keys(keys).length !== graded.length) return false
  return graded.every(question => {
    const fields = keys[question.id]
    return Array.isArray(fields) && fields.length === question.fields!.length &&
      fields.every(field => list(field, 12) && field.every(isNumericAnswer))
  })
}

async function readPackage(filename: string, course: string, topic: string, approval: Approval = 'approved'): Promise<StudyPackage | null> {
  try {
    if ((await stat(filename)).size > 1024 * 1024) return null
    const data: unknown = JSON.parse(await readFile(filename, 'utf8'))
    if (!object(data) || data.schemaVersion !== 1 || data.publicationApproved !== (approval === 'approved') ||
      data.course !== course || data.topic !== topic || !id(data.version) || !text(data.title, 240) ||
      !object(data.activities)) return null
    const entries = Object.entries(data.activities)
    if (!entries.length || entries.some(([activity, value]) => !isStudyActivity(activity) || !approvedActivity(activity, value, course))) return null
    const packet: StudyPackage = {
      course, topic, title: data.title, version: data.version, activities: data.activities as Partial<StudyActivities>,
      ...(approval === 'staged' ? { staging: true } : {}),
    }
    if (packet.activities.numeric || data.numericAnswers !== undefined) {
      if (!validNumericKeys(packet, data.numericAnswers)) return null
      packet.numericAnswers = data.numericAnswers
    }
    return distinct(packageIds(packet)) ? packet : null
  } catch {
    return null
  }
}

async function readPackageDirectory(directory: string, approval: Approval) {
  const courses = await readdir(directory, { withFileTypes: true }).catch(() => [])
  const nested = await Promise.all(courses.filter((entry) => entry.isDirectory() && courseKey.test(entry.name)).map(async (entry) => {
    const courseDirectory = path.join(directory, entry.name)
    const files = await readdir(courseDirectory, { withFileTypes: true }).catch(() => [])
    return Promise.all(files.filter((file) => file.isFile() && file.name.endsWith('.json') && topicKey.test(file.name.slice(0, -5)))
      .map((file) => readPackage(path.join(courseDirectory, file.name), entry.name, file.name.slice(0, -5), approval)))
  }))
  return nested.flat().filter((packet): packet is StudyPackage => packet !== null)
}

function ownersOf(packets: StudyPackage[]) {
  const owners = new Map<string, (string | null)[]>()
  packets.forEach((packet) => packageIds(packet).forEach((key) => owners.set(key, [...(owners.get(key) ?? []), sharedVocabKey(packet, key)])))
  return owners
}

// Reject colliding packages so server scoring never depends on directory order.
function withoutCollisions(packets: StudyPackage[]) {
  const owners = ownersOf(packets)
  return packets.filter((packet) => packageIds(packet).every((key) => consistentOwners(owners.get(key)!)))
}

export async function readApprovedStudyPackages(directory = contentRoot) {
  return withoutCollisions(await readPackageDirectory(directory, 'approved'))
}

/**
 * Validated unapproved candidates from an explicit staging root. The approved catalog always wins:
 * a staged topic that an approved package covers, a staged ID an approved package owns (other than an
 * identical shared vocab card), or a staged version that names an approved active or archived revision
 * is dropped. Only the staged package is dropped; approved packages are never affected by staging.
 */
export async function readStagedStudyPackages(directory: string, approved: StudyPackage[], archive = archiveRoot) {
  const candidates = withoutCollisions(await readPackageDirectory(directory, 'staged'))
  const covered = new Set(approved.map((packet) => packet.course + '/' + packet.topic))
  const versions = new Set(approved.map((packet) => packet.version))
  const owners = ownersOf(approved)
  const kept = candidates.filter((packet) => !covered.has(packet.course + '/' + packet.topic) && !versions.has(packet.version) &&
    packageIds(packet).every((key) => !owners.has(key) || consistentOwners([...owners.get(key)!, sharedVocabKey(packet, key)])))
  const archived = await Promise.all(kept.map((packet) => readApprovedStudyRevision(packet.course, packet.topic, packet.version, archive)))
  return kept.filter((_, index) => archived[index] === null)
}

/**
 * The staging root is read only when GETA5_V2_STAGING_CONTENT=1 and GETA5_V2_STAGING_CONTENT_DIR is an
 * absolute path outside the approved content and archive folders. Both are server-only variables.
 */
export function stagingContentRoot(env: Record<string, string | undefined> = process.env): string | null {
  const value = env.GETA5_V2_STAGING_CONTENT_DIR
  if (env.GETA5_V2_STAGING_CONTENT !== '1' || !value || !path.isAbsolute(value)) return null
  const resolved = path.resolve(value)
  const overlaps = (root: string) => resolved === root || resolved.startsWith(root + path.sep) || root.startsWith(resolved + path.sep)
  return overlaps(contentRoot) || overlaps(archiveRoot) ? null : resolved
}

let published: ReturnType<typeof readApprovedStudyPackages> | undefined
let staged: { root: string; packets: Promise<StudyPackage[]> } | undefined
const courseEnabled = (course: string) => course === 'calc-ab' ? usesCalcAbCourse()
  : !isHistoryReleaseCourse(course) || usesHistoryCourses()

export async function getServerStudyPackages() {
  const development = process.env.NODE_ENV === 'development'
  const catalog = await (development ? readApprovedStudyPackages() : (published ??= readApprovedStudyPackages()))
  const approved = catalog.filter(packet => courseEnabled(packet.course))
  const root = stagingContentRoot()
  if (root && (development || staged?.root !== root)) staged = { root, packets: readStagedStudyPackages(root, approved) }
  const packets = root ? [...approved, ...(await staged!.packets)
    .filter(packet => !isHistoryReleaseCourse(packet.course) && courseEnabled(packet.course))] : approved
  if ((process.env.NODE_ENV === 'production' && process.env.GETA5_V2_STAGING_CONTENT !== '1') || packets.some((packet) =>
    (packet.course === 'world' && packet.topic === '1.1') ||
    packageIds(packet).some((key) => packageIds(stagingStudyPackage).includes(key)))) return packets
  return [...packets, stagingStudyPackage]
}

export function chooseStudyMaterial(packets: StudyPackage[], scope: StudyScope, activity: StudyActivity, requestedTopic?: string, preferredTopic?: string) {
  const selected = scope.topics.flatMap((topic) => packets.filter((packet) => packet.course === scope.course && packet.topic === topic))
  const available = selected.filter((packet) => !!packet.activities[activity])
  const current = requestedTopic
    ? available.find((packet) => packet.topic === requestedTopic) ?? null
    : available.find((packet) => packet.topic === preferredTopic) ?? available[0] ?? null
  const topics: StudyTopic[] = available.map(({ course, topic, title, version, staging }) => ({ course, topic, title, version, staging }))
  return { current, topics, unavailable: scope.topics.filter((topic) => !available.some((packet) => packet.topic === topic)) }
}

export async function readApprovedStudyRevision(course: string, topic: string, version: string, directory = archiveRoot) {
  if (!courseKey.test(course) || !topicKey.test(topic) || !itemKey.test(version)) return null
  try {
    const courseDirectory = path.join(directory, course)
    const topicDirectory = path.join(courseDirectory, topic)
    const filename = path.join(topicDirectory, version + '.json')
    if (!(await lstat(courseDirectory)).isDirectory() || !(await lstat(topicDirectory)).isDirectory() ||
        !(await lstat(filename)).isFile()) return null
    const packet = await readPackage(filename, course, topic)
    return packet?.version === version ? packet : null
  } catch {
    return null
  }
}

export async function resolveVersionedStudyItem(
  itemId: string, version: string | undefined, active: StudyPackage[], directory = archiveRoot,
  courseEnabled: (course: string) => boolean = () => true,
) {
  if (version !== undefined && !itemKey.test(version)) return undefined
  const matches = active.flatMap((packet) => {
    if (!courseEnabled(packet.course) || (version !== undefined && packet.version !== version)) return []
    const item = findServerStudyItem(packet, itemId)
    return item ? [{ item, key: sharedVocabKey(packet, itemId) }] : []
  })
  // Identical shared vocab grades the same everywhere; any other repeat is ambiguous.
  if (matches.length) return consistentOwners(matches.map(({ key }) => key)) ? matches[0].item : undefined
  if (version === undefined) return undefined

  const courses = await readdir(directory, { withFileTypes: true }).catch(() => [])
  const nested = await Promise.all(courses.filter(entry =>
    entry.isDirectory() && courseKey.test(entry.name) && courseEnabled(entry.name)).map(async ({ name: course }) => {
    const topics = await readdir(path.join(directory, course), { withFileTypes: true }).catch(() => [])
    return Promise.all(topics.filter((entry) => entry.isDirectory() && topicKey.test(entry.name)).map(async ({ name: topic }) => {
      const packet = await readApprovedStudyRevision(course, topic, version, directory)
      return packet ? findServerStudyItem(packet, itemId) : undefined
    }))
  }))
  const items = nested.flat().filter((item) => item !== undefined)
  // Ambiguous archives do not get to choose which answer keys to use.
  return items.length === 1 ? items[0] : undefined
}

export async function getServerStudyItem(itemId: string, version?: string) {
  return resolveVersionedStudyItem(itemId, version, await getServerStudyPackages(), archiveRoot, courseEnabled)
}

export async function resolveStudyMaterial(scope: StudyScope, activity: StudyActivity, requestedTopic?: string, revision?: string | null, preferredTopic?: string) {
  const active = chooseStudyMaterial(await getServerStudyPackages(), scope, activity, requestedTopic, revision === undefined ? preferredTopic : undefined)
  if (revision === undefined) return { ...active, archived: false }
  if (revision && active.current?.version === revision) return { ...active, archived: false }
  const topic = requestedTopic ?? (scope.topics.length === 1 ? scope.topics[0] : undefined)
  const packet = revision && topic && scope.topics.includes(topic) && courseEnabled(scope.course)
    ? await readApprovedStudyRevision(scope.course, topic, revision) : null
  if (!packet?.activities[activity]) return { ...active, current: null, archived: false }
  return { ...active, current: packet, archived: true, unavailable: active.unavailable.filter((entry) => entry !== packet.topic) }
}

export async function getServerAssignableMcqs(course: string, topics: string[]) {
  return (await getServerStudyPackages()).filter((packet) => packet.course === course && topics.includes(packet.topic)).flatMap(assignableMcqs)
}

export function buildMixedVocab(packets: StudyPackage[], scope: StudyScope, includeWordBank: boolean) {
  const selected = scope.topics.flatMap(topic => packets.filter(packet =>
    packet.course === scope.course && packet.topic === topic && packet.activities.vocab))
  if (selected.length < 2) return undefined

  const cards = new Map<string, VocabContent['cards'][number]>()
  const sources = new Map<string, MixedVocab['sources'][string]>()
  for (const { topic, version, activities } of selected) {
    const vocab = activities.vocab!
    for (const id of vocab.practiceIds) {
      if (!sources.has(id)) sources.set(id, { topic, version })
    }
    for (const card of vocab.cards) if (!cards.has(card.id)) cards.set(card.id, card)
  }
  const practiceIds = [...sources.keys()]
  const version = 'mixed-' + createHash('sha256')
    .update(JSON.stringify(selected.map(packet => [packet.topic, packet.version]))).digest('hex')
  return {
    content: {
      cards: [...cards.values()].filter(card => includeWordBank || sources.has(card.id)),
      practiceIds,
    },
    scope: { version, topics: selected.map(packet => packet.topic), sources: Object.fromEntries(sources) } satisfies MixedVocab,
  }
}
