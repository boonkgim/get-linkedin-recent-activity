# Get LinkedIn Recent Activity

## What is this?

This skill lets Claude Code or Codex collect your LinkedIn posts and their visible stats from your activity feed. It saves the post links, impressions, reactions, comments and repost counts in a CSV file you can open in Excel or Google Sheets.

[See a sample spreadsheet](examples/activity.csv)

## How to install

Copy this into Claude Code or Codex on your computer.

```text
Install this skill for me and follow its setup instructions.
https://github.com/boonkgim/get-linkedin-recent-activity

Ask me for my LinkedIn profile link and open Chrome so I can sign in.
```

Sign in to LinkedIn yourself. Keep your password and verification codes private. Once your feed appears, close that Chrome window and tell your agent you’re ready.

## Find your next post idea

If you’re deciding what to write this week, start with the topics that got people talking. Ask your agent to find those posts and suggest a follow-up.

```text
Collect the stats for all the posts I wrote that you can find in my
LinkedIn activity feed. Skip reposts and comments I left elsewhere.
Save the results as a CSV and tell me where to find it.

Show me the five posts with the most comments. Include the links
and comment counts. What topics do they have in common? Suggest
three follow-up ideas and tell me which post inspired each one.
```

Each run saves a new file. LinkedIn may show only part of your history, and a blank count means the exact number was unavailable.

[Instructions for AI agents](SKILL.md) · [MIT licence](LICENSE)
