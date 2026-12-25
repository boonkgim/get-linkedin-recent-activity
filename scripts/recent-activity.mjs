import { existsSync, realpathSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { firstPageIssues, inspectStructure, recoveryReport } from './feed-health.mjs';

const origin = 'https://www.linkedin.com';
function chromeExecutable() {
  if (process.platform === 'win32') {
    for (const base of [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]) {
      const exe = base && join(base, 'Google', 'Chrome', 'Application', 'chrome.exe');
      if (exe && existsSync(exe)) return exe;
    }
    throw new Error('Install Google Chrome before signing in.');
  }
  return process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome';
}
const profileDirectory = join(homedir(), '.local', 'share', 'linkedin-recent-activity', 'profile');
const cardSelector = [
  '[data-urn^="urn:li:activity:"]',
  '[data-urn^="urn:li:ugcPost:"]',
  '[data-urn^="urn:li:share:"]',
  '.feed-shared-update-v2',
  '[role="listitem"][componentkey^="update-card-focus"]',
  'article',
].join(',');
const emptyMessage = /^(?:no (?:recent )?activity(?: yet)?|nothing to see (?:here|for now))[.!]?$/i;
const blockedPath = /^\/(login|uas|authwall|checkpoint|challenge)(\/|$)/;
const moreSelector = ':is(button, a, [role="button"]):not(:is(' + cardSelector + ') *)';
const metrics = ['impressions', 'reactions', 'comments', 'reposts', 'views', 'saves', 'sends'];
const csvColumns = [
  'type', 'formats', 'url', 'author', 'date', 'content', 'articleTitle', 'articleUrl', 'articleCoverUrl',
  'documentTitle', 'documentPages', 'documentCoverUrl', 'mediaUrls',
  ...metrics, ...metrics.flatMap(field => [field + 'Label', field + 'Approximate']),
  'activityId', 'analyticsUrl', 'postUrl', 'displayedDate', 'dateSource', 'statsLabels',
  'rank', 'capturedAt', 'source', 'authoredOnly', 'requestedCount', 'requestedCountReached',
  'savedCount', 'pagesScanned', 'scrolls', 'stopReason', 'fullHistoryVerified',
];

export function activityUrl(input) {
  const url = new URL(input);
  const member = url.pathname.match(/^\/in\/([\w-]+)(?:\/recent-activity(?:\/[\w-]+)?)?\/?$/);
  if (url.protocol !== 'https:' || !/^(www\.)?linkedin\.com$/.test(url.host) ||
      url.username || url.password || !member) {
    throw new Error('Use an HTTPS LinkedIn member profile or Recent activity URL.');
  }
  return origin + '/in/' + member[1] + '/recent-activity/all/';
}

function restricted(page) {
  return blockedPath.test(new URL(page.url()).pathname);
}

function linkedinPage(page) {
  const url = new URL(page.url());
  return url.origin === origin || url.origin === 'https://linkedin.com';
}

// Never infer the account from the first member link, a post, or a suggestion.
async function selfLinks(locator) {
  const hrefs = await locator.evaluateAll(nodes => nodes
    .filter(node => !node.closest('article, [data-urn], [data-view-name="feed-commentary"], [role="feed"]'))
    .map(node => node.href));
  const candidates = new Set();
  for (const href of hrefs) {
    try {
      const url = activityUrl(href);
      if (url !== origin + '/in/me/recent-activity/all/') candidates.add(url);
    } catch {
      // Ignore non-member links.
    }
  }
  return candidates;
}

const accountLinkSelector = [
  'a[data-view-name="identity-self-profile"][href]',
  'a[data-view-name="identity-module-actor-link"][href]',
  '.feed-identity-module a[href*="/in/"]',
  '.profile-card-member-details a[href*="/in/"]',
  'a.profile-card-member-details[href*="/in/"]',
  'a[data-view-name="nav-settings__view-profile"]',
  'nav a[aria-label="View my profile" i][href]',
].map(selector => selector + ':visible').join(',');

async function readAccount(page, timeout) {
  const login = page.locator('input[type=password]:visible, form[action*="login"] input:visible, iframe[src*="captcha"]:visible').first();
  const links = page.locator(accountLinkSelector);
  const nav = page.locator('header, nav, [role="navigation"]');
  const me = nav.getByRole('button', { name: /^Me(?:\s|$)/i }).or(
    nav.locator('button.global-nav__primary-link-me-menu-trigger:visible, button[data-view-name="nav-settings"]:visible')
  );
  const menuLinks = page.locator('header, nav, [role="navigation"], .global-nav__me').getByRole(
    'link', { name: /^View (?:my )?profile$/i });
  const accountMenu = page.getByRole('menu').getByRole('link', { name: /^View (?:my )?profile$/i });
  const deadline = Date.now() + timeout;
  let opened = false;
  do {
    if (!linkedinPage(page)) return { status: 'unavailable', reason: 'unexpected-origin' };
    if (restricted(page) || await login.isVisible()) return { status: 'sign-in-required' };
    const candidates = await selfLinks(opened ? links.or(menuLinks).or(accountMenu) : links.or(menuLinks));
    if (candidates.size > 1) return { status: 'profile-required', reason: 'ambiguous-self-links' };
    if (candidates.size === 1) return { status: 'found', url: [...candidates][0] };
    if (!opened && await me.count() === 1 && await me.isVisible() && await me.getAttribute('aria-expanded') !== 'true') {
      opened = true;
      await me.click({ timeout: 1500 }).catch(error => {
        if (error.name !== 'TimeoutError') throw error;
      });
    }
    if (Date.now() >= deadline) break;
    await page.waitForTimeout(250);
  } while (true);
  return { status: 'profile-required', reason: 'no-self-link' };
}

export async function discoverProfile(page, { restored = false } = {}) {
  // A restored signed-in tab can already contain the account control.
  if (restored && linkedinPage(page) && !restricted(page)) {
    const existing = await readAccount(page, 1500);
    if (existing.reason !== 'no-self-link') return existing;
  }
  let response;
  try {
    response = await page.goto(origin + '/feed/', { waitUntil: 'domcontentloaded' });
  } catch (error) {
    if (page.isClosed()) throw error;
    if (restricted(page)) return { status: 'sign-in-required' };
    return { status: 'unavailable', reason: error.name === 'TimeoutError' ? 'home-timeout' : 'home-navigation-failed' };
  }
  if (restricted(page) || response?.status() === 401) return { status: 'sign-in-required' };
  if (response && !response.ok()) {
    const httpStatus = response.status();
    return { status: 'unavailable', httpStatus,
      reason: [403, 429, 999].includes(httpStatus) ? 'access-restricted' : 'home-http-error' };
  }
  // Sign-in can finish on a different LinkedIn route. Require evidence of
  // the user's own profile rather than an exact home URL.
  if (!linkedinPage(page)) return { status: 'unavailable', reason: 'unexpected-origin' };
  return readAccount(page, 8000);
}

export function mostCommented(items) {
  return items.filter(row => row.analyticsUrl && row.postUrl && /^\d+$/.test(row.comments))
    .sort((a, b) => Number(b.comments) - Number(a.comments))
    .slice(0, 5)
    .map(({ postUrl, comments, commentsApproximate, commentsLabel }) => ({
      postUrl, comments: Number(comments),
      ...(commentsApproximate ? { commentsApproximate, commentsLabel } : {}),
    }));
}

async function readCards(main, memberPath, revealDocumentKey = null) {
  return main.evaluate((root, { selector, memberPath, revealDocumentKey }) => {
    const visible = (node) => node?.getClientRects().length > 0;
    const inline = (value) => value?.replace(/\s+/g, ' ').trim() || null;
    const content = (node) => visible(node) ? node.innerText?.trim() || null : null;
    const httpUrl = (value) => {
      if (!value || !URL.canParse(value, location.href)) return null;
      const url = new URL(value, location.href);
      return /^https?:$/.test(url.protocol) ? url.href : null;
    };
    const mediaSource = (media) => [
      media.currentSrc, media.getAttribute('src'), media.getAttribute('data-src'),
      ...Array.from(media.querySelectorAll('source[src]'), (node) => node.getAttribute('src')),
      media.getAttribute('poster'), media.getAttribute('href'),
    ].map(httpUrl).find(Boolean) || null;
    const celebrationImage = 'img[alt="View celebration image" i]';
    const mediaUrls = (card) => {
      const attachment = [
        '[data-view-name="feed-update-image"]',
        '[data-view-name="feed-update-video"]',
        '[data-view-name="feed-article"]',
        '.update-components-image',
        '.update-components-article',
        '.feed-shared-image',
      ].join(',');
      const urls = new Set();
      for (const media of card.querySelectorAll('img, video, audio, a[download]')) {
        if (media.matches(celebrationImage)) continue;
        const image = media.localName === 'img';
        const videoCover = image && media.matches('img[src*="/videocover-"], img[data-src*="/videocover-"]');
        // LinkedIn hides its cover image after the player starts using a blob URL.
        if (!videoCover && (!visible(media) || (image && !media.closest(attachment) && !media.matches(photoSelector)))) continue;
        const source = mediaSource(media);
        if (source) urls.add(source);
      }
      return [...urls];
    };
    const linkedIn = (href) => {
      try {
        const url = new URL(href, location.href);
        if (!/^(www\.)?linkedin\.com$/.test(url.host)) return null;
        url.search = '';
        url.hash = '';
        return url;
      } catch {
        return null;
      }
    };
    const articleCover = (card, article) => {
      if (!article) return null;
      const legacy = '.update-components-article, .feed-shared-article';
      const selector = '[data-view-name="feed-article-image"] img, [data-view-name="feed-article"] img, :is(' + legacy + ') img';
      const matchesArticle = (link) => link && linkedIn(link.href)?.href === article.url.href;
      return [...card.querySelectorAll(selector)].filter((image) =>
        matchesArticle(image.closest('a[href]')) ||
        [...(image.closest(legacy)?.querySelectorAll('a[href]') ?? [])].some(matchesArticle))
        .map(mediaSource).find(Boolean) || null;
    };
    const number = '([\\d][\\d,.]*(?:\\s?[KMB])?)';
    const labeled = (label) => new RegExp('(?:^|\\b)' + number + '\\s+' + label + '\\b', 'i');
    const photoSelector = ':is([data-view-name="feed-update-image"] img, img[data-view-name="feed-update-image"], .update-components-image img, .feed-shared-image img, figure img[alt="View image" i]):not(' + celebrationImage + ')';
    const documentSelector = [
      '[data-view-name="feed-update-document"]',
      '[data-view-name="feed-document"]',
      '[data-view-name="feed-document-container"]',
      '[data-test-id="document-viewer"]',
      '.update-components-document',
      '.feed-shared-document',
      '[role="region"][aria-label^="Document" i]',
      'iframe[title*="document viewer" i]',
    ].join(',');
    const attachmentMetadata = (card, description, article) => {
      const formats = [];
      const document = card.querySelector(documentSelector);
      let documentTitle = null;
      let documentPages = null;
      let documentCoverUrl = null;
      if (document) {
        const firstPage = document.querySelector('[data-page-card="true"]');
        const cover = firstPage?.querySelector('img[src], img[data-src]') ||
          document.querySelector('img[src*="/feedshare-document-cover-images"], img[data-src*="/feedshare-document-cover-images"]');
        if (cover) documentCoverUrl = mediaSource(cover);
        const documentLabels = [document.getAttribute('aria-label'),
          ...Array.from(document.querySelectorAll('[aria-label], [aria-valuetext], [role="status"], span'), (element) =>
            element.getAttribute('aria-valuetext') || element.getAttribute('aria-label') || content(element)),
          content(document)];
        for (const label of documentLabels) {
          const text = inline(label);
          const count = text?.match(/\b(?:page|slide)\s+\d+\s+(?:of|\/)\s+(\d+)\b/i) ||
            text?.match(/^(\d+)\s+pages?$/i) ||
            text?.match(/^\d+\s*\/\s*(\d+)$/);
          if (count && Number(count[1]) > 0) {
            documentPages = Number(count[1]);
            break;
          }
        }
        const title = document.querySelector('[data-view-name="feed-document-title"], [data-view-name="feed-update-document-title"], .update-components-document__title, .feed-shared-document__title, [role="heading"], h3, h4');
        const label = document.getAttribute('aria-label');
        const viewerHeader = document.closest('[componentkey^="document-container-"]')?.parentElement;
        const headerText = [...(viewerHeader?.children ?? [])].filter((element) => !element.contains(document)).map(content).filter(Boolean).join(' ');
        const headerTitle = inline(headerText)?.match(/^(.+?)\s*·\s*\d+\s+pages?\b/i)?.[1];
        documentTitle = inline(content(title) ||
          label?.match(/^document(?: viewer)?:\s*(.+)$/i)?.[1] || headerTitle);
        const nextPage = [...document.querySelectorAll('button, [role="button"]')].some((button) =>
          visible(button) && !button.matches(':disabled, [aria-disabled="true"]') &&
          /^(?:go to )?next (page|slide)\b/i.test(button.getAttribute('aria-label') || content(button) || ''));
        formats.push(documentPages > 1 || (documentPages === null && nextPage) ? 'document_carousel' : 'document');
      }
      // The empty player and its button render before the video element does.
      if (card.querySelector('video, [data-vjs-player], button[aria-label="Play video" i], [data-view-name="feed-update-video"], img[src*="/videocover-"], img[data-src*="/videocover-"]')) {
        formats.push('video');
      }
      const photos = [...card.querySelectorAll(photoSelector)].filter((image) => !document?.contains(image));
      if (photos.length) formats.push(photos.length > 1 ? 'multi_image' : 'image');
      if (article) formats.push('linkedin_article');
      const externalPreview = [...card.querySelectorAll('a[data-view-name="feed-article"][href], .update-components-article a[href], .feed-shared-article a[href]')]
        .some((link) => {
          const url = new URL(link.href, location.href);
          return /^https?:$/.test(url.protocol) && (!/(^|\.)linkedin\.com$/i.test(url.hostname) || url.pathname.startsWith('/redir/'));
        });
      if (externalPreview) formats.push('external_link_preview');
      if (!formats.length && description && !card.querySelector('[data-view-name*="poll"], [data-view-name*="event"], iframe, object, embed, audio')) {
        formats.push('text_only');
      }
      return { formats, documentTitle, documentPages, documentCoverUrl };
    };

    return [...root.querySelectorAll(selector)].filter((card) =>
      visible(card) && !card.parentElement?.closest(selector)).map((card) => {
      const links = [...card.querySelectorAll('a[href]')].filter(visible)
        .map((link) => ({ link, url: linkedIn(link.href) })).filter(({ url }) => url);
      const body = card.querySelector('.update-components-text, .feed-shared-update-v2__description, [data-test-id="main-feed-activity-card__commentary"], [data-view-name="feed-commentary"], [data-testid="expandable-text-box"]');
      const actor = card.querySelector('.update-components-actor, .feed-shared-actor');
      const actorLinks = links.filter(({ link, url }) => (actor?.contains(link) || link.matches('[data-view-name="feed-actor"]')) && url.pathname.startsWith('/in/'));
      // The newer cards expose the post author through the control menu and a profile link.
      const postMenu = card.querySelector('button[aria-label^="Open control menu for post by " i]');
      const menuAuthor = inline(postMenu?.getAttribute('aria-label')?.match(/^Open control menu for post by (.+)$/i)?.[1]);
      const profileName = (link) => inline(content(link)?.split('•')[0]);
      const actorLink = actorLinks.find(({ link }) => content(link)) || actorLinks[0] ||
        (menuAuthor && links.find(({ link, url }) =>
          url.pathname.startsWith('/in/') && !body?.contains(link) && profileName(link) === menuAuthor));
      const author = inline(content(actor?.querySelector('.update-components-actor__title, .feed-shared-actor__title')) ||
        profileName(actorLink?.link) || actorLink?.link.getAttribute('aria-label'));
      const header = content(card.querySelector('.update-components-header, .feed-shared-header, [data-view-name="feed-header"]'));
      const otherActor = actorLink && actorLink.url.pathname.replace(/\/$/, '').toLowerCase() !== memberPath.toLowerCase();
      const repost = /\breposted (this|it)\b/i.test(header || '');
      const reaction = /\b(commented on|likes this|reacted to|celebrates this|supports this|loves this|finds this|is curious about this)\b/i.test(header || '');
      const urnPattern = /^urn:li:(activity|ugcPost|share):\d+$/;
      const ownerLinks = links.filter(({ link, url }) => !body?.contains(link) &&
        /^\/analytics\/post-summary\/urn:li:activity:\d+\/?$/.test(url.pathname));
      const ownerIds = new Set(ownerLinks.map(({ url }) => url.pathname.split('/')[3]));
      const cardUrn = card.getAttribute('data-urn');
      const conflicting = cardUrn?.startsWith('urn:li:activity:') && !ownerIds.has(cardUrn);
      const analytics = ownerIds.size === 1 && !conflicting ? ownerLinks[0] : null;
      const ownerUrn = analytics?.url.pathname.split('/')[3];
      const urn = ownerUrn || cardUrn || [...card.querySelectorAll('[data-urn]')]
        .map((node) => node.getAttribute('data-urn')).find((value) => urnPattern.test(value));
      const postLink = links.find(({ link, url }) => !body?.contains(link) && /^\/(feed\/update\/urn:li:|posts\/)/.test(url.pathname));
      const pulseLinks = links.filter(({ url }) => url.pathname.startsWith('/pulse/'));
      const article = pulseLinks.find(({ link }) => link.matches('[data-view-name="feed-article-description"], [data-view-name="feed-article"]')) ||
        pulseLinks.find(({ link }) => link.matches('[data-view-name="feed-article-image"]')) ||
        pulseLinks.find(({ link }) => content(link)) || pulseLinks[0];
      const time = card.querySelector('time');
      const date = card.querySelector('.update-components-actor__sub-description, .feed-shared-actor__sub-description');
      const rawDescription = content(body);
      const moreLabel = /^(?:…|\.\.\.)\s*(?:see\s+)?more$/i;
      const hasMoreButton = body && [...body.querySelectorAll('button, [role="button"]')]
        .some((button) => moreLabel.test(content(button) || ''));
      const description = hasMoreButton
        ? rawDescription?.replace(/(?:^|\s)(?:…|\.\.\.)\s*(?:see\s+)?more$/i, '').trimEnd() || null
        : rawDescription;
      const cardText = card.innerText;
      const outsideBody = rawDescription ? cardText.replace(rawDescription, '') : cardText;
      const prefix = rawDescription ? cardText.split(rawDescription, 1)[0] : cardText.split(/Like\b/, 1)[0];
      const relativeDate = prefix.split('\n').map((line) => line.trim())
        .find((line) => /^\d+\s?(?:mo|[smhdwy])(?:\s+ago)?(?:\s*[•·]|\s*$)/i.test(line))?.split(/[•·]/)[0].trim();
      // Reactions and comments in All activity can wrap somebody else's post.
      // Their metrics belong to the original post, including for a bare repost.
      const eligible = !reaction && (!otherActor || repost) && Boolean(urn || postLink || article || description);
      const social = card.querySelector('.social-details-social-counts, [data-view-name="feed-social-counts"]');
      const labels = [...card.querySelectorAll('button, a, [aria-label]')].filter(node => visible(node) && !body?.contains(node))
        .flatMap((node) => [node.getAttribute('aria-label'), content(node)]);
      labels.unshift(content(social));
      const impressionLabel = outsideBody.split('\n').findLast((line) =>
        new RegExp('^' + number + '\\s+(?:post )?impressions?$', 'i').test(line.trim()));
      const statsLabels = new Set();
      const ownMetrics = !otherActor && !repost;
      const displayedDate = content(time) || inline(content(date)?.split('•')[0]) || relativeDate || null;
      const evidence = /^[\d,.]+\s*[KMB]?\s+(?:(?:post|video|profile|total)\s+)?(?:impressions?|reactions?|comments?|reposts?|views?|saves?|sends?|clicks?|members reached|followers gained)\b/i;
      for (const label of [...labels, ...outsideBody.split('\n')]) {
        const text = inline(label);
        if (text && text.length <= 120 && evidence.test(text)) statsLabels.add(text);
      }
      for (const button of card.querySelectorAll('button[aria-label]')) {
        if (!visible(button) || body?.contains(button)) continue;
        const name = button.getAttribute('aria-label');
        const value = inline(content(button));
        if (/^(?:reactions?|comments?|reposts?)\b/i.test(name) && /^[\d,.]+\s*[KMB]?$/i.test(value)) {
          statsLabels.add(value + ' [' + name + ']');
          labels.push(value + ' ' + name.split(' ')[0]);
        }
      }
      // Keep the displayed token paired with the count and its precision.
      // Prefer exact accessible labels over rounded text on the same card.
      const counts = {};
      const collectCount = (field, name, badge, sources = labels) => {
        const candidates = [];
        if (ownMetrics) {
          const pattern = labeled(name);
          const standalone = new RegExp('^' + number + '\\s+' + name + '$', 'i');
          for (const label of sources) {
            const match = inline(label)?.match(pattern);
            if (match) candidates.push(match[1]);
          }
          for (const label of statsLabels) {
            const match = label.match(standalone);
            if (match) candidates.push(match[1]);
          }
          if (badge) {
            const value = inline(content(card.querySelector('[data-view-name="' + badge + '"]')));
            if (value) candidates.push(value);
          }
        }
        let selected = null;
        for (const token of candidates) {
          const match = token.match(/^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*([KMB])?$/i);
          if (!match) continue;
          const [, whole, fraction = '', unit] = match;
          const places = unit ? { K: 3, M: 6, B: 9 }[unit.toUpperCase()] : 0;
          if (fraction.length > places) continue;
          const value = Number(whole.replaceAll(',', '') + fraction.padEnd(places, '0'));
          if (!Number.isSafeInteger(value)) continue;
          if (unit) statsLabels.add(token + ' ' + field);
          if (!selected || !unit) selected = { value: String(value), token, approximate: Boolean(unit) };
          if (!unit) break;
        }
        counts[field] = selected?.value ?? null;
        counts[field + 'Label'] = selected?.token ?? null;
        counts[field + 'Approximate'] = selected?.approximate ?? null;
      };
      collectCount('impressions', '(?:post )?impressions?', null, [impressionLabel, ...labels]);
      collectCount('reactions', '(?:total )?reactions?', 'reaction-button');
      collectCount('comments', 'comments?', 'feed-comment-button');
      collectCount('reposts', 'reposts?', 'feed-share-button');
      collectCount('views', '(?:video )?views?', null, []);
      collectCount('saves', 'saves?', null, []);
      collectCount('sends', 'sends?', null, []);
      const articleTitle = inline(content(article?.link));
      const articleCoverUrl = articleCover(card, article);
      const attachments = mediaUrls(card);
      const metadata = attachmentMetadata(card, description, article);
      for (const cover of [articleCoverUrl, metadata.documentCoverUrl]) {
        if (cover && !attachments.includes(cover)) attachments.push(cover);
      }
      const postUrl = urnPattern.test(urn) ? location.origin + '/feed/update/' + urn + '/' : postLink?.url.href;
      const type = repost ? 'repost' : article && !description ? 'article' : 'post';
      const key = urn || postUrl || article?.url.href || card.getAttribute('componentkey') || description || inline(cardText)?.slice(0, 120);
      if (revealDocumentKey && key === revealDocumentKey) {
        const viewer = card.querySelector(documentSelector);
        const documentPanel = viewer?.closest('[componentkey^="document-container-"]') || viewer;
        (visible(documentPanel) ? documentPanel : card).scrollIntoView({ block: 'center' });
      }
      return {
        key,
        excluded: Boolean(reaction || repost || otherActor),
        activityId: urn?.match(/^urn:li:activity:(\d+)$/)?.[1] || postUrl?.match(/activity[-:](\d+)/)?.[1],
        item: eligible ? {
          type,
          cardText,
          postUrl,
          analyticsUrl: ownMetrics ? analytics?.url.href || null : null,
          displayedDate,
          ...counts,
          ...metadata,
          url: type === 'article' ? article.url.href : postUrl || article?.url.href || null,
          author,
          date: time?.getAttribute('datetime') || displayedDate,
          dateSource: time?.getAttribute('datetime') ? 'time-element' : displayedDate ? 'displayed' : null,
          content: description,
          articleTitle,
          articleUrl: article?.url.href || null,
          articleCoverUrl,
          mediaUrls: attachments,
          statsLabels: ownMetrics ? [...statsLabels] : [],
        } : null,
      };
    });
  }, { selector: cardSelector, memberPath, revealDocumentKey });
}

function appendedRows(previous, current) {
  // Keep the same rows from being emitted when LinkedIn retains them after scrolling.
  for (let overlap = Math.min(previous.length, current.length); overlap > 0; overlap -= 1) {
    const tail = previous.slice(-overlap);
    if (tail.every((row, index) => row.key === current[index].key)) return current.slice(overlap);
  }
  return current;
}

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const singaporeDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore' });

function isCalendarDay(value) {
  const timestamp = Date.parse(value);
  return datePattern.test(value) && Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().slice(0, 10) === value;
}

export function publicationDay(date, activityId) {
  if (isCalendarDay(date)) return date;
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(date)) {
    const timestamp = Date.parse(date);
    if (Number.isFinite(timestamp)) return singaporeDay.format(timestamp);
  }
  // LinkedIn's numeric post IDs encode the publication timestamp in milliseconds.
  if (/^\d{19}$/.test(activityId)) {
    return singaporeDay.format(Number(BigInt(activityId) >> 22n));
  }
  return null;
}

export async function scanActivity(page, url, options = {}) {
  let result = await collectFeed(page, url, options);
  if (!result.recovery && result.items.length && !['browser-crashed', 'sign-in-required', 'unavailable'].includes(result.status)) {
    const unknown = result.items.filter(row => !row.author || (!row.content && !row.articleUrl && !row.formats.length));
    if (unknown.length) result.unrecognizedCards = unknown.length;
    if (unknown.length === result.items.length) {
      result = await recoveryReport(page, result, [{ missing: ['recognisable-feed-cards'] }]);
    }
  }
  result.capturedAt = new Date().toISOString();
  result.requestedCountReached = result.requestedCount == null ? null : result.items.length >= result.requestedCount;
  return result;
}

async function collectFeed(page, url, {
  untilCarousel = false,
  all = false,
  since,
  count = Infinity,
  pages,
  articlesOnly = false,
  authoredOnly = false,
  includeCardText = false,
  inspectFeed = false,
} = {}) {
  const useDefaultBatch = !all && !since && !untilCarousel && count === Infinity;
  pages ??= useDefaultBatch ? 1 : Infinity;
  const source = activityUrl(url);
  const result = { source, status: 'unavailable', pagesScanned: 0, scrolls: 0, items: [],
    authoredOnly, requestedCount: Number.isFinite(count) ? count : null, fullHistoryVerified: false };
  const undated = new Set();
  if (since) Object.assign(result, { since, undatedSkipped: 0 });
  const response = await page.goto(source, { waitUntil: 'domcontentloaded' });
  if (restricted(page)) return { ...result, status: 'sign-in-required' };

  const loaded = new URL(page.url());
  const expected = new URL(source);
  if (!response?.ok() || loaded.origin !== expected.origin ||
      loaded.pathname.replace(/\/$/, '') !== expected.pathname.replace(/\/$/, '')) {
    return { ...result, httpStatus: response?.status() ?? null };
  }

  const signIn = page.locator('input[type=password]:visible, form[action*="login"] input:visible, iframe[src*="captcha"]:visible').first();
  const blocked = async () => restricted(page) || await signIn.isVisible();
  const onFeed = () => {
    const here = new URL(page.url());
    return here.origin === expected.origin && here.pathname === loaded.pathname;
  };
  const main = page.locator('main').first();
  const modernFeed = main.locator('[role="list"][componentkey^="container-update-list"]').first();
  const cards = main.locator(':is(' + cardSelector + '):visible').first();
  const empty = main.getByText(emptyMessage).first();
  if (inspectFeed) {
    await page.waitForTimeout(2000);
    if (await blocked()) return { ...result, status: 'sign-in-required' };
    if (!onFeed()) return result;
    return { ...result, status: 'inspection-only', structure: await inspectStructure(page) };
  }
  const ready = await cards.or(empty).or(signIn).first().waitFor({ state: 'visible', timeout: 12000 })
    .then(() => true, (error) => {
      if (error.name !== 'TimeoutError') throw error;
      return false;
    });
  if (await blocked()) return { ...result, status: 'sign-in-required' };
  if (!onFeed()) return result;
  if (!ready) return recoveryReport(page, result, [{ missing: ['feed-cards'] }]);
  if (await empty.isVisible() && !await cards.isVisible()) return { ...result, status: 'empty' };

  const memberPath = expected.pathname.split('/recent-activity/')[0];
  const deadline = Date.now() + (all || since ? 600_000 : 90_000);
  const capturedByKey = new Map();
  function refreshMetrics(rows) {
    for (const { key, item } of rows) {
      const saved = capturedByKey.get(key);
      if (!saved || !item || (authoredOnly && !item.analyticsUrl)) continue;
      for (const field of metrics) {
        if (item[field] == null) continue;
        if (saved[field + 'Approximate'] === false && item[field + 'Approximate']) continue;
        for (const suffix of ['', 'Label', 'Approximate']) saved[field + suffix] = item[field + suffix];
      }
      saved.statsLabels = [...new Set([...saved.statsLabels, ...item.statsLabels])];
    }
  }
  const finishCarousel = async (key, item) => {
    if (!item.documentCoverUrl) {
      await readCards(main, memberPath, key);
      const waitUntil = Date.now() + 4500;
      while (Date.now() < waitUntil) {
        await page.waitForTimeout(350);
        if (restricted(page) || !await main.isVisible()) break;
        const current = (await readCards(main, memberPath)).find((row) => row.key === key)?.item;
        if (current?.documentCoverUrl) {
          item.documentCoverUrl = current.documentCoverUrl;
          item.mediaUrls = [...new Set([...item.mediaUrls, ...current.mediaUrls])];
          break;
        }
      }
    }
    return { ...result, status: 'carousel-found' };
  };
  const scrollToEnd = (retry = false) => main.evaluate(async (element, retryScroll) => {
    const scrollable = element.scrollHeight > element.clientHeight && /auto|scroll/.test(getComputedStyle(element).overflowY)
      ? element : document.scrollingElement;
    if (retryScroll) {
      scrollable.scrollTop -= scrollable.clientHeight;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    scrollable.scrollTop = scrollable.scrollHeight;
  }, retry);
  try {
    let previous = [];
    let current;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await page.waitForTimeout(750);
      if (await blocked()) return { ...result, status: 'sign-in-required' };
      if (!onFeed()) return result;
      current = await readCards(main, memberPath);
      const issues = firstPageIssues(current, authoredOnly);
      if (!issues.length) break;
      if (attempt === 2) return recoveryReport(page, result, issues);
    }
    while (current.length) {
      refreshMetrics(current);
      result.pagesScanned += 1;
      for (const { key, item } of current) {
        const captured = capturedByKey.get(key);
        if (!captured || !item) continue;
        const formats = new Set([...captured.formats, ...item.formats]);
        if (formats.size > 1) formats.delete('text_only');
        if (formats.has('multi_image')) formats.delete('image');
        if (formats.has('document_carousel')) formats.delete('document');
        captured.formats = [...formats];
        captured.documentTitle ??= item.documentTitle;
        captured.documentPages ??= item.documentPages;
        captured.documentCoverUrl ??= item.documentCoverUrl;
        captured.articleCoverUrl ??= item.articleCoverUrl;
        captured.mediaUrls = [...new Set([...captured.mediaUrls, ...item.mediaUrls])];
      }
      const existingCarousel = untilCarousel && [...capturedByKey].find(([, item]) => item.formats.includes('document_carousel'));
      if (existingCarousel) {
        return await finishCarousel(...existingCarousel);
      }
      for (const { key, activityId, item } of current) {
        if (authoredOnly && !item?.analyticsUrl) continue;
        if (item && !capturedByKey.has(key) && (!articlesOnly || item.articleUrl)) {
          if (!includeCardText) delete item.cardText;
          item.activityId = activityId ?? null;
          if (since) {
            const day = publicationDay(item.date, activityId);
            if (!day) {
              undated.add(key);
              result.undatedSkipped = undated.size;
              continue;
            }
            if (undated.delete(key)) result.undatedSkipped = undated.size;
            if (day < since) continue;
            if (!publicationDay(item.date)) item.dateSource = 'activity-id-estimate';
            item.date = day;
          }
          result.items.push(item);
          capturedByKey.set(key, item);
          if (untilCarousel && item.formats.includes('document_carousel')) {
            return await finishCarousel(key, item);
          }
        }
        if (result.items.length >= count) return { ...result, status: 'count-reached' };
      }

      if (result.pagesScanned >= pages) return { ...result, status: 'page-limit' };
      if (Date.now() >= deadline) return { ...result, status: 'time-limit' };

      const more = main.locator(moreSelector).filter({ hasText: /^\s*(show|load) more( results| activity| posts)?\s*$/i }).first();
      const useButton = !await modernFeed.count() && await more.isVisible() && await more.isEnabled();
      if (useButton) {
        await more.click({ timeout: 3000 });
      } else {
        result.scrolls++;
        await scrollToEnd();
      }

      previous = current;
      const retryAt = Date.now() + 1600;
      const waitUntil = Math.min(deadline, Date.now() + 5000);
      let retried = false;
      do {
        await page.waitForTimeout(350);
        if (await blocked()) return { ...result, status: 'sign-in-required' };
        if (!onFeed()) return { ...result, status: 'unavailable' };
        if (!await main.isVisible()) return recoveryReport(page, result, [{ missing: ['feed-container'] }]);
        current = await readCards(main, memberPath);
        refreshMetrics(current);
        if (appendedRows(previous, current).length) break;
        if (!useButton && !retried && Date.now() >= retryAt) {
          result.scrolls++;
          await scrollToEnd(true);
          retried = true;
        }
      } while (Date.now() < waitUntil);

      if (!current.length) return recoveryReport(page, result, [{ missing: ['feed-cards'] }]);
      if (!appendedRows(previous, current).length) {
        return { ...result, status: Date.now() >= deadline ? 'time-limit' : 'no-more-loaded' };
      }
    }
    return result;
  } catch (error) {
    if (page.isClosed() || /\b(?:page|target) crashed\b/i.test(error.message)) {
      return { ...result, status: 'browser-crashed' };
    }
    if (await blocked()) return { ...result, status: 'sign-in-required' };
    if (!onFeed()) return { ...result, status: 'unavailable' };
    if (error.name === 'TimeoutError' || /(?:locator|page)\.evaluate/.test(error.message)) {
      return recoveryReport(page, result, [{ missing: ['feed-extraction'] }]);
    }
    throw error;
  }
}

function positiveInteger(value, option) {
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1) {
    throw new Error(option + ' must be a positive integer.');
  }
  return number;
}

export async function saveActivityCsv(items, { directory = process.cwd(), output, date = new Date(), report = {} } = {}) {
  const capturedAt = date.toISOString();
  const stamp = capturedAt.replaceAll(':', '-') + '-' + randomUUID().slice(0, 8);
  const metadata = {
    capturedAt, source: report.source, authoredOnly: report.authoredOnly,
    requestedCount: report.requestedCount, requestedCountReached: report.requestedCountReached,
    savedCount: items.length, pagesScanned: report.pagesScanned, scrolls: report.scrolls,
    stopReason: report.status, fullHistoryVerified: false,
  };
  const year = String(date.getUTCFullYear());
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const destination = resolve(directory, output || join('linkedin', 'recent-activity', year, month, stamp + '.csv'));
  const encode = (value) => {
    const field = String(value ?? '');
    return /[",\r\n]/.test(field) ? '"' + field.replaceAll('"', '""') + '"' : field;
  };
  const columns = items.some(item => item.cardText !== undefined) ? [...csvColumns, 'cardText'] : csvColumns;
  const rows = items.map((item, index) => {
    const row = { ...item, ...metadata, rank: index + 1 };
    return columns.map((column) =>
      encode(['mediaUrls', 'formats', 'statsLabels'].includes(column)
        ? JSON.stringify(row[column] ?? []) : row[column])).join(',');
  });
  const csv = [columns.join(','), ...rows, ''].join('\r\n');
  await mkdir(dirname(destination), { recursive: true });
  const temporary = join(dirname(destination), '.linkedin-scan-' + randomUUID());
  try {
    await writeFile(temporary, csv, { flag: 'wx', mode: 0o600 });
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
  return destination;
}

export async function saveScan(report, options = {}) {
  if (report.recovery || report.status === 'inspection-only' || report.status === 'sign-in-required') return;
  if (!report.items.length && ['unavailable', 'browser-crashed'].includes(report.status)) return;
  return saveActivityCsv(report.items, { ...options, date: new Date(report.capturedAt), report });
}

async function run(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      count: { type: 'string' },
      pages: { type: 'string' },
      all: { type: 'boolean' },
      since: { type: 'string' },
      'inspect-feed': { type: 'boolean' },
      'include-card-text': { type: 'boolean' },
      'authored-only': { type: 'boolean' },
      'articles-only': { type: 'boolean' },
      'until-carousel': { type: 'boolean' },
      output: { type: 'string' },
      login: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log('Usage: npm run --silent activity -- [profile URL] [--count N] [--pages N] [--all | --since YYYY-MM-DD] [--authored-only] [--inspect-feed] [--include-card-text] [--articles-only] [--until-carousel] [--output FILE] [--login]');
    return;
  }
  if (positionals.length > 1) throw new Error('Provide at most one LinkedIn profile URL.');
  const profile = positionals[0] || process.env.LINKEDIN_PROFILE_URL;
  let url = !values.login && profile ? activityUrl(profile) : null;
  const untilCarousel = values['until-carousel'];
  const { all, since } = values;
  if (since !== undefined && !isCalendarDay(since)) throw new Error('--since must be a valid YYYY-MM-DD date.');
  if (all && (since || untilCarousel || values.count || values.pages)) {
    throw new Error('--all cannot be combined with --since, --until-carousel, --count, or --pages.');
  }
  const count = values.count === undefined ? undefined : positiveInteger(values.count, '--count');
  const pages = values.pages === undefined ? undefined : positiveInteger(values.pages, '--pages');

  await mkdir(profileDirectory, { recursive: true, mode: 0o700 });
  if (values.login) {
    const browser = spawn(chromeExecutable(), [
      '--user-data-dir=' + profileDirectory,
      '--no-first-run',
      '--disable-background-mode',
      '--new-window',
      origin + '/login',
    ], { detached: true, stdio: 'ignore' });
    await once(browser, 'spawn');
    browser.unref();
    console.error('Sign in directly in Chrome, then close the dedicated Chrome window before scanning.');
    return;
  }

  const context = await chromium.launchPersistentContext(profileDirectory, {
    channel: 'chrome',
    headless: false,
    locale: 'en-US',
    ignoreDefaultArgs: ['--password-store=basic', '--use-mock-keychain'],
  });
  try {
    const tabs = context.pages();
    const page = (!url && tabs.find(tab => linkedinPage(tab) && !restricted(tab))) ||
      tabs.find(tab => tab.url() === 'about:blank') || await context.newPage();
    if (all || since) {
      // The activity report reads media links and covers without playing videos.
      await page.route(/^https:\/\/[^/]+\.licdn\.com(?:.*\/playlist\/vid\/|\/.*mp4-|\/.*\.mp4(?:\?|$))/, route => route.abort());
    }
    if (!url) {
      const discovery = await discoverProfile(page, { restored: tabs.includes(page) });
      if (discovery.status !== 'found') {
        console.log(JSON.stringify(discovery));
        process.exitCode = discovery.status === 'sign-in-required' ? 2 : 1;
        return;
      }
      url = discovery.url;
    }
    const result = await scanActivity(page, url, { all, since, count, pages, articlesOnly: values['articles-only'],
      inspectFeed: values['inspect-feed'], authoredOnly: values['authored-only'], includeCardText: values['include-card-text'], untilCarousel });
    const directory = ['activity', 'stats'].includes(process.env.npm_lifecycle_event) ? process.env.INIT_CWD : process.cwd();
    const savedTo = await saveScan(result, { directory, output: values.output });
    if (savedTo) result.savedTo = savedTo;
    const { items, ...summary } = result;
    if (savedTo && all && result.authoredOnly) summary.mostCommented = mostCommented(items);
    console.log(JSON.stringify({ ...summary, count: items.length }, null, 2));
    if (result.recovery) {
      process.exitCode = 3;
    } else if (result.status === 'sign-in-required') {
      console.error('Sign in first with npm run --silent activity -- --login');
      process.exitCode = 2;
    } else if (['unavailable', 'browser-crashed'].includes(result.status)) {
      process.exitCode = 1;
    }
  } finally {
    await context.close();
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  run(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
