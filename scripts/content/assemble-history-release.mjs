import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'

const topicCounts = {
  gov: [9, 15, 13, 10, 13],
  apush: [7, 8, 13, 14, 12, 14, 15, 15, 7],
}
const catalogRoots = ['content/v2-study', 'content/v2-study-archive', 'public/study-media']
const readJson = async path => JSON.parse(await readFile(path, 'utf8'))

async function copyBaseline(base, output) {
  for (const folder of catalogRoots) {
    const source = join(base, folder)
    const destination = join(output, folder)
    try {
      await cp(source, destination, { recursive: true, errorOnExist: true, force: false })
    } catch (error) {
      if (error.code !== 'ENOENT' || folder !== 'content/v2-study-archive') throw error
      await mkdir(destination, { recursive: true })
    }
  }
}

async function addCourse(output, course, staged, released) {
  const dir = join(output, 'content/v2-study', course)
  await mkdir(dir)
  for (const [index, count] of topicCounts[course].entries()) {
    const unit = index + 1
    await cp(join(staged, course + '-unit-' + unit + '.json'), join(dir, 'unit-' + unit + '.json'), { force: false, errorOnExist: true })
    for (let number = 1; number <= count; number++) {
      const topic = unit + '.' + number
      const file = topic + '.json'
      const packet = await readJson(join(staged, course, file))
      const stagingPrefix = course + '-' + topic + '-staging-'
      if (packet.course !== course || packet.topic !== topic || packet.publicationApproved !== false ||
          !packet.version?.startsWith(stagingPrefix) || !/^[a-f0-9]{16}$/.test(packet.version.slice(stagingPrefix.length))) {
        throw new Error('Unexpected preview packet for ' + course + ' ' + topic)
      }
      const version = course + '-' + topic + '-' + packet.version.slice(stagingPrefix.length)
      await writeFile(join(dir, file), JSON.stringify({ ...packet, publicationApproved: true, version }) + '\n', { flag: 'wx' })
    }
  }
  await cp(join(released, 'questions.json'), join(dir, 'released-questions.json'), { force: false, errorOnExist: true })
  await cp(join(released, 'figures'), join(dir, 'frq-figures'), { recursive: true, force: false, errorOnExist: true })
}

try {
  const args = process.argv.slice(2)
  if (args.length !== 6 || !args.every(isAbsolute)) {
    throw new Error('Usage: assemble-history-release.mjs <baseline> <gov-stage> <apush-stage> <gov-frqs> <apush-frqs> <new-output-dir> (absolute paths)')
  }
  const [baseline, govStage, apushStage, govFrqs, apushFrqs, output] = args
  await mkdir(output, { mode: 0o700 })
  await copyBaseline(baseline, output)
  await addCourse(output, 'gov', govStage, govFrqs)
  await addCourse(output, 'apush', apushStage, apushFrqs)
  console.log('Assembled 165 approved topic packages with native released FRQs for two courses.')
} catch (error) {
  console.error('History release catalog: ' + error.message)
  process.exitCode = 1
}
