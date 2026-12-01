import analytics from './analytics.js'
import { flushSentry } from './sentry.js'

/**
 * Work to finish after the HTTP response is sent (via Vercel's `waitUntil`):
 * run any jobs that are already due and flush telemetry.
 */
export async function afterResponse(runtime, { processJobs = true } = {}) {
  try {
    if (processJobs && runtime) {
      await runtime.queue.processDue({ timeBudgetMs: 20_000 })
    }
  } catch (error) {
    console.error('[ranger] processing due jobs failed', error)
  } finally {
    await Promise.allSettled([analytics.flush(), flushSentry()])
  }
}
