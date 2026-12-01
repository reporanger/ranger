export function closeIssue(github, data) {
  const { owner, repo, issue_number, state = 'closed' } = data

  return github.rest.issues
    .update({ owner, repo, issue_number, state })
    .then((_) => _.data)
    .catch((e) => {
      console.error(e, data)
      throw e
    })
}

export function getPullRequest(github, data) {
  const { owner, repo, pull_number } = data

  return github.rest.pulls
    .get({ owner, repo, pull_number })
    .then((_) => _.data)
    .catch((e) => {
      console.error(e, data)
      throw e
    })
}

export function createLabel(github, data) {
  const { owner, repo, name, color, description } = data

  return github.rest.issues.createLabel({ owner, repo, name, color, description })
}

export function addLabels(github, { labels, ...data }) {
  return github.rest.issues.addLabels({ ...data, labels: many(labels) }).catch((e) => {
    console.error(e, data)
    throw e
  })
}

function many(maybeArray) {
  return Array.isArray(maybeArray) ? maybeArray : [maybeArray]
}
