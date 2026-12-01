import { getMissingConfig } from '../src/runtime.js'
import { getRedisUrl } from '../src/queue/index.js'

export function GET() {
  const missing = getMissingConfig()
  const queue = getRedisUrl() ? 'redis' : 'memory'
  const ok = missing.length === 0 && queue === 'redis'

  return Response.json(
    {
      status: ok ? 'OK' : 'MISCONFIGURED',
      missing: [...missing, ...(queue === 'redis' ? [] : ['REDIS_URL'])],
      queue,
      cron: Boolean(process.env.CRON_SECRET),
      commit: process.env.VERCEL_GIT_COMMIT_SHA || null,
    },
    { status: ok ? 200 : 503 }
  )
}
