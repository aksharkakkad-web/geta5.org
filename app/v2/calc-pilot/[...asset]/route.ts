import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { stagingContentRoot } from '@/lib/v2/study-server'

const contentTypes = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  png: 'image/png',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  txt: 'text/plain; charset=utf-8',
} as const

const policy = [
  "default-src 'none'",
  "img-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  'frame-src https://www.youtube-nocookie.com',
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

function previewAsset(parts: string[]) {
  if (parts.length === 1 && /^(?:5\.[45]|unit-[1-8]|course|bank|formulas)\.html$/.test(parts[0])) return 'html'
  if (parts.length === 1 && parts[0] === 'calc-notation.js') return 'js'
  if (parts.length === 2 && parts[0] === 'images' && /^[a-f\d]{64}\.png$/.test(parts[1])) return 'png'
  if (parts.length === 2 && parts[0] === 'katex' && parts[1] === 'katex.min.css') return 'css'
  if (parts.length === 2 && parts[0] === 'mathlive' && parts[1] === 'mathlive.min.mjs') return 'js'
  if (parts.length === 2 && parts[0] === 'mathlive' && parts[1] === 'LICENSE.txt') return 'txt'
  if (parts.length === 3 && parts[0] === 'mathlive' && parts[1] === 'fonts' && /^KaTeX_[\w-]+\.woff2$/.test(parts[2])) return 'woff2'
  if (parts.length === 3 && parts[0] === 'katex' && parts[1] === 'fonts') {
    const extension = /^KaTeX_[\w-]+\.(woff2?|ttf)$/.exec(parts[2])?.[1]
    return extension as 'woff' | 'woff2' | 'ttf' | undefined
  }
}

export async function GET(_request: Request, { params }: { params: Promise<{ asset: string[] }> }) {
  const directory = process.env.NODE_ENV === 'development' ? stagingContentRoot() : null
  const { asset } = await params
  const kind = previewAsset(asset)
  if (!directory || !kind) return new Response(null, { status: 404 })

  try {
    const contents = await readFile(path.join(directory, ...asset))
    return new Response(new Uint8Array(contents), {
      headers: {
        'Content-Type': contentTypes[kind],
        'Content-Security-Policy': policy,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Response(null, { status: 404 })
    throw error
  }
}
