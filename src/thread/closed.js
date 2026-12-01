import ms from 'ms'

import { CLOSE, MERGE, LOCK } from '../constants.js'
import { executeAction, getId } from '../util.js'
import getConfig from '../config.js'
import analytics from '../analytics.js'

export default (queue) => async (context) => {
  await Promise.all([
    queue.removeJob(getId(context, { action: CLOSE })),
    queue.removeJob(getId(context, { action: MERGE })),
    queue.removeJob(getId(context, { action: LOCK })),
  ])

  const config = await getConfig(context)

  if (!Array.isArray(config.closes)) return

  await Promise.allSettled(
    config.closes.map(async ({ action, delay = '30 days' } = {}) => {
      return executeAction(action, {
        [LOCK]: async () => {
          const job = await queue
            .createJob(
              context.issue({ installation_id: context.payload.installation.id, action: LOCK })
            )
            .setId(getId(context, { action: LOCK }))
            .delayUntil(Date.now() + ms(String(delay)))
            .save()

          analytics.track(() => ({
            userId: context.payload.installation.id,
            event: `Lock job created`,
            properties: { ...job.data, id: job.id },
          }))
          return job
        },
      })
    })
  )
}

export const process =
  (app) =>
  async ({ data: { installation_id, owner, repo, issue_number, number } }) => {
    const github = await app.auth(installation_id)
    return github.rest.issues.lock({ owner, repo, issue_number: issue_number || number })
  }
