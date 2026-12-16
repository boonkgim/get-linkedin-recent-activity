---
name: get-linkedin-recent-activity
description: Lists the signed-in user's LinkedIn posts and articles with visible post text and engagement metrics. Use when listing recent LinkedIn activity, everything the feed exposes, or activity since a date.
---

# LinkedIn recent activity

Use the user's own LinkedIn profile. The script defaults to Boon Kgim's
[All activity page](https://www.linkedin.com/in/boonkgim/recent-activity/all/).
Pass a different profile URL only when the signed-in user owns that profile.

From this skill directory, run `npm ci` once. The script uses installed Google
Chrome in a visible window with a dedicated local browser profile. For first
use or when LinkedIn prompts for sign-in, run
`npm run --silent activity -- --login` to open regular Chrome. Let the user
sign in directly there and close the dedicated window when the LinkedIn feed
opens. The browser session persists locally for subsequent Playwright scans.

Start the scan from the user's working folder so the report lands there.
Use the actual absolute path to this skill as the npm prefix.

```sh
npm --prefix /path/to/get-linkedin-recent-activity run --silent activity
```

The default scan collects one full feed batch. Use `--pages 2` to collect
up to two batches, or `--count N` to limit the number of entries instead.
LinkedIn controls each batch's size. Add `--articles-only` to include only
items with a LinkedIn article.

```sh
npm --prefix /path/to/get-linkedin-recent-activity run --silent activity -- --all
npm --prefix /path/to/get-linkedin-recent-activity run --silent activity -- --since 2026-07-14
```

`--all` scans every batch the feed loads. `--since` includes
the requested Singapore calendar day and scans past older cards because the
feed can be out of order. It uses exact dates or dates derived from LinkedIn
post IDs and reports undated items it skipped. Both options work with
`--articles-only`, allow up to ten minutes, and skip video playback requests.
A time limit or tab crash means the saved list is partial. When the feed stops
loading, report coverage as all activity the feed exposed.

Use `--until-carousel` to capture activity through the first document carousel.
It stops on the first match, when
the feed stops loading, or when it reaches the scan timeout or an explicit
`--count` or `--pages` limit. The CLI reports `carousel-found` when it finds one.

The script saves rows in feed order under `linkedin/recent-activity/YYYY/MM/DD.csv`
in the working folder, using today's local date. Pass `--output FILE` when the
user provides a destination. Re-running for the same date refreshes the CSV.
The CLI prints the saved path and scan status. The CSV includes links, dates,
post text, any attached LinkedIn article, media URLs, and visible impressions,
reactions, comments, or reposts. The `mediaUrls` column holds a JSON array of
HTTP(S) URLs from each rendered card, with `[]` when none are exposed. A video
cover can appear when the feed exposes no reusable playback URL. Blank metric
cells indicate values the feed did not expose. The script reads rendered cards
on the activity page and leaves individual posts, article pages, and analytics
unopened.

Post text excludes LinkedIn's trailing `… more` button label. The button
controls the feed display and does not establish that text is missing from
the card's HTML.

`type` is inferred from the activity card and can be `post`, `article`, or
`repost`. The `formats` column is a JSON array and can contain multiple labels:
`text_only`, `image`, `multi_image`, `video`, `linkedin_article`,
`external_link_preview`, `document`, or `document_carousel`. A multi-page
document viewer or an available next-page control distinguishes a document
carousel. Separate photo attachments are classified as images. LinkedIn's
automatic celebration artwork is excluded from photo attachments. Record
`documentTitle` and `documentPages` when the card exposes them and leave those
fields blank otherwise. These fields describe the feed card's visible evidence.
The first rendered document page is saved as `documentCoverUrl` and included
in `mediaUrls` when its image is available. In `--until-carousel` mode, scroll
the matched viewer into view to let the feed load its cover.

When a LinkedIn article card exposes an image linked to that article, the
script puts it in `articleCoverUrl` and includes it in `mediaUrls`.

If the scan stops before reaching the requested count, report the number it
found and the stop reason from the status field.

## Recover from unrecognized feed cards

The scan report lists `unrecognizedCards` and sample `unrecognizedCardUrls`
when keyed cards lack an author or recognizable caption or attachments. A
scan whose keyed cards all fail this check exits with
`unrecognized-feed-cards` and leaves the existing CSV in place.

1. Scan again into a temporary CSV with `--output`. Compare the affected IDs
   with the saved snapshot and open the matching rendered cards in the signed-in
   activity page. Check whether LinkedIn actually displays the author, caption
   and attachments. Treat a sign-in prompt as an account issue.
2. If the fields are visible, inspect their markup and update
   `scripts/recent-activity.mjs` with a fallback for the observed layout.
   Prefer accessibility labels, profile links and stable attributes over
   generated classes. Preserve working selectors and verify the author against
   the profile link. Never infer ownership from a missing author field.
3. Scan into a new temporary CSV and verify the affected IDs, authors, complete
   captions and attachment types. Pass the verified snapshot to the caller.
   Keep any item that still needs verification pending.
