# Ranger 🏞️

> A sidekick for repository maintainers

## Usage

1. **[Install the GitHub App](https://github.com/marketplace/ranger)**
2. (Optional) Create `.github/ranger.yml` based on [our config template](https://reporanger.com/docs)

## Architecture

Ranger is a [Probot](https://probot.github.io) app that runs on [Vercel](https://vercel.com):

| Path                        | What it does                                                    |
| --------------------------- | --------------------------------------------------------------- |
| `public/`                   | Marketing site (reporanger.com)                                 |
| `api/github/webhooks.js`    | GitHub App webhook endpoint                                     |
| `api/cron/process-jobs.js`  | Runs due delayed jobs (Vercel Cron + scheduled GitHub workflow) |
| `api/health.js` (`/health`) | Configuration and health check                                  |
| `api/feedback.js`           | Feedback form handler                                           |
| `src/`                      | The app: event handlers, config, and the job queue              |

Delayed actions (auto-close, re-open, lock, delayed comments, "merge when passing" retries)
are stored in Redis by `src/queue`, which replaces the old long-running bee-queue worker.
Webhooks schedule jobs. The cron endpoint, and each webhook after it responds, runs the ones that are due.

## Deploying

1. Import the repository into Vercel (no build step; Node.js 22).
2. Add a Redis store from the Vercel Marketplace (e.g. Upstash for Redis) to the project. It
   provides `REDIS_URL`.
3. Set the environment variables listed in [`.env.example`](.env.example): at least `APP_ID`,
   `PRIVATE_KEY`, `WEBHOOK_SECRET` and `CRON_SECRET`.
4. In the GitHub App settings, set the **Webhook URL** to
   `https://<your-domain>/api/github/webhooks`.
5. Check `https://<your-domain>/health`. It returns `200` once everything is configured.

Due jobs run from three places: after every webhook, a daily Vercel Cron (the Hobby plan
limit), and the `.github/workflows/process-jobs.yml` workflow every 5 minutes. For the
workflow, set the repository variable `RANGER_URL` and the secret `RANGER_CRON_SECRET`
(same value as `CRON_SECRET`). On Vercel Pro you can drop the workflow and set the
`vercel.json` cron schedule to `* * * * *`.

## Contributing ✍️

To get started:

1. `npm install`
2. Create a `.env` file following `.env.example`
3. [Download a private key](https://github.com/organizations/reporanger/settings/apps/issue-maintainer-dev) and set `PRIVATE_KEY` (or place the `.pem` in the project root)
4. Set `WEBHOOK_PROXY_URL` to a [smee.io](https://smee.io/new) channel
5. Optionally run Redis locally and set `REDIS_URL` (`brew services start redis`)
6. `npm run dev`

Run the tests with `npm test`. Set `REDIS_TEST_URL` to also run the queue tests against Redis.

## Feedback

If you run into issues or have ideas for improving Ranger, please share feedback at [reporanger.com/feedback](https://reporanger.com/feedback) or by emailing [hi@reporanger.com](mailto:hi@reporanger.com).
