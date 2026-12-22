// Keep health checks independent of user filters. A date or article filter can
// legitimately return zero matches from a healthy first page.
export function firstPageIssues(rows, authoredOnly) {
  if (!rows.length) return [{ missing: ['feed-cards'] }];
  const issues = [];
  for (const [index, { item, activityId, excluded }] of rows.entries()) {
    if (excluded || item?.type === 'repost') continue;
    const missing = [];
    if (!item) missing.push('card-identity');
    else {
      if (!item.author) missing.push('author');
      if (!item.postUrl && !item.articleUrl) missing.push('post-link');
      if (!item.content && !item.articleUrl && !item.formats.length) missing.push('caption-or-attachment');
      if (!item.date) missing.push('date-or-age');
      if (authoredOnly && !item.analyticsUrl) missing.push('owner-analytics');
      if (!item.analyticsUrl && !authoredOnly && !item.statsLabels.length &&
          [item.impressions, item.reactions, item.comments, item.reposts].every(value => value == null)) {
        missing.push('visible-statistics');
      }
      if (item.analyticsUrl) {
        if (!activityId) missing.push('activity-id');
        // A reaction, comment, save or send may genuinely be absent. An
        // abbreviation is valid visible evidence even without an exact count.
        if (item.impressions == null && !item.statsLabels.some(label => /\bimpressions?\b/i.test(label))) {
          missing.push('impressions');
        }
      }
    }
    if (missing.length) issues.push({ position: index + 1, missing });
  }
  return issues;
}

// Independent of the collector's selectors. Never include text, attribute
// values, URLs, screenshots, cookies or page HTML in the recovery report.
export async function inspectStructure(page) {
  return page.evaluate(() => {
    const root = document.querySelector('main, [role="main"]') || document.body;
    const signatures = new Map();
    for (const el of root.querySelectorAll('*')) {
      if (!el.getClientRects().length) continue;
      const attributes = el.getAttributeNames().filter(name =>
        /^(role|datetime|href|aria-label|componentkey|data-[a-z-]{1,40})$/.test(name)).sort();
      if (!attributes.length && !el.matches('article, time, button, section, li')) continue;
      const signature = el.localName + attributes.map(name => '[' + name + ']').join('');
      signatures.set(signature, (signatures.get(signature) || 0) + 1);
    }
    return Object.fromEntries([...signatures].slice(0, 60));
  });
}

export async function recoveryReport(page, result, issues) {
  return {
    ...result, status: 'ui-change-suspected',
    recovery: {
      action: 'inspect-feed-and-repair',
      instruction: 'Agent: follow SKILL.md recovery now. Inspect the rendered feed with --inspect-feed, fix confirmed selector changes, test, then retry one batch.',
      affected: issues.length, examples: issues.slice(0, 5),
      structure: await inspectStructure(page).catch(() => null),
    },
  };
}
