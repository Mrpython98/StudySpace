# StudySpace on Cloudflare

StudySpace is a hosted, server-backed study workspace. Its Worker serves the interface and authenticated API, D1 stores each account's records, and a scheduled Worker runs StudyPilot. The planning agent uses local rules and requires no AI API key. The website does not offer an application ZIP.

## Deploy with Cloudflare Workers Builds

1. Sign in to Cloudflare and open **Workers & Pages**. Create a Worker connected to the GitHub repository containing this directory.
2. Select this directory as the build root. Set the Worker name to `studyspace`, the production branch to the branch containing the source, and the deploy command to `npm run deploy`. Leave the build command empty.
3. Authorize access to the selected GitHub repository when prompted. Review the account and plan before deploying.
4. The deploy script provisions the D1 binding if needed, deploys the Worker, and applies the SQL migrations. Check the build log for successful migration, then open the Worker URL shown in Cloudflare.
5. Create a test account on the hosted URL, add an assignment, and verify it remains after signing out and back in. Enable automatic scheduling in Settings if desired.

Wrangler can also deploy directly from a terminal after `npm install` and `npx wrangler login`, using `npm run deploy`. Cloudflare may require an account workers.dev subdomain. Do not put API tokens or passwords in the repository.

## Local verification

Use Node.js 24 or newer for the included SQLite test harness.

    npm install
    npm test
    npm run db:local
    npm run dev

Open the URL printed by Wrangler. The tests exercise the API against an in-memory SQLite adapter. A hosted smoke test is still required because local tests do not reproduce Cloudflare's runtime limits or account configuration.

## Operations

The cron runs every five minutes and processes up to 50 accounts per invocation, rotating through the account list. StudyPilot suggestions require approval by default. Automatic planning is opt-in and respects the daily block limit and the timezone offset last saved in Settings.

Authentication uses salted PBKDF2-SHA256, secure HttpOnly sessions, origin checks and a basic per-IP rate limit. Password recovery and email verification are not implemented. Before opening to a large audience, review authentication strength, abuse controls, database backups, limits and monitoring. The Worker stores workspace data as a JSON document per user, with version checks for concurrent edits. Large deployments should split records into tables and use a scalable job queue.
