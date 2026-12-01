import { getRuntime } from '../../src/runtime.js'
import { afterResponse } from '../../src/after-response.js'

/**
 * Invoked by Vercel Cron (see vercel.json) to run delayed jobs that are due:
 * auto-closing, re-opening, locking, delayed comments and merge-when-passing retries.
 */
export async function GET(request) {
  const secret = process.env.CRON_SECRET
  if (secret && request.headers.get('authorization') !== `Bearer ${secret}`) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let runtime
  try {
    runtime = await getRuntime()
  } catch (error) {
    return Response.json({ error: error.message }, { status: 503 })
  }

  const summary = await runtime.queue.processDue({ timeBudgetMs: 45_000 })
  await afterResponse(runtime, { processJobs: false })

  return Response.json({ ok: true, ...summary })
}
