# Get LinkedIn Recent Activity

## What is this?

A free skill for AI agents that exports your LinkedIn posts and their visible stats to a CSV spreadsheet.

This guide covers **Claude Code** and **Codex**. If you use **OpenClaw** or **Hermes Agent**, your agent needs to run local commands, open Google Chrome and save files on your computer. Those two setups haven’t been tested yet.

Want to know which posts got people talking? Ask your AI agent to find the ones with the most comments and give you a link to each one. You can go straight to the conversations worth revisiting.

## Why use a skill if I can just ask my AI agent?

You can ask your agent directly. It might write a script of its own or browse LinkedIn one screen at a time. This skill gives it a tested browser automation script it can reuse every time you ask.

- **Speed and cost.** The script scrolls, reads the numbers and writes the spreadsheet. Compared with having the AI inspect each screen and decide what to do next, that can finish faster and use fewer AI tokens. If you pay by usage, it can cost less.
- **Accuracy.** The script checks the first batch for missing data and uses post IDs to avoid counting the same post twice. It uses exact counts when available and flags estimates.

If LinkedIn changes the layout and those checks fail, your agent can inspect the page, repair the script and test it on a small sample. You can then use the same prompt again.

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

You can sort every metric as a number. For example, the spreadsheet saves “1.2K” as **1200**, keeps the original label and marks the count as approximate. A blank means no usable count was available.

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

Paste this into Claude Code or Codex to install the skill and get your first spreadsheet.

```text
Install this skill and get my LinkedIn stats.
https://github.com/boonkgim/get-linkedin-recent-activity
```

If Chrome asks you to sign in, do it yourself, close that window and tell your agent you’re ready. Keep your password and verification codes private. The skill looks for your profile on the LinkedIn home page and in the **Me** menu. If it still needs your link, choose **Me → View profile** and copy the address from Chrome.

## How to use

Next time, just ask your agent in the same project.

```text
Get my LinkedIn stats.
```

Your agent collects the visible stats for posts you wrote, skips reposts and comments you left elsewhere, and saves a new spreadsheet. It shows you where to find it and links to up to five posts with the most recorded comments.

For a narrower result, try “Get my last ten LinkedIn posts” or “Show my LinkedIn post stats since 1 January 2026”.

## Common questions

**Do I need to know how to code?**

No. Your agent handles setup and runs the skill. You’ll need Google Chrome and an agent that can install software and work with files on your computer.

**Is it free?**

The skill is free under the [MIT licence](LICENSE). Your AI provider’s usual charges may apply.

**Where does my data go?**

The skill saves the CSV and a separate Chrome sign-in profile on your computer. If you ask your AI agent to analyse the file, it may send the contents to your AI provider. Keep the export private.

**Will I get every post I’ve ever written?**

LinkedIn may show only part of your history. The skill can also miss posts without a visible owner analytics link. Your agent tells you how many posts it found and why it stopped.

**How do I tell an estimate from an exact count?**

Look at the label and the approximation flag for that metric. The same rule applies to all seven counts.

| impressions | impressionsLabel | impressionsApproximate |
| ---: | --- | --- |
| 987 | 987 | false |
| 1200 | 1.2K | true |
| 2300000 | 2.3M | true |

If LinkedIn shows both an exact number and an abbreviation, the skill uses the exact number. Missing counts stay blank. A zero means LinkedIn displayed zero.

**What if LinkedIn changes its layout?**

If expected data is missing from the first batch, the skill pauses the export. Your agent can inspect the feed, fix how it reads the page and test a small sample before trying again.

[Instructions for AI agents](SKILL.md)
