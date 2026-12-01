/*
 * Local development server that mimics the Vercel deployment:
 *   - serves ./public
 *   - routes /api/* to the same handlers Vercel runs
 *   - runs the job processor every few seconds (Vercel uses a cron for this)
 *   - optionally forwards webhooks from smee.io when WEBHOOK_PROXY_URL is set
 *
 * Alternatively, use `vercel dev`.
 */
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { Readable } from 'node:stream'

const PORT = Number(process.env.PORT) || 3000
const PUBLIC_DIR = join(import.meta.dirname, '..', 'public')

const routes = {
  '/api/github/webhooks': () => import('../api/github/webhooks.js'),
  '/api/cron/process-jobs': () => import('../api/cron/process-jobs.js'),
  '/api/health': () => import('../api/health.js'),
  '/health': () => import('../api/health.js'),
  '/api/feedback': () => import('../api/feedback.js'),
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff': 'font/woff',
}

async function serveStatic(pathname, res) {
  const safe = normalize(pathname).replace(/^(\.\.[/\\])+/, '')
  for (const candidate of [safe, `${safe}.html`, join(safe, 'index.html')]) {
    const file = join(PUBLIC_DIR, candidate)
    if (!file.startsWith(PUBLIC_DIR)) break
    const info = await stat(file).catch(() => null)
    if (info?.isFile()) {
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' })
      return res.end(await readFile(file))
    }
  }
  res.writeHead(404).end('Not found')
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)
  const load = routes[url.pathname]
  if (!load) return serveStatic(url.pathname, res)

  try {
    const mod = await load()
    const handler = mod[req.method]
    if (!handler) return res.writeHead(405).end()

    const request = new Request(url, {
      method: req.method,
      headers: req.headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : Readable.toWeb(req),
      duplex: 'half',
    })
    const response = await handler(request)
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch (error) {
    console.error(error)
    res.writeHead(500).end()
  }
})

server.listen(PORT, async () => {
  console.log(`Ranger dev server on http://localhost:${PORT}`)

  if (process.env.WEBHOOK_PROXY_URL) {
    const { default: SmeeClient } = await import('smee-client')
    const smee = new SmeeClient({
      source: process.env.WEBHOOK_PROXY_URL,
      target: `http://localhost:${PORT}/api/github/webhooks`,
      logger: console,
    })
    smee.start()
  }

  const { getRuntime } = await import('../src/runtime.js')
  setInterval(async () => {
    try {
      const { queue } = await getRuntime()
      const summary = await queue.processDue()
      if (summary.processed) console.log('[jobs]', summary)
    } catch (error) {
      if (error.code !== 'MISSING_CONFIG') console.error('[jobs]', error)
    }
  }, 5000).unref()
})
