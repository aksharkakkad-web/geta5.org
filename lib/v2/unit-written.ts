import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'
import { getServerStudyPackages, stagingContentRoot } from './study-server'
import { isOfficialReferenceUrl, topicKey, type StudyPackage, type WrittenActivity } from './study-types'

type ReleasedEntry = {
  kind: 'released'
  id: string
  activity: WrittenActivity
  label: string
  formatNote?: string
  questionUrl: string
  rubricUrl: string
  questionPage?: number
  rubricPage?: number
}

type OriginalEntry = { kind: 'original'; id: string; activity: 'saq'; label: string; topic: string; revision: string }
export type UnitWrittenEntry = ReleasedEntry | OriginalEntry
export type UnitWrittenPractice = {
  units: { unit: string; entries: UnitWrittenEntry[] }[]
  staging: boolean
}

const manifestName = 'unit-written-links.json'
const unitIds = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
const identifier = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9][a-z0-9._:-]{0,119}$/i.test(value)
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const isPage = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 999

function parseReleased(entry: Record<string, unknown>, activity: WrittenActivity, id: string): ReleasedEntry | null {
  const { label, formatNote, questionUrl, rubricUrl, questionPage, rubricPage } = entry
  if (typeof label !== 'string' || !label.trim() || label.length > 240 ||
    (formatNote !== undefined && (typeof formatNote !== 'string' || !formatNote.trim() || formatNote.length > 400)) ||
    !isOfficialReferenceUrl(questionUrl) || !isOfficialReferenceUrl(rubricUrl) ||
    (questionPage !== undefined && !isPage(questionPage)) || (rubricPage !== undefined && !isPage(rubricPage))) return null
  return { kind: 'released', id, activity, label, formatNote, questionUrl, rubricUrl, questionPage, rubricPage }
}

async function parseUnits(raw: unknown, staging: boolean): Promise<UnitWrittenPractice | null> {
  if (!record(raw) || raw.schemaVersion !== 1 || raw.course !== 'world' || raw.publicationApproved !== !staging ||
    !record(raw.units) || Object.keys(raw.units).length !== unitIds.length) return null

  const packages: StudyPackage[] = await getServerStudyPackages()
  const units: UnitWrittenPractice['units'] = []
  const identifiers = new Set<string>()
  for (const unit of unitIds) {
    const source = raw.units[unit]
    if (!record(source) || !Array.isArray(source.saqs) || source.saqs.length !== 2) return null

    const entries: UnitWrittenEntry[] = []
    for (const [index, entry] of [...source.saqs, source.essay].entries()) {
      if (!record(entry) || !identifier(entry.id) || identifiers.has(entry.id)) return null
      const { id, activity, origin, topic, revision } = entry
      if ((activity !== 'saq' && activity !== 'dbq' && activity !== 'leq') ||
        (index < 2) !== (activity === 'saq')) return null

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

/** Reads released links only alongside version-pinned originals from the matching study catalog. */
export async function loadUnitWrittenPractice(): Promise<UnitWrittenPractice | null> {
  const approved = await readManifest(path.join(process.cwd(), 'content', 'v2-study'), false)
  if (approved) return approved
  const stagingRoot = stagingContentRoot()
  return stagingRoot ? readManifest(stagingRoot, true) : null
}
