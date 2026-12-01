import ms from 'ms'

import { getId } from '../util.js'
import getConfig from '../config.js'
import { MERGE, PULL_REQUEST_MERGE_DELAY, STATUS, STATE, CONCLUSION } from '../constants.js'
import analytics from '../analytics.js'
import { labelsByAction } from '../thread/util.js'
import { getPullRequest } from '../api.js'
import { RETRY_ERROR_MESSAGE } from '../queue/index.js'

const RETRY_PERIOD = ms('1m')
const RETRY_HORIZON = ms('3h')

const methods = ['merge', 'squash', 'rebase']

export class Retry extends Error {
  constructor() {
    super(RETRY_ERROR_MESSAGE)
  }
}

export default (queue) => async (context) => {
  const ID = getId(context, { action: MERGE })

  const thread = context.payload.pull_request

  if (thread.state === 'closed') {
    return
  }

  const jobExists = await queue.getJob(ID)

  if (jobExists) {
    // restart job if new label event occurs
    await queue.removeJob(ID)
  }

  const config = await getConfig(context)
  const actionableLabels = (thread.labels || []).filter(labelsByAction(config, MERGE))

  if (actionableLabels.length) {
    const method = actionableLabels.find(({ name }) => name.match(/rebase/i))
      ? 'rebase'
      : actionableLabels.find(({ name }) => name.match(/squash/i))
        ? 'squash'
        : 'merge'

    const job = await queue
      .createJob(
        context.pullRequest({
          installation_id: context.payload.installation.id,
          action: MERGE,
          method,
        })
      )
      .setId(ID)
      // https://github.com/reporanger/feedback/issues/1
      .delayUntil(Date.now() + PULL_REQUEST_MERGE_DELAY)
      .retries(RETRY_HORIZON / RETRY_PERIOD)
      .backoff('fixed', RETRY_PERIOD)
      .save()

    analytics.track(() => ({
      userId: context.payload.installation.id,
      event: `Merge job created`,
      properties: { ...job.data, id: job.id },
    }))
    return job
  }

  // If closable labels are removed, delete job for this pull
  return queue.removeJob(ID)
}

export const process =
  (app) =>
  async ({ data: { installation_id, owner, repo, number, pull_number, method = 'merge' } }) => {
    // TODO change this to just use number
    const the_number = pull_number || number

    const github = await app.auth(installation_id)

    // Don't retry if auth or fetch fail
    const pull = await getPullRequest(github, { owner, repo, pull_number: the_number })

    const isMergeable = pull.mergeable && !pull.merged && pull.mergeable_state === STATUS.CLEAN

    analytics.track(() => ({
      userId: installation_id,
      event: `Merge job processing`,
      properties: {
        owner,
        repo,
        number,
        method,
        mergeable: pull.mergeable,
        mergeable_state: pull.mergeable_state,
      },
    }))

    if (isMergeable) {
      const sha = pull.head.sha
      const ref = sha
      const {
        data: { state, statuses },
      } = await github.rest.repos.getCombinedStatusForRef({ owner, repo, ref })

      // If no CI is set up, state is pending but statuses === []
      const okStatus = state === STATE.SUCCESS || (state === STATE.PENDING && statuses.length === 0)
      if (!okStatus) {
        throw new Retry()
      }

      const {
        data: { total_count, check_suites },
      } = await github.rest.checks.listSuitesForRef({ owner, repo, ref })

      if (
        total_count > 0 &&
        check_suites.find(
          (s) =>
            s.conclusion !== CONCLUSION.SUCCESS &&
            s.conclusion !== CONCLUSION.NEUTRAL &&
            s.conclusion !== CONCLUSION.SKIPPED &&
            // Some check suites are queued and never conclude, e.g.
            // https://github.com/reporanger/ranger/issues/60
            s.conclusion !== null
        )
      ) {
        throw new Retry()
      }

      const initialIndex = methods.findIndex((m) => m === method)

      const mergeAttempt = (i) =>
        github.rest.pulls.merge({
          owner,
          repo,
          pull_number: the_number,
          sha,
          merge_method: methods[(initialIndex + i) % methods.length],
        })

      try {
        await mergeAttempt(0)
      } catch {
        try {
          await mergeAttempt(1)
        } catch {
          await mergeAttempt(2)
        }
      }
    } else if (pull.mergeable_state === STATUS.BEHIND) {
      const { data: branch } = await github.rest.repos.getBranch({
        owner: pull.base.user.login,
        repo: pull.base.repo.name,
        branch: pull.base.ref,
      })
      if (
        branch.protected &&
        branch.protection &&
        branch.protection.enabled &&
        branch.protection.required_status_checks &&
        branch.protection.required_status_checks.enforcement_level !== 'off' &&
        branch.protection.required_status_checks.contexts.length
      ) {
        return await github.rest.pulls.updateBranch({
          owner,
          repo,
          pull_number: the_number,
          expected_head_sha: pull.head.sha,
        })
      }
    } else if (pull.mergeable_state === STATUS.DIRTY) {
      // don't retry if there are merge conflicts
      return
    } else {
      throw new Retry()
    }
  }
