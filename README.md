# Get LinkedIn Recent Activity

## What is this?

A free skill for Claude Code and Codex that collects your LinkedIn posts and their visible stats in one spreadsheet.

Want to know which posts got people talking? Ask your AI agent to find the ones with the most comments and give you a link to each one. You can go straight to the conversations worth revisiting.

## What you get

Each run saves a new, dated CSV file with one row per post. You can open it in Excel or Google Sheets.

| Category | What the skill can collect from your LinkedIn feed |
| --- | --- |
| Post details | Author, visible post text, activity ID and the date or age shown by LinkedIn |
| Links | Link to the post or article, direct post link and your post analytics link |
| Reach and engagement | Impressions, views, reactions, comments, reposts, saves and sends |
| Stats as displayed | LinkedIn’s original labels, including abbreviated counts such as “1.2K impressions” |
| Activity type | Post, article or repost |
| Content format | Text, single image, multiple images, video, article, document, carousel or external link preview |
| Articles | Title, article link and cover image link |
| Documents and carousels | Title, page count and cover image link |
| Media | Links to images, videos and thumbnails when available |
| Optional detail | All visible text on the feed card, including button labels and counts, if requested |

LinkedIn may show different details for each post. A blank count means the exact number was unavailable.

| Export details | What the skill records |
| --- | --- |
| Order and dates | Position in the results, date used for filtering and whether it came from LinkedIn or was estimated from the activity ID |
| Source and timing | Activity feed link, time of collection and whether you asked for only your own posts |
| Coverage | Posts requested and saved, whether the requested count was reached, batches scanned, scrolls and why collection stopped. Full history is always marked unverified. |

**[Preview sample spreadsheet](examples/activity.csv)**

## What can you do with it?

| Your goal | Ask your agent |
| --- | --- |
| Find your next post idea | Which topics come up most often in my ten most commented-on posts? Suggest three follow-ups and link to the originals. |
| Reuse a post that worked | Find an older post with lots of impressions. Turn its main points into a five-slide carousel outline. |
| See which posts are still getting attention | Compare my two latest exports. Which posts gained the most comments between them? |

## How to install

Open Claude Code or Codex on your computer and paste this prompt.

```text
Install this skill for me and follow its setup instructions.
https://github.com/boonkgim/get-linkedin-recent-activity

Ask me for my LinkedIn profile link and open Chrome so I can sign in.
```

Sign in to LinkedIn yourself. Once your feed appears, close that Chrome window and tell your agent you’re ready. Keep your password and verification codes private.

## How to use

Paste this into the same chat.

```text
Collect the visible stats for all the posts I wrote that you can
find in my LinkedIn activity feed. Skip reposts and comments I left
elsewhere. Save a CSV and tell me where to find it.

Show me the five posts with the most comments. Include the links
and comment counts so I can revisit those conversations.
```

Your agent scrolls through your activity feed in Chrome. It uses the analytics link on each card to identify your posts and reads the numbers directly from the feed.

## Common questions

**Do I need to know how to code?**

No. Your agent handles setup and runs the skill. You’ll need Google Chrome and an agent that can install software and work with files on your computer.

**Is it free?**

The skill is free under the [MIT licence](LICENSE). Your usual Claude Code or Codex charges may apply.

**Where does my data go?**

The skill saves the CSV and a separate Chrome sign-in profile on your computer. If you ask your AI agent to analyse the file, it may send the contents to your AI provider. Keep the export private.

**Will I get every post I’ve ever written?**

LinkedIn may show only part of your history. The skill can also miss posts without a visible owner analytics link. Ask your agent how many posts it found and why it stopped.

**Why are some counts blank?**

A blank means the exact number was unavailable. For example, if LinkedIn shows “1.2K”, the skill keeps that label and leaves the exact count blank.

**What if LinkedIn changes its layout?**

If expected data is missing from the first batch, the skill pauses the export. Your agent can inspect the feed, fix how it reads the page and test a small sample before trying again.

[Instructions for AI agents](SKILL.md)
