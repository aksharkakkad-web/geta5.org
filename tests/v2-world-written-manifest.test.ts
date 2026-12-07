import archivedPdfs from '@/docs/content/ap-world-history/archived-pdf-links.json'
import { lstat, readFile } from 'node:fs/promises'
import { loadUnitWrittenPractice } from '@/lib/v2/unit-written'

jest.mock('node:fs/promises', () => ({ lstat: jest.fn(), readFile: jest.fn() }))
jest.mock('@/lib/v2/study-server', () => ({
  getServerStudyPackages: async () => [],
  stagingContentRoot: () => null,
}))

function question(id: string, activity: 'saq' | 'dbq' | 'leq') {
  return {
    id, activity, label: id, origin: 'college_board_released',
    questionUrl: 'https://apcentral.collegeboard.org/question.pdf',
    rubricUrl: 'https://apcentral.collegeboard.org/rubric.pdf',
    questionPage: 2, rubricPage: 3,
  }
}

function load(unitOne: Record<string, unknown>) {
  const units = Object.fromEntries(Array.from({ length: 9 }, (_, index) => {
    const unit = index + 1
    return [unit, index === 0 ? unitOne : { saqs: [question('saq-' + unit, 'saq')], essay: question('leq-' + unit, 'leq') }]
  }))
  const manifest = JSON.stringify({ schemaVersion: 1, course: 'world', publicationApproved: true, units })
  jest.mocked(lstat).mockResolvedValue({ isFile: () => true, size: manifest.length } as Awaited<ReturnType<typeof lstat>>)
  jest.mocked(readFile).mockResolvedValue(manifest)
  return loadUnitWrittenPractice()
}

const saqs = ['world-saq-a', 'world-saq-b', 'world-saq-c'].map(id => question(id, 'saq'))
const essays = [question('world-dbq-a', 'dbq'), question('world-leq-a', 'leq')]

test('the expanded World manifest and the previous singleton essay format can coexist', async () => {
  const practice = await load({ saqs, essays })
  expect(practice?.units[0].entries.map(entry => entry.activity)).toEqual(['saq', 'saq', 'saq', 'dbq', 'leq'])
  expect(practice?.units[1].entries.map(entry => entry.activity)).toEqual(['saq', 'leq'])
})

test('one question keeps one identity and can only appear in the correct list', async () => {
  await expect(load({ saqs: [...saqs, saqs[0]], essays })).resolves.toBeNull()
  await expect(load({ saqs, essays: [...essays, question('different', 'saq')] })).resolves.toBeNull()
  await expect(load({ saqs, essays, essay: essays[0] })).resolves.toBeNull()
})

test('historical links permit only the specific reviewed archive snapshots', async () => {
  const historical = { ...essays[0], questionUrl: archivedPdfs[0], rubricUrl: archivedPdfs[1] }
  await expect(load({ saqs, essays: [historical] })).resolves.not.toBeNull()
  await expect(load({ saqs, essays: [{ ...historical, questionUrl: archivedPdfs[0] + '?redirect=1' }] })).resolves.toBeNull()
})
