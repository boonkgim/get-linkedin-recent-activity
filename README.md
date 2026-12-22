# Get LinkedIn Recent Activity

## What is this?

This skill lets Claude Code or Codex collect your LinkedIn posts and their visible stats from your activity feed.

## How to install

Copy this into Claude Code or Codex on your computer.

```text
Install this skill for me and follow its setup instructions.
https://github.com/boonkgim/get-linkedin-recent-activity

Ask me for my LinkedIn profile link and open Chrome so I can sign in.
```

Sign in to LinkedIn yourself. Keep your password and verification codes private. Once your feed appears, close that Chrome window and tell your agent you’re ready.

## How it works

Tell your agent which posts you want to review. For example, you can ask for five recent posts or all the posts you wrote that LinkedIn still shows.

Your agent opens your activity feed in Chrome and reads the numbers shown under each post. When you ask for your own posts, it looks for your analytics link to identify them. It skips reposts and comments you left elsewhere, counts each post once and leaves individual analytics pages unopened.

## What you get

Each time you run the skill, it saves a new, timestamped CSV file on your computer. Open it in Excel or Google Sheets to see one row per post.

- The post link, visible text and the date or age shown by LinkedIn
- Impressions, reactions, comments and reposts
- Views, saves and sends when LinkedIn displays them

A blank count means the exact number was unavailable. LinkedIn may show only part of your posting history.

[See a sample spreadsheet](examples/activity.csv)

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

[Instructions for AI agents](SKILL.md) · [MIT licence](LICENSE)
