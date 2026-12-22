# Get LinkedIn recent activity

Export the statistics visible on your LinkedIn activity feed to a local CSV. Use it to compare recent posts, find conversations to revisit or keep dated snapshots. The collector reads rendered cards in Chrome and leaves post pages and analytics pages unopened.

[See a fictional example](examples/activity.csv) · [Agent instructions](SKILL.md) · [MIT licence](LICENSE)

## Install

Use Node.js 20 or newer, npm, Git and Google Chrome. Choose **one** project folder below. You can also download the repository as a ZIP and extract it into the matching directory.

For Claude Code, run these commands in your project.

```sh
git clone https://github.com/boonkgim/get-linkedin-recent-activity.git .claude/skills/get-linkedin-recent-activity
cd .claude/skills/get-linkedin-recent-activity
```

For Codex, run these commands in your project.

```sh
git clone https://github.com/boonkgim/get-linkedin-recent-activity.git .agents/skills/get-linkedin-recent-activity
cd .agents/skills/get-linkedin-recent-activity
```

From the skill folder, install dependencies and check the offline examples.

```sh
npm ci
npm test
```

## Sign in once

```sh
npm run activity -- --login
```

Sign in yourself in the dedicated Chrome window, then close that window before scanning. The browser keeps the session locally. Never send passwords, cookies or codes to an agent. Use your own account and respect LinkedIn’s terms and any prompts to stop.

## Ask your agent

Start a new session in your project. Replace the example URL with your own public profile URL.

> Use get-linkedin-recent-activity for https://www.linkedin.com/in/your-name/. Collect visible statistics for my authored posts from the available feed. Save one CSV and tell me how many you found and why the scan stopped.

## Run directly

From the skill folder, try one batch first. Then scroll through the available feed, or filter by date.

```sh
npm run activity -- https://www.linkedin.com/in/your-name/
npm run activity -- https://www.linkedin.com/in/your-name/ --all --authored-only
npm run activity -- https://www.linkedin.com/in/your-name/ --since 2026-01-01 --authored-only
```

Set `LINKEDIN_PROFILE_URL` to omit the URL. Use `--count 5` for a sample or `--articles-only` for posts that link to LinkedIn articles. See `npm run activity -- --help` for other options.

## Read your results

The command prints the saved path. Default files are under `linkedin/recent-activity/YYYY/MM/` with a UTC timestamp and a random suffix, so repeat scans preserve previous snapshots. An explicit `--output FILE` replaces that file. Keep exports private. Import CSV columns as text to preserve long IDs and avoid evaluating formulas in captions.

- **Ownership.** The general feed can include reposts. `--authored-only` requires a consistent owner analytics link and skips reposts and comment activity. Posts without visible evidence may be missed.
- **Numbers.** Compare impressions, reactions, comments, reposts, views, saves and sends where displayed. Missing and abbreviated exact counts stay blank. Look in `statsLabels` for evidence such as 1.2K.
- **Dates.** `displayedDate` preserves the visible age or date. With `--since`, the Singapore day can be estimated from the activity ID. Check `dateSource`. An estimate is not a verified publication date.
- **Coverage.** Check `stopReason`, `scrolls` and `savedCount`. Feed order can include pinned posts. A stalled feed cannot prove lifetime coverage. A timeout, interruption or missed count means partial results.

## Troubleshooting

If Chrome reports the profile is in use, close the dedicated sign-in window. If prompted to sign in, stop and repeat the login step yourself. If the feed layout changes, check a small sample against the visible cards before trusting the export. The parser expects English labels.

## What happens when LinkedIn changes its layout?

Before scrolling, the collector checks the first visible batch, including rows beyond a requested sample. It waits briefly for late fields. A missing card layout or incomplete post can produce `ui-change-suspected` (exit 3). The report identifies the affected positions and fields without replacing your previous CSV.

When running through an agent, the [recovery instructions](SKILL.md#browser-recovery) direct it to inspect the rendered feed, reproduce the issue with a fictional card, repair confirmed selector changes, test one batch and retry the original request. A standalone terminal command reports the issue and does not edit its own source. To inspect the structure manually, run the following command with your own profile.

```sh
npm run activity -- https://www.linkedin.com/in/your-name/ --inspect-feed
```
