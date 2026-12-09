const { createArchive, publishArchive, readPublication } = require('./archives');

const DEFAULT_VOTING_DEADLINE_AT = '2026-12-10T21:00:00+08:00';
const DEFAULT_CLOUD_ENDPOINT = 'https://tga2026-vote.app.workbuddy.host';
const DEFAULT_CLOUD_PUBLISHABLE_KEY = 'wbpk_RAfiDZV87lfCVLYCIsVx2i_koKqsmoDnjqi8P9mcDNluoNgES5IO3Yc';

function resolveDeadlineMs(raw = DEFAULT_VOTING_DEADLINE_AT) {
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : Date.parse(DEFAULT_VOTING_DEADLINE_AT);
}

function buildResultsFromTallies(categories, summary = {}) {
  const tallies = summary.tallies && typeof summary.tallies === 'object' ? summary.tallies : {};
  let computedTotalVotes = 0;

  const resultCategories = categories.map((category) => {
    const tally = tallies[category.id] && typeof tallies[category.id] === 'object' ? tallies[category.id] : {};
    const counts = category.nominees.map((nominee) => {
      const votes = Math.max(0, Number(tally[nominee.id] || 0));
      return { id: nominee.id, name: nominee.name, en: nominee.en, votes };
    });
    const total = counts.reduce((sum, nominee) => sum + nominee.votes, 0);
    computedTotalVotes += total;

    const nominees = counts
      .map((nominee) => ({
        ...nominee,
        pct: total ? Math.round((nominee.votes / total) * 1000) / 10 : 0
      }))
      .sort((a, b) => b.votes - a.votes);

    const best = nominees.length ? nominees[0].votes : 0;
    const winners = best > 0 ? nominees.filter((nominee) => nominee.votes === best).map((nominee) => nominee.id) : [];

    return {
      id: category.id,
      en: category.en,
      cn: category.cn,
      tab: category.tab,
      total,
      winners,
      nominees
    };
  });

  const totalVotes = Number.isFinite(Number(summary.totalVotes))
    ? Number(summary.totalVotes)
    : computedTotalVotes;
  const voters = Number.isFinite(Number(summary.voters))
    ? Number(summary.voters)
    : 0;

  return { totalVotes, voters, categories: resultCategories };
}

async function fetchCloudSummary(endpoint, publishableKey, { fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  if (!endpoint || !publishableKey || typeof fetchImpl !== 'function') {
    throw new Error('Cloud summary fetch is not configured');
  }
  const base = String(endpoint).replace(/\/+$/, '');
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await fetchImpl(`${base}/.cloud/database/rest/rpc/vote_summary`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-wb-webapp-access-key': publishableKey
      },
      body: '{}',
      signal: controller?.signal
    });
    if (!response.ok) {
      throw new Error(`Cloud vote_summary failed with status ${response.status}`);
    }
    const payload = await response.json();
    const summary = Array.isArray(payload) ? payload[0] : payload;
    if (!summary || typeof summary !== 'object' || !Number.isFinite(Number(summary.totalVotes))) {
      throw new Error('Cloud vote_summary returned invalid payload');
    }
    return summary;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function ensurePublished({
  now = Date.now(),
  availableAt,
  publication = null,
  archiveDir,
  categories,
  fetchSummary = null,
  fallbackResults = null
}) {
  if (publication) return { publication, created: false };
  if (now < availableAt) return { publication: null, created: false };

  const existing = readPublication(archiveDir);
  if (existing) return { publication: existing, created: false };

  let results;
  if (typeof fetchSummary === 'function') {
    try {
      const summary = await fetchSummary();
      results = buildResultsFromTallies(categories, summary);
    } catch (error) {
      return { publication: null, created: false, error };
    }
  } else if (typeof fallbackResults === 'function') {
    results = fallbackResults();
  } else {
    return { publication: null, created: false, error: new Error('No results source configured') };
  }

  const archiveSummary = createArchive(archiveDir, results, null, now);
  try {
    const published = publishArchive(archiveDir, {
      id: archiveSummary.id,
      archivedAt: archiveSummary.archivedAt,
      results
    }, now);
    return { publication: published, created: true };
  } catch (error) {
    if (error && error.code === 'EEXIST') {
      return { publication: readPublication(archiveDir), created: false };
    }
    throw error;
  }
}

module.exports = {
  DEFAULT_VOTING_DEADLINE_AT,
  DEFAULT_CLOUD_ENDPOINT,
  DEFAULT_CLOUD_PUBLISHABLE_KEY,
  resolveDeadlineMs,
  buildResultsFromTallies,
  fetchCloudSummary,
  ensurePublished
};
