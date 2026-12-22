# Get LinkedIn Recent Activity

## What is this?

Get LinkedIn Recent Activity is a skill for AI agents such as Claude Code and Codex. It reads your LinkedIn activity feed and saves your post links and visible statistics in a CSV file you can open in Excel or Google Sheets.

## Copy this into Claude Code or Codex

```text
Install this skill for me and follow its instructions.
https://github.com/boonkgim/get-linkedin-recent-activity

Ask me for my LinkedIn profile link and help me sign in.
Collect the visible stats for all the posts I wrote that you can
find in my activity feed. Skip reposts and comments I left elsewhere.

Save the results as a CSV on my computer. Show me where you saved
it and which five posts got the most comments. Include their links.
```

When Chrome opens, sign in to LinkedIn yourself, then close that window and tell your agent you’re ready. Keep your password and verification codes private.

## What you’ll get

The [sample spreadsheet](examples/activity.csv) shows what the results look like. Each run saves a new file with post links and available counts for impressions, reactions, comments and reposts. A blank means the exact count was unavailable. LinkedIn may only show part of your history.

Try asking your agent a follow-up question.

> What do my most commented-on posts have in common? Suggest three follow-up posts I could write.

[Instructions for AI agents](SKILL.md) · [MIT licence](LICENSE)
