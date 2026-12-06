import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'

const bucket = 'geta5-release-catalog'
const sha256 = /^[a-f0-9]{64}$/
const maxDownloadBytes = 50 * 1024 * 1024
const maxBundleBytes = 2 * maxDownloadBytes
const releaseRoots = ['content/v2-study', 'content/v2-study-archive', 'public/study-media']
const activePackage = /^content\/v2-study\/([a-z][a-z0-9-]{0,31})\/([1-9]\d?\.[1-9]\d?)\.json$/
const archivedPackage = /^content\/v2-study-archive\/([a-z][a-z0-9-]{0,31})\/([1-9]\d?\.[1-9]\d?)\/([a-zA-Z0-9._-]{1,120})\.json$/
const media = /^public\/study-media\/([a-f0-9]{64})\.(jpg|png|gif)$/

function hash(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function parseJson(source) {
  try {
    return JSON.parse(source)
  } catch {
    throw new Error('The catalog contains invalid JSON.')
  }
}

function validateFiles(files) {
  if (!files.has('content/v2-study/world/1.1.json') || !files.has('content/v2-study/unit-written-links.json')) {
    throw new Error('The AP World catalog or written-question links are missing.')
  }

  for (const [path, bytes] of files) {
    const image = media.exec(path)
    if (image) {
      if (hash(bytes) !== image[1]) throw new Error('A study image does not match its recorded digest.')
      continue
    }
    const topic = activePackage.exec(path) ?? archivedPackage.exec(path)
    if (!topic && path !== 'content/v2-study/unit-written-links.json') {
      throw new Error('The catalog contains a file outside the release directories.')
    }
    const source = bytes.toString('utf8')
    const packet = parseJson(source)
    if (topic && (packet?.schemaVersion !== 1 || packet.publicationApproved !== true ||
        packet.course !== topic[1] || packet.topic !== topic[2] || (topic[3] && packet.version !== topic[3]))) {
      throw new Error('A study package is unapproved or does not match its release path.')
    }
    for (const [reference] of source.matchAll(/\/study-media\/[a-f0-9]{64}\.(?:jpg|png|gif)/g)) {
      if (!files.has('public' + reference)) throw new Error('The catalog is missing a referenced study image.')
    }
  }
}

async function readReleaseFiles(root, relativePath, files) {
  const entries = await readdir(join(root, relativePath), { withFileTypes: true })
  for (const entry of entries) {
    const path = relativePath + '/' + entry.name
    if (entry.isDirectory()) await readReleaseFiles(root, path, files)
    else if (entry.isFile()) files.set(path, await readFile(join(root, path)))
    else throw new Error('Release inputs must be regular files and directories.')
  }
}

async function pack(root, output) {
  if (!isAbsolute(output) || [process.cwd(), resolve(root)].some(directory => {
    const path = relative(directory, output)
    return !path || (path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path))
  })) {
    throw new Error('Choose an absolute output path outside the repository and release input.')
  }
  const files = new Map()
  for (const directory of releaseRoots) await readReleaseFiles(root, directory, files)
  validateFiles(files)
  const entries = [...files.keys()].sort().map(path => [path, files.get(path).toString('base64')])
  const json = Buffer.from(JSON.stringify(entries))
  if (json.length > maxBundleBytes) throw new Error('Release catalog exceeds the unpacked size limit.')
  const bytes = gzipSync(json)
  if (bytes.length > maxDownloadBytes) throw new Error('Release catalog exceeds the upload size limit.')
  await writeFile(output, bytes, { mode: 0o600, flag: 'wx' })
  console.log(`Packed ${files.size} files. SHA-256 ${hash(bytes)}`)
}

async function readBundle(response) {
  if (!response.ok || !response.body) throw new Error(`Private catalog download failed (HTTP ${response.status}).`)
  let length = 0
  const chunks = []
  for await (const chunk of response.body) {
    length += chunk.byteLength
    if (length > maxDownloadBytes) throw new Error('The catalog download exceeds the size limit.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, length)
}

async function prepare(env) {
  if (env.VERCEL_ENV === 'preview' || env.VERCEL_ENV === 'development') return
  if (env.GETA5_V2_ENABLED !== '1' || env.GETA5_V2_WORLD_LAUNCH !== '1' ||
      env.GETA5_V2_FULL_SWITCH === '1' || env.GETA5_V2_STAGING_CONTENT === '1') {
    throw new Error('Production requires the AP World launch settings with the full switch and staging content disabled.')
  }

  const digest = env.GETA5_RELEASE_CATALOG_SHA256
  if (!sha256.test(digest ?? '')) throw new Error('Set GETA5_RELEASE_CATALOG_SHA256 to a pinned catalog digest.')
  const origin = new URL(env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://invalid.example')
  const key = env.SUPABASE_SERVICE_ROLE_KEY
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(origin.origin) || !key) {
    throw new Error('The GetA5 Supabase production connection is missing.')
  }
  const url = new URL(`/storage/v1/object/authenticated/${bucket}/${digest}.json.gz`, origin)
  const response = await fetch(url, {
    headers: { apikey: key, Authorization: 'Bearer ' + key },
    redirect: 'error',
    signal: AbortSignal.timeout(60_000),
  })
  const bytes = await readBundle(response)
  if (hash(bytes) !== digest) throw new Error('The catalog download does not match its pinned digest.')

  const entries = parseJson(gunzipSync(bytes, { maxOutputLength: maxBundleBytes }).toString('utf8'))
  const files = new Map()
  for (const [path, body] of entries) {
    if (files.has(path)) throw new Error('A catalog file appears twice.')
    files.set(path, Buffer.from(body, 'base64'))
  }
  validateFiles(files)
  for (const [path, body] of files) {
    await mkdir(dirname(path), { recursive: true })
    try {
      await writeFile(path, body, { flag: 'wx' })
    } catch (error) {
      if (error.code !== 'EEXIST' || !(await readFile(path)).equals(body)) throw error
    }
  }
  console.log(`Prepared ${files.size} approved catalog files for build.`)
}

try {
  const [command, root, output] = process.argv.slice(2)
  if (command === 'pack' && root && output) await pack(root, output)
  else if (command === 'prepare') await prepare(process.env)
  else throw new Error('Usage: production-catalog.mjs pack <release directory> <absolute output path>, or prepare')
} catch (error) {
  console.error('GetA5 production catalog: ' + error.message)
  process.exitCode = 1
}
