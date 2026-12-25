import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { activityUrl, discoverProfile, mostCommented, scanActivity, saveActivityCsv, saveScan } from '../scripts/recent-activity.mjs';

const profile = 'https://www.linkedin.com/in/sample-user/';
const id = '7540000000000000001';
const link = (n) => '<a href="/analytics/post-summary/urn:li:activity:' + n + '/?tracking=1">Analytics</a>';
const card = (n, contents = link(n) + '<div>10 impressions</div>') => '<article data-urn="urn:li:activity:' + n + '">' +
  '<a data-view-name="feed-actor" href="/in/sample-user/">Sample User</a><time>2d</time>' +
  '<p class="update-components-text">Fictional caption</p>' + contents + '</article>';
let browser;
before(async () => { browser = await chromium.launch({ channel: 'chrome' }); });
after(async () => { await browser?.close(); });

async function scan(html, options) {
  const page = await browser.newPage();
  const requests = [];
  await page.route('**/*', route => {
    requests.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: '<main>' + html + '</main>' });
  });
  try {
    const report = await scanActivity(page, profile, options);
    assert.deepEqual(requests, [activityUrl(profile)]);
    assert.equal(report.fullHistoryVerified, false);
    return report;
  } finally {
    await page.close();
  }
}

test('authored posts need one consistent owner ID and exclude comments and reposts', async () => {
  const report = await scan(card(id, link(id) + link(id) + '<div>10 impressions</div>') + card(id) +
    card('7', link('7') + '<div class="update-components-header">A reposted this</div>') +
    card('8', link('8') + '<div class="update-components-header">A commented on this</div>'),
    { authoredOnly: true });
  assert.equal(report.status, 'page-limit');
  assert.deepEqual(report.items.map(i => i.activityId), [id]);
  assert.equal(report.items[0].analyticsUrl, 'https://www.linkedin.com/analytics/post-summary/urn:li:activity:' + id + '/');
  assert.equal(report.items[0].postUrl, 'https://www.linkedin.com/feed/update/urn:li:activity:' + id + '/');
});

test('abbreviations stay in evidence, missing stays blank, exact counts survive', async () => {
  const { items: [row] } = await scan(card(id, link(id) +
    '<div>1,897 impressions</div><div>20 video views</div><div>3 saves</div><div>0 sends</div>' +
    '<button aria-label="Comment">34</button><button aria-label="Reaction button">1.2K</button>'));
  assert.deepEqual([row.impressions, row.views, row.saves, row.sends, row.comments, row.reposts, row.reactions],
    ['1897', '20', '3', '0', '34', null, '1200']);
  assert.ok(row.statsLabels.some(label => label.includes('1.2K')));
});

test('wait for late first-page counts before scrolling or requesting repair', async () => {
  const next = JSON.stringify(card('2'));
  const report = await scan(card(id, link(id)) + '<script>setTimeout(() => {' +
    'document.querySelector("article").insertAdjacentHTML("beforeend","<div>25 impressions</div>");' +
    'document.querySelector("main").insertAdjacentHTML("beforeend",' + next + ');},600)</script>',
    { authoredOnly: true, count: 2 });
  assert.equal(report.status, 'count-reached');
  assert.equal(report.items[0].impressions, '25');
  assert.equal(report.scrolls, 0);
});

test('recognise a video from its placeholder before the player loads', async () => {
  const stats = link(id) + '<div>10 impressions</div>';
  for (const placeholder of ['<div data-vjs-player="true" class="video-js"></div>',
    '<button aria-label="Play video">Play</button>']) {
    const { items: [row] } = await scan(card(id, stats + placeholder));
    assert.deepEqual(row.formats, ['video']);
  }
  const { items: [text] } = await scan(card(id, stats));
  assert.deepEqual(text.formats, ['text_only']);
});

test('keep a displayed age separate from an estimated date', async () => {
  const report = await scan(card(id), { since: '2020-01-01', pages: 1 });
  assert.equal(report.items[0].dateSource, 'activity-id-estimate');
  assert.equal(report.items[0].displayedDate, '2d');
  assert.match(report.items[0].date, /^20\d\d-/);
});

test('two snapshots in one millisecond keep both files and coverage metadata', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'feed-test-'));
  try {
    const options = { directory, date: new Date('2026-12-21T03:04:05.123Z'), report: { status: 'page-limit' } };
    const paths = await Promise.all(['first', 'second'].map(content => saveActivityCsv([{ content }], options)));
    assert.notEqual(paths[0], paths[1]);
    for (const [index, path] of paths.entries()) {
      assert.match(path, /2026-12-21T03-04-05.123Z-/);
      const text = await readFile(path, 'utf8');
      assert.ok(text.includes(['first', 'second'][index]));
      assert.match(text, /page-limit,false/);
    }
  } finally {
    await rm(directory, { recursive: true });
  }
});

test('a bounded request does not certify full history', async () => {
  const report = await scan(Array.from({ length: 101 }, (_, i) => card(String(i + 1))).join(''), { count: 120, pages: 1 });
  assert.equal(report.items.length, 101);
  assert.equal(report.status, 'page-limit');
  assert.equal(report.requestedCount, 120);
  assert.throws(() => activityUrl('https://example.org/in/test/'));
});

test('a stalled feed returns the sample actually seen and refreshes the last card', async () => {
  const report = await scan(card(id) + '<script>setTimeout(() => document.querySelector("article")' +
    '.querySelector("div").textContent="7 impressions",500)</script>', { count: 5, authoredOnly: true });
  assert.equal(report.status, 'no-more-loaded');
  assert.equal(report.requestedCountReached, false);
  assert.equal(report.items[0].impressions, '7');
  assert.equal(report.items[0].cardText, undefined);
});

test('ordinary activity keeps reposts separate and never relabels a share ID', async () => {
  const report = await scan(card('123', '<div class="update-components-header">A reposted this</div>' +
    '<div>15 impressions</div>').replace('urn:li:activity:', 'urn:li:share:'));
  assert.equal(report.items[0].type, 'repost');
  assert.equal(report.items[0].activityId, null);
  assert.equal(report.items[0].impressions, null);
});

test('caption links and statistics do not establish ownership or metrics', async () => {
  const html = card(id, '<div>10 impressions</div>').replace('Fictional caption', link(id) + '<br>3 saves');
  assert.equal((await scan(html, { authoredOnly: true })).items.length, 0);
  assert.equal((await scan(html)).items[0].saves, null);
});

test('articles preserve both the post link and article link, even with a share URN', async () => {
  const article = 'https://www.linkedin.com/pulse/fictional-example/';
  const html = card('123', link(id) + '<a href="' + article + '">Article</a><div>42 comments</div><div>12 impressions</div>')
    .replace('urn:li:activity:123', 'urn:li:share:123').replace('Fictional caption', '');
  const {items: [row]} = await scan(html, {authoredOnly: true, articlesOnly: true});
  assert.equal(row.articleUrl, article);
  assert.equal(row.activityId, id);
  assert.equal(row.comments, '42');
  assert.ok(row.postUrl.endsWith('activity:' + id + '/'));
});

test('a partial first page stops before scrolling even for a one-row request', async () => {
  const damaged = card('2', link('2')).replace('data-view-name="feed-actor"', 'data-new-author="secret"')
    .replace('class="update-components-text"', 'class="new-caption"').replace('<time>2d</time>', '');
  const report = await scan(card(id) + damaged, {authoredOnly: true, count: 1});
  assert.equal(report.status, 'ui-change-suspected');
  assert.equal(report.scrolls, 0);
  assert.equal(report.items.length, 0);
  assert.deepEqual(report.recovery.examples, [{position: 2, missing:
    ['author', 'caption-or-attachment', 'date-or-age', 'impressions']}]);
  assert.equal(report.recovery.action, 'inspect-feed-and-repair');
  const directory = await mkdtemp(join(tmpdir(), 'existing-report-'));
  try {
    const output = join(directory, 'previous.csv');
    await writeFile(output, 'keep prior export');
    assert.equal(await saveScan(report, {output}), undefined);
    assert.equal(await readFile(output, 'utf8'), 'keep prior export');
  } finally {
    await rm(directory, {recursive: true});
  }
  assert.doesNotMatch(JSON.stringify(report.recovery), /secret|Fictional|Sample User|7540000/);
});

test('inconsistent, ambiguous and external owner links trigger inspection', async () => {
  const report = await scan(card('3', link('4')) + card('5', link('5') + link('6')) +
    card('9', '<a href="https://example.org/analytics/post-summary/urn:li:activity:9/">Fake</a>'),
    {authoredOnly: true});
  assert.equal(report.status, 'ui-change-suspected');
  assert.equal(report.recovery.affected, 3);
  assert.deepEqual(report.recovery.examples[0].missing, ['owner-analytics']);
});

test('empty, filtered and signed-out feeds do not trigger selector repair', async () => {
  assert.equal((await scan('<p>No recent activity</p>')).status, 'empty');
  assert.equal((await scan('<input type="password">')).status, 'sign-in-required');
  const filtered = await scan(card(id), {articlesOnly: true});
  assert.equal(filtered.status, 'page-limit');
  assert.equal(filtered.items.length, 0);
});

test('inspection can see a new layout without exposing values or reading posts', async () => {
  const report = await scan('<section data-changed="secret"><button>private</button></section>', {inspectFeed:true});
  assert.equal(report.status, 'inspection-only');
  assert.equal(report.structure['section[data-changed]'], 1);
  assert.equal(report.items.length, 0);
  assert.doesNotMatch(JSON.stringify(report.structure), /secret|private/);
});

test('missing card selectors trigger inspection of the replacement structure', async () => {
  const result = await scan('<section data-new-layout="private">Example</section>', {all: true});
  assert.equal(result.status, 'ui-change-suspected');
  assert.deepEqual(result.recovery.examples[0].missing, ['feed-cards']);
  assert.equal(result.recovery.structure['section[data-new-layout]'], 1);
});

test('an ordinary scan with no owner link or recognised statistics asks for repair', async () => {
  const report = await scan(card(id, '<span class="new-counter">764</span>'));
  assert.equal(report.status, 'ui-change-suspected');
  assert.deepEqual(report.recovery.examples[0].missing, ['visible-statistics']);
});

test('discover the sidebar self-profile without a Me button and ignore feed actors', async () => {
  const page = await browser.newPage();
  const html = `
    <nav>Home Messaging</nav>
    <aside>
      <a data-view-name="identity-self-profile" href="/in/sample-user/">Avatar</a>
      <a data-view-name="identity-self-profile" href="/in/sample-user/">Sample User</a>
      <a data-view-name="identity-self-profile" href="/in/sample-user/">Example Company</a>
    </aside>
    <main role="feed">
      <article><a data-view-name="feed-actor" href="/in/another-user/">Another User</a></article>
      <article><a data-view-name="feed-actor" href="/in/third-user/">Third User</a></article>
    </main>`;
  try {
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: html }));
    assert.deepEqual(await discoverProfile(page), { status: 'found', url: activityUrl(profile) });
  } finally {
    await page.close();
  }
});

test('discover only an unambiguous self-profile and strip tracking parameters', async () => {
  const page = await browser.newPage();
  const self = '<a data-view-name="identity-module-actor-link" href="/in/sample-user/?src=test">Me</a>';
  let html = '<article>' + self.replace('sample-user', 'someone') + '</article>';
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: html }));
  try {
    assert.equal((await discoverProfile(page)).status, 'profile-required');
    html += self + self;
    assert.deepEqual(await discoverProfile(page), { status: 'found', url: activityUrl(profile) });
    html += self.replace('sample-user', 'different-user');
    assert.equal((await discoverProfile(page)).status, 'profile-required');
    html = '<input type="password">' + self;
    assert.equal((await discoverProfile(page)).status, 'sign-in-required');
  } finally {
    await page.close();
  }
});

test('rank normalised comment counts on authored posts without changing CSV order', () => {
  const rows = [null, '0', '1.2K', '', '7', '34', '15', '2', '8', '100'].map((comments, i) =>
    ({ comments, postUrl: 'post-' + i, analyticsUrl: i === 9 ? null : 'analytics-' + i }));
  assert.deepEqual(mostCommented(rows).map(row => row.comments), [34, 15, 8, 7, 2]);
  assert.deepEqual(mostCommented(rows.slice(0, 4)), [{ postUrl: 'post-1', comments: 0 }]);
  assert.equal(rows[0].comments, null);
});

test('read a restored home page directly without requesting the feed again', async () => {
  const page = await browser.newPage();
  const requests = [];
  try {
    await page.route('**/*', route => {
      requests.push(route.request().url());
      return route.fulfill({contentType: 'text/html', body:
        '<a class="profile-card-member-details" href="/in/sample-user/">Me</a>'});
    });
    await page.goto('https://www.linkedin.com/');
    assert.deepEqual(await discoverProfile(page, {restored:true}), {status:'found',url:activityUrl(profile)});
    assert.deepEqual(requests, ['https://www.linkedin.com/']);
  } finally {
    await page.close();
  }
});

test('follow a home redirect and read the delayed Me menu without navigating to a profile', async () => {
  const page = await browser.newPage();
  const requests = [];
  try {
    await page.route('**/*', route => {
      const path = new URL(route.request().url()).pathname;
      requests.push(path);
      return route.fulfill({contentType:'text/html', body:
        '<script>history.replaceState({}, "", "/")</script>' +
        '<main><article><a href="/in/unrelated/">View profile</a></article></main>' +
        '<nav><button onclick="setTimeout(()=>document.querySelector(\'aside\').hidden=false,100)">Me</button></nav>' +
        '<aside role="menu" hidden><a href="/in/sample-user/?trackingId=x">View profile</a></aside>'});
    });
    assert.deepEqual(await discoverProfile(page), {status:'found',url:activityUrl(profile)});
    assert.deepEqual(requests, ['/feed/']);
  } finally {
    await page.close();
  }
});

test('separate access limits, sign-in, foreign origins and connection failures', async () => {
  const page = await browser.newPage();
  try {
    let action = route => route.fulfill({status:429, contentType:'text/html', body:'Limited'});
    await page.route('**/*', route => action(route));
    assert.deepEqual(await discoverProfile(page), {status:'unavailable',reason:'access-restricted',httpStatus:429});
    action = route => route.fulfill({status:401, contentType:'text/html', body:'Login required'});
    assert.equal((await discoverProfile(page)).status, 'sign-in-required');
    const foreign = {goto: async () => ({ok: () => true, status: () => 200}), url: () => 'https://example.org/'};
    assert.equal((await discoverProfile(foreign)).reason, 'unexpected-origin');
    action = route => route.abort('connectionfailed');
    assert.equal((await discoverProfile(page)).reason, 'home-navigation-failed');
  } finally {
    await page.close();
  }
});

test('expand all seven abbreviated metrics and preserve precision in CSV and ranking', async () => {
  const { items } = await scan(card(id, link(id) +
    '<div>1.2k impressions</div><button aria-label="Reaction button">15K</button>' +
    '<button data-view-name="feed-comment-button">2.3M</button><div>1.05 K reposts</div>' +
    '<div>3B video views</div><div>4.01K saves</div><div>1.001K sends</div>'));
  const expected = {
    impressions: ['1.2k', '1200'], reactions: ['15K', '15000'], comments: ['2.3M', '2300000'],
    reposts: ['1.05 K', '1050'], views: ['3B', '3000000000'], saves: ['4.01K', '4010'], sends: ['1.001K', '1001'],
  };
  const directory = await mkdtemp(join(tmpdir(), 'counts-'));
  try {
    const csv = await readFile(await saveActivityCsv(items, {directory}), 'utf8');
    const [header, row] = csv.split('\r\n').map(line => line.split(','));
    for (const [field, [label, value]] of Object.entries(expected)) {
      assert.equal(row[header.indexOf(field)], value, field);
      assert.equal(row[header.indexOf(field + 'Label')], label);
      assert.equal(row[header.indexOf(field + 'Approximate')], 'true');
    }
    const [top] = mostCommented(items);
    assert.equal(top.comments, 2300000);
    assert.equal(top.commentsApproximate, true);
    assert.equal(top.commentsLabel, '2.3M');
  } finally {
    await rm(directory, { recursive: true });
  }
});

test('exact counts take priority, and unavailable counts differ from zero', async () => {
  const { items: [row] } = await scan(card(id, link(id) +
    '<div>1.2K impressions</div><button aria-label="1,231 impressions">Analytics</button>' +
    '<button aria-label="1,489 comments">1.5K</button><div>0 sends</div><div>1.2.3K saves</div>'));
  assert.deepEqual([row.impressions, row.impressionsLabel, row.impressionsApproximate], ['1231','1,231',false]);
  assert.deepEqual([row.comments, row.commentsApproximate], ['1489',false]);
  assert.deepEqual([row.sends, row.sendsApproximate], ['0',false]);
  assert.deepEqual([row.saves, row.savesApproximate, row.reposts], [null,null,null]);
  assert.ok(row.statsLabels.includes('1.2K impressions'));
});
