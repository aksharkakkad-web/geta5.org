import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'
import { usesHistoryCourses } from './routes'
import { getServerStudyPackages } from './study-server'
import { isOfficialReferenceUrl, type WrittenActivity } from './study-types'
import { releasedQuestionPoints } from './released-frq-score'
import type { ReleasedQuestion } from './released-question'
import type { ReleasedEntry, UnitWrittenEntry, UnitWrittenPractice } from './unit-written'

export type HistoryReleaseCourse = 'gov' | 'apush'
type HistoryReleaseLink = {
  id: string
  label: string
  questionUrl: string
  rubricUrl: string
  points: number
  activity?: WrittenActivity
  topics?: string[]
  prerequisiteTopics?: string[]
}
export type HistoryReleaseUnit = {
  title: string
  intro: string
  released: HistoryReleaseLink[]
  videoProviders?: Record<string, string>
}

const topicCounts = { gov: [9, 15, 13, 10, 13], apush: [7, 8, 13, 14, 12, 14, 15, 15, 7] }
const writtenActivities = ['saq', 'dbq', 'leq'] as const
const govFormats = { 'Concept Application': 3, 'Quantitative Analysis': 4, 'SCOTUS Comparison': 4, 'Argument Essay': 6 } as const
const figureRoute = '/v2/study/written/stimulus/'
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const text = (value: unknown, max: number): value is string => typeof value === 'string' && !!value.trim() && value.length <= max
const itemId = /^[a-z0-9-]{1,120}$/
const figureName = /^(gov|apush)-[a-z0-9-]{1,120}\.png$/
const validActivity = (value: unknown): value is WrittenActivity => writtenActivities.some(activity => value === activity)

function unitTopics(course: HistoryReleaseCourse, unit: number) {
  return Array.from({ length: topicCounts[course][unit - 1] ?? 0 }, (_, index) => unit + '.' + (index + 1))
}

function validTopic(course: HistoryReleaseCourse, topic: unknown): topic is string {
  return typeof topic === 'string' && /^[1-9]\.[1-9]\d?$/.test(topic) && unitTopics(course, Number(topic[0])).includes(topic)
}

function validTopicList(value: unknown, matches: (topic: unknown) => boolean) {
  return value === undefined || (Array.isArray(value) && value.length > 0 && value.length <= 30 &&
    new Set(value).size === value.length && value.every(matches))
}

function officialPdf(value: unknown): value is string {
  if (!isOfficialReferenceUrl(value)) return false
  const url = new URL(value)
  return !url.port && url.pathname.startsWith('/media/pdf/') && url.pathname.endsWith('.pdf') && /^#page=[1-9]\d{0,2}$/.test(url.hash)
}

function govFormat(label: string): keyof typeof govFormats | undefined {
  return (Object.keys(govFormats) as (keyof typeof govFormats)[]).find(format => label.includes(' · ' + format + ' '))
}

function validUnit(raw: unknown, course: HistoryReleaseCourse, unit: number): raw is HistoryReleaseUnit {
  if (!record(raw) || !text(raw.title, 240) || !text(raw.intro, 4000) || !Array.isArray(raw.released) ||
    !raw.released.length || raw.released.length > 30) return false
  const topics = unitTopics(course, unit)
  if (raw.videoProviders !== undefined && (!record(raw.videoProviders) ||
    !Object.entries(raw.videoProviders).every(([topic, provider]) => topics.includes(topic) && text(provider, 240)))) return false
  const ids = new Set<string>()
  return raw.released.every(entry => {
    if (!record(entry) || typeof entry.id !== 'string' || !itemId.test(entry.id) ||
      !entry.id.startsWith(course + '-u' + unit + '-released-') || ids.has(entry.id) || !text(entry.label, 240) ||
      !officialPdf(entry.questionUrl) || !officialPdf(entry.rubricUrl) ||
      !validTopicList(entry.topics, topic => typeof topic === 'string' && topics.includes(topic)) ||
      !validTopicList(entry.prerequisiteTopics, topic => validTopic(course, topic) && !topics.includes(topic))) return false
    const format = course === 'gov' ? govFormat(entry.label) : undefined
    if (course === 'gov' ? entry.activity !== undefined || !format || entry.points !== govFormats[format]
      : !validActivity(entry.activity) || entry.points !== releasedQuestionPoints[entry.activity]) return false
    ids.add(entry.id)
    return true
  })
}

function directory(course: HistoryReleaseCourse) {
  return path.join(process.cwd(), 'content', 'v2-study', course)
}

async function readApprovedFile(filename: string, maxBytes: number) {
  try {
    const file = await lstat(filename)
    return file.isFile() && file.size <= maxBytes ? await readFile(filename) : null
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

async function readReleaseJson(filename: string, maxBytes: number): Promise<unknown> {
  const bytes = await readApprovedFile(filename, maxBytes)
  if (!bytes) return null
  try {
    return JSON.parse(bytes.toString('utf8')) as unknown
  } catch (error) {
    if (error instanceof SyntaxError) return null
    throw error
  }
}

export async function readHistoryReleaseUnit(course: HistoryReleaseCourse, unit: number): Promise<HistoryReleaseUnit | null> {
  if (!usesHistoryCourses() || !Number.isInteger(unit) || !unitTopics(course, unit).length) return null
  const value = await readReleaseJson(path.join(directory(course), 'unit-' + unit + '.json'), 64 * 1024)
  return validUnit(value, course, unit) ? value : null
}

function releasedEntry(course: HistoryReleaseCourse, link: HistoryReleaseLink): ReleasedEntry {
  const prerequisites = link.prerequisiteTopics ?? []
  return {
    kind: 'released', id: link.id, label: link.label, activity: link.activity ?? 'frq', maxPoints: link.points,
    ...(course === 'gov' ? { formatLabel: govFormat(link.label) } : {}),
    ...(prerequisites.length ? { formatNote: 'Review ' + (prerequisites.length === 1 ? 'Topic ' : 'Topics ') + prerequisites.join(', ') + ' first.' } : {}),
    questionUrl: link.questionUrl, rubricUrl: link.rubricUrl,
  }
}

export async function loadHistoryReleasedPractice(course: HistoryReleaseCourse): Promise<UnitWrittenPractice | null> {
  if (!usesHistoryCourses()) return null
  const releaseUnits = topicCounts[course].map((_, index) => index + 1)
  const [metadata, active] = await Promise.all([
    Promise.all(releaseUnits.map(unit => readHistoryReleaseUnit(course, unit))),
    getServerStudyPackages(),
  ])
  if (metadata.some(unit => !unit)) return null
  const packets = new Map(active.filter(packet => packet.course === course && !packet.staging).map(packet => [packet.topic, packet]))
  if (releaseUnits.some(unit => unitTopics(course, unit).some(topic => !packets.has(topic)))) return null
  const units = releaseUnits.map((unit): UnitWrittenPractice['units'][number] => {
    const entries: UnitWrittenEntry[] = unitTopics(course, unit).flatMap(topic => {
      const packet = packets.get(topic)!
      return writtenActivities.flatMap(activity => {
        const task = packet.activities[activity]
        return task ? [{ kind: 'original' as const, activity, id: task.id, label: task.label, topic, revision: packet.version }] : []
      })
    })
    entries.push(...metadata[unit - 1]!.released.map(link => releasedEntry(course, link)))
    return { unit: String(unit), entries }
  })
  return { units, staging: false }
}

function validStimulus(block: unknown, entryId: string) {
  if (!record(block)) return false
  if (block.type === 'markdown') return text(block.markdown, 16000)
  if (block.type === 'figure') {
    const image = block.figure
    if (!record(image) || !text(image.src, 240) || !image.src.startsWith(figureRoute)) return false
    const filename = image.src.slice(figureRoute.length)
    return figureName.test(filename) && (filename === entryId + '.png' || filename.startsWith(entryId + '-')) &&
      text(image.alt, 1000) && (image.caption === undefined || text(image.caption, 3000)) &&
      (image.description === undefined || text(image.description, 16000))
  }
  if (block.type !== 'table' || !Array.isArray(block.columns) || !Array.isArray(block.rows)) return false
  const columnCount = block.columns.length
  return columnCount >= 2 && columnCount <= 10 && block.columns.every(cell => text(cell, 1000)) &&
    block.rows.length > 0 && block.rows.length <= 100 && block.rows.every(row =>
      Array.isArray(row) && row.length === columnCount && row.every(cell => text(cell, 1000)))
}

function expectedParts(entry: ReleasedEntry) {
  if (entry.activity === 'leq' || entry.activity === 'dbq' || entry.formatLabel === 'Argument Essay') return ['Essay']
  if (entry.formatLabel === 'Quantitative Analysis') return ['A', 'B', 'C', 'D']
  return ['A', 'B', 'C']
}

async function readHistoryManifest(course: HistoryReleaseCourse) {
  const value = await readReleaseJson(path.join(directory(course), 'released-questions.json'), 512 * 1024)
  return record(value) ? value : null
}

export async function loadHistoryReleasedQuestion(course: HistoryReleaseCourse, entry: ReleasedEntry): Promise<ReleasedQuestion | undefined> {
  if (!usesHistoryCourses() || !itemId.test(entry.id) || !entry.id.startsWith(course + '-')) return
  const questions = await readHistoryManifest(course)
  const value = questions && Object.hasOwn(questions, entry.id) ? questions[entry.id] : undefined
  if (!record(value) || value.questionUrl !== entry.questionUrl || value.title !== entry.label ||
    (value.instructions !== undefined && !text(value.instructions, 4000)) ||
    (value.sourceLinkLabel !== undefined && !text(value.sourceLinkLabel, 100)) ||
    (value.stimulus !== undefined && (!Array.isArray(value.stimulus) || !value.stimulus.length ||
      value.stimulus.length > 30 || !value.stimulus.every(block => validStimulus(block, entry.id))))) return
  const labels = expectedParts(entry)
  if (!Array.isArray(value.parts) || value.parts.length !== labels.length ||
    !value.parts.every((part, index) => record(part) && part.label === labels[index] && text(part.prompt, 8000))) return
  const { title, parts, instructions, stimulus, sourceLinkLabel } = value as ReleasedQuestion
  return { title, parts, instructions, stimulus, sourceLinkLabel }
}

export async function readHistoryReleasedFigure(filename: string): Promise<Buffer | null> {
  if (!usesHistoryCourses()) return null
  const match = figureName.exec(filename)
  if (!match) return null
  const course = match[1] as HistoryReleaseCourse
  const unit = /^u([1-9])-released-/.exec(filename.slice(course.length + 1))?.[1]
  const metadata = unit ? await readHistoryReleaseUnit(course, Number(unit)) : null
  if (!metadata) return null
  const entry = metadata.released.find(({ id }) => filename === id + '.png' || filename.startsWith(id + '-'))
  if (!entry) return null
  const question = await loadHistoryReleasedQuestion(course, releasedEntry(course, entry))
  if (!question?.stimulus?.some(block => block.type === 'figure' && block.figure.src === figureRoute + filename)) return null
  return readApprovedFile(path.join(directory(course), 'frq-figures', filename), 8 * 1024 * 1024)
}
