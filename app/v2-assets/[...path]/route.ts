import { readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import { selectV2Asset } from '@/lib/v2/shell'

const mediaTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.avif': 'image/avif', '.gif': 'image/gif', '.woff2': 'font/woff2',
}

export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  if (process.env.NODE_ENV !== 'development' && process.env.GETA5_V2_ENABLED !== '1') {
    return new Response(null, { status: 404 })
  }
  const asset = selectV2Asset((await params).path)
  if (!asset) return new Response(null, { status: 404 })

  try {
    const root = await realpath(path.join(process.cwd(), 'docs/design'))
    const file = await realpath(path.join(root, asset))
    if (!file.startsWith(root + path.sep)) return new Response(null, { status: 404 })
    return new Response(new Uint8Array(await readFile(file)), {
      headers: {
        'Content-Type': mediaTypes[path.extname(asset).toLowerCase()] ?? 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=300',
      },
    })
  } catch {
    return new Response(null, { status: 404 })
  }
}
