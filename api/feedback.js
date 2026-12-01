import { getRuntime } from '../src/runtime.js'
import { getRedisUrl, RedisQueue } from '../src/queue/index.js'

const MAX_LENGTH = 5000

/**
 * Receives the marketing site's feedback form (previously handled by Netlify Forms).
 *
 * Submissions are logged, stored in Redis (list `<QUEUE_PREFIX>:feedback`) when Redis is
 * configured, and opened as an issue in `FEEDBACK_REPO` (e.g. "reporanger/feedback")
 * when that variable is set and the app is installed on that repository.
 */
export async function POST(request) {
  const form = await request.formData().catch(() => null)
  if (!form) return Response.json({ error: 'Invalid form submission' }, { status: 400 })

  // Honeypot: bots fill every field.
  if (form.get('bot-field')) return redirectToSuccess(request)

  const entry = {
    name: clean(form.get('name'), 200),
    email: clean(form.get('email'), 200),
    message: clean(form.get('message'), MAX_LENGTH),
    receivedAt: new Date().toISOString(),
  }

  if (!entry.message) {
    return Response.redirect(new URL('/feedback', request.url), 303)
  }

  console.log('[feedback]', JSON.stringify(entry))

  await Promise.allSettled([storeInRedis(entry), openIssue(entry)]).then((results) =>
    results
      .filter((r) => r.status === 'rejected')
      .forEach((r) => console.error('[feedback]', r.reason))
  )

  return redirectToSuccess(request)
}

function redirectToSuccess(request) {
  return Response.redirect(new URL('/feedback-success', request.url), 303)
}

function clean(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

async function storeInRedis(entry) {
  const url = getRedisUrl()
  if (!url) return
  const queue = new RedisQueue({ url, prefix: process.env.QUEUE_PREFIX || 'ranger' })
  try {
    await queue.redis.lpush(`${queue.prefix}:feedback`, JSON.stringify(entry))
  } finally {
    await queue.close()
  }
}

async function openIssue(entry) {
  const [owner, repo] = (process.env.FEEDBACK_REPO || '').split('/')
  if (!owner || !repo) return

  const { probot } = await getRuntime()
  const appOctokit = await probot.auth()
  const { data: installation } = await appOctokit.rest.apps.getRepoInstallation({ owner, repo })
  const octokit = await probot.auth(installation.id)

  // The email address stays out of the (possibly public) issue; it's in logs/Redis only.
  const from = entry.name || 'anonymous'
  await octokit.rest.issues.create({
    owner,
    repo,
    title: `Feedback: ${entry.message.split('\n')[0].slice(0, 60)}`,
    body: `${entry.message}\n\n---\nSubmitted via reporanger.com/feedback by ${from}`,
  })
}
