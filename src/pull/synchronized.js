import { LABEL, MAINTAINERS } from '../constants.js'
import getConfig from '../config.js'
import { executeAction, testPattern } from '../util.js'
import { addLabels } from '../api.js'

export default () => async (context) => {
  const config = await getConfig(context)

  const {
    head: { sha },
    author_association,
    user: { login },
  } = context.payload.pull_request

  if (!MAINTAINERS.includes(author_association)) return

  const {
    data: {
      commit: { message: body },
    },
  } = await context.octokit.rest.repos.getCommit(context.repo({ ref: sha }))

  if (!Array.isArray(config.commits)) return

  await Promise.allSettled(
    config.commits.map(async ({ action, pattern, user, labels } = {}) => {
      return executeAction(action, {
        [LABEL]: () => {
          if (!labels) return

          if (pattern && !testPattern(pattern, body)) {
            return
          }

          if (user && user.toLowerCase() !== login.toLowerCase()) {
            return
          }

          return addLabels(context.octokit, context.issue({ labels }))
        },
      })
    })
  )
}
