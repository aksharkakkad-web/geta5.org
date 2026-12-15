import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'
import { getServerStudyPackages, stagingContentRoot } from './study-server'
import { isHttpsUrl, isOfficialReferenceUrl, topicKey, type StudyPackage, type WrittenActivity } from './study-types'
import { releasedQuestionPoints } from './released-frq-score'
import calcReleased from '@/docs/content/ap-calculus-ab/released-frq/catalog.json'
import worldArchivedPdfs from '@/docs/content/ap-world-history/archived-pdf-links.json'

export type ReleasedEntry = {
  kind: 'released'
  id: string
  activity: WrittenActivity | 'frq'
  label: string
  maxPoints: number
  formatLabel?: string
  formatNote?: string
  questionUrl: string
  rubricUrl: string
  questionPage?: number
  rubricPage?: number
}

type OriginalEntry = { kind: 'original'; id: string; activity: WrittenActivity; label: string; topic: string; revision: string }
export type UnitWrittenEntry = ReleasedEntry | OriginalEntry
export type UnitWrittenPractice = {
  units: { unit: string; entries: UnitWrittenEntry[] }[]
  staging: boolean
  allReleased?: ReleasedEntry[]
}

const manifestName = 'unit-written-links.json'
const unitIds = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
const identifier = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9][a-z0-9._:-]{0,119}$/i.test(value)
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const isPage = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 999
const approvedWorldArchivedPdfs = new Set(worldArchivedPdfs)
const calcPdfHosts = new Set(['apcentral.collegeboard.org', 'apstudents.collegeboard.org', 'secure-media.collegeboard.org'])

function isCalcReleasedPdf(value: unknown): value is string {
  if (!isHttpsUrl(value)) return false
  const url = new URL(value)
  return calcPdfHosts.has(url.hostname) && !url.port && url.pathname.endsWith('.pdf')
}

function isWorldReleasedPdf(value: unknown): value is string {
  return isOfficialReferenceUrl(value) || (typeof value === 'string' && approvedWorldArchivedPdfs.has(value))
}

function parseReleased(entry: Record<string, unknown>, activity: ReleasedEntry['activity'], id: string): ReleasedEntry | null {
  const { label, formatNote, questionUrl, rubricUrl, questionPage, rubricPage } = entry
  const validUrl = activity === 'frq' ? isCalcReleasedPdf : isWorldReleasedPdf
  if (typeof label !== 'string' || !label.trim() || label.length > 240 ||
    (formatNote !== undefined && (typeof formatNote !== 'string' || !formatNote.trim() || formatNote.length > 400)) ||
    !validUrl(questionUrl) || !validUrl(rubricUrl) ||
    (questionPage !== undefined && !isPage(questionPage)) || (rubricPage !== undefined && !isPage(rubricPage))) return null
  return { kind: 'released', id, activity, label, maxPoints: releasedQuestionPoints[activity], formatNote, questionUrl, rubricUrl, questionPage, rubricPage }
}

async function parseUnits(raw: unknown, staging: boolean): Promise<UnitWrittenPractice | null> {
  if (!record(raw) || raw.schemaVersion !== 1 || raw.course !== 'world' || raw.publicationApproved !== !staging ||
    !record(raw.units) || Object.keys(raw.units).length !== unitIds.length) return null

  const packages: StudyPackage[] = await getServerStudyPackages()
  const units: UnitWrittenPractice['units'] = []
  const identifiers = new Set<string>()
  for (const unit of unitIds) {
    const source = raw.units[unit]
    if (!record(source) || !Array.isArray(source.saqs)) return null
    if (Object.hasOwn(source, 'essays') && (!Array.isArray(source.essays) || Object.hasOwn(source, 'essay'))) return null
    const essays: unknown[] = Array.isArray(source.essays) ? source.essays : [source.essay]
    if (source.saqs.length === 0 || essays.length === 0) return null

    const entries: UnitWrittenEntry[] = []
    for (const [index, entry] of [...source.saqs, ...essays].entries()) {
      if (!record(entry) || !identifier(entry.id) || identifiers.has(entry.id)) return null
      const { id, activity, origin, topic, revision } = entry
      if ((activity !== 'saq' && activity !== 'dbq' && activity !== 'leq') ||
        (index < source.saqs.length) !== (activity === 'saq')) return null

      if (origin === 'college_board_released') {
        const released = parseReleased(entry, activity, id)
        if (!released) return null
        entries.push(released)
      } else if (origin === 'geta5_original' && activity === 'saq' && typeof topic === 'string' &&
        topicKey.test(topic) && topic.startsWith(unit + '.') && identifier(revision)) {
        const packet = packages.find((item) => item.course === 'world' && item.topic === topic &&
          item.version === revision && Boolean(item.staging) === staging)
        const saq = packet?.activities.saq
        if (!saq || saq.id !== id) return null
        entries.push({ kind: 'original', activity, id, label: saq.label, topic, revision })
      } else {
        return null
      }
      identifiers.add(id)
    }
    units.push({ unit, entries })
  }
  return { units, staging }
}

async function readManifest(directory: string, staging: boolean): Promise<UnitWrittenPractice | null> {
  const filename = path.join(directory, manifestName)
  try {
    const file = await lstat(filename)
    if (!file.isFile() || file.size > 64 * 1024) return null
    const raw: unknown = JSON.parse(await readFile(filename, 'utf8'))
    return await parseUnits(raw, staging)
  } catch {
    return null
  }
}

export function loadCalcReleasedPractice(): UnitWrittenPractice {
  const units = Array.from({ length: 8 }, (_, index) => ({ unit: String(index + 1), entries: [] as ReleasedEntry[] }))
  const items: ReleasedEntry[] = []
  const seen = new Set<string>()
  for (const item of calcReleased.items) {
    const form = item.form === 'form-b' ? ' Form B' : ''
    const formatNote = item.calculator === 'required' ? 'Calculator required'
      : item.calculator === 'not-permitted' ? 'No calculator' : undefined
    const entry = parseReleased({ ...item, label: `${item.year}${form} · Question ${item.question}`, formatNote }, 'frq', item.id)
    if (!entry || !identifier(item.id) || seen.has(item.id)) throw new Error('Invalid Calc AB released FRQ catalog')
    items.push(entry)
    seen.add(item.id)
    for (const unit of new Set(item.units)) {
      if (!Number.isInteger(unit) || unit < 1 || unit > units.length) throw new Error('Invalid Calc AB FRQ unit')
      units[unit - 1].entries.push(entry)
    }
  }
  return { units, allReleased: items, staging: false }
}

/** Reads released links only alongside version-pinned originals from the matching study catalog. */
let publishedWritten: Promise<UnitWrittenPractice | null> | undefined

export async function loadUnitWrittenPractice(): Promise<UnitWrittenPractice | null> {
  const publishedRoot = path.join(process.cwd(), 'content', 'v2-study')
  const approved = await (process.env.NODE_ENV === 'production'
    ? (publishedWritten ??= readManifest(publishedRoot, false))
    : readManifest(publishedRoot, false))
  if (approved) return approved
  const stagingRoot = stagingContentRoot()
  return stagingRoot ? readManifest(stagingRoot, true) : null
}
