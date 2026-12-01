import analytics from './analytics.js'
import { captureException } from './sentry.js'
import verifyPaymentPlan from './verify-payment-plan.js'
import { RETRY_ERROR_MESSAGE } from './queue/index.js'
import { MERGE, LOCK } from './constants.js'

import threadLabeled, { process as processThreadJob } from './thread/labeled.js'
import threadOpened from './thread/opened.js'
import threadClosed, { process as processLockJob } from './thread/closed.js'
import pullLabeled, { process as processMergeJob } from './pull/labeled.js'
import { deleteBranch, createTag } from './pull/merged.js'
import pullSynchronized from './pull/synchronized.js'
import commentDeleted from './comment/deleted.js'
import commentCreated from './comment/created.js'
import installationCreated from './installation/created.js'
import installationAdded from './installation/added.js'

/**
 * Wire the job processor onto the queue: every delayed job Ranger schedules
 * ends up here when it is due.
 */
export function registerJobProcessor(app, queue) {
  queue.process(async (job) => {
    analytics.track(() => ({
      userId: job.data.installation_id,
      event: `Processing job`,
      properties: job.data,
    }))

    switch (job.data.action) {
      case MERGE:
        return processMergeJob(app)(job)
      case LOCK:
        return processLockJob(app)(job)
      default:
        // COMMENT, CLOSE, OPEN
        return processThreadJob(app)(job)
    }
  })

  queue.on('succeeded', (job) => {
    app.log.debug(`Job ${job.id} succeeded`)
  })

  queue.on('failed', (job, err) => {
    if (err.message === RETRY_ERROR_MESSAGE) {
      return
    }
    app.log.error(
      `Job ${job.id} with data ${JSON.stringify(job.data)} failed with error ${err.message}`
    )
    captureException(
      err,
      job.data.owner ? { id: job.data.installation_id, username: job.data.owner } : undefined
    )
  })
}

/**
 * The Probot app. Pass `{ queue }` in the load options.
 */
export default function ranger(app, { queue } = {}) {
  if (!queue) throw new Error('Ranger must be loaded with a queue: probot.load(ranger, { queue })')

  registerJobProcessor(app, queue)

  function wrapPaymentCheck(fn) {
    return async (context) => {
      if (await verifyPaymentPlan(app, context)) {
        return fn(context)
      }
    }
  }

  function wrapSentry(fn) {
    return async (context) => {
      try {
        return await fn(context)
      } catch (error) {
        captureException(error, {
          id: context.payload.installation.id,
          username: context.payload.installation.account.login,
        })
        app.log.error(error)
      }
    }
  }

  // All pull requests are issues in GitHub REST V3
  app.on(
    ['issues.labeled', 'issues.unlabeled', 'pull_request.labeled', 'pull_request.unlabeled'],
    wrapPaymentCheck(threadLabeled(queue))
  )

  app.on(['issues.opened', 'pull_request.opened'], wrapPaymentCheck(threadOpened()))

  app.on(
    [
      'pull_request.labeled',
      'pull_request.unlabeled',
      'pull_request.synchronize',
      'pull_request_review.submitted',
    ],
    wrapPaymentCheck(pullLabeled(queue))
  )

  app.on(['issue_comment.created', 'issue_comment.edited'], wrapPaymentCheck(commentCreated()))

  app.on('pull_request.closed', wrapPaymentCheck(deleteBranch()))
  app.on('pull_request.closed', wrapPaymentCheck(createTag()))

  app.on(['pull_request.opened', 'pull_request.synchronize'], wrapPaymentCheck(pullSynchronized()))

  // Kill job when issue/pull is closed
  app.on(['issues.closed', 'pull_request.closed'], threadClosed(queue))

  app.on('issue_comment.deleted', commentDeleted(queue))

  app.on('installation.created', installationCreated(app))
  app.on(
    ['installation_repositories.added', 'installation.created'],
    wrapSentry(installationAdded(app))
  )
}
