import ms from 'ms'

import { CLOSE, MERGE } from './constants.js'

const TIME = process.env.NODE_ENV === 'production' ? '7 days' : '10s'

export const CONFIG_FILE = 'ranger.yml'

export const defaultConfig = {
  default: {
    [CLOSE]: {
      comment: '⚠️ This has been marked to be closed in $DELAY.',
      delay: ms(TIME),
    },
  },
  labels: {
    duplicate: CLOSE,
    wontfix: CLOSE,
    invalid: CLOSE,
    'squash when passing': MERGE,
    'rebase when passing': MERGE,
    'merge when passing': MERGE,
  },
  comments: [],
  commits: [],
  closes: [],
}

export default async function getConfig(context) {
  try {
    return await context.config(CONFIG_FILE, defaultConfig)
  } catch (err) {
    const repo = context.repo()

    if (err.name === 'YAMLException') {
      const { data: branch } = await context.octokit.rest.repos.getBranch({
        ...repo,
        branch: context.payload.repository.default_branch,
      })

      const commit_sha = branch.commit.sha
      const body = `@${repo.owner} invalid YAML in \`ranger.yml\`:
\`\`\`
${err.message}
\`\`\`
`

      const { data: comments } = await context.octokit.rest.repos.listCommentsForCommit({
        ...repo,
        commit_sha,
      })

      if (!comments.find((c) => c.body === body)) {
        await context.octokit.rest.repos.createCommitComment(
          context.repo({ commit_sha, body, path: '.github/ranger.yml' })
        )
      }
    }

    throw err
  }
}
