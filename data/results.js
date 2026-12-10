const { createArchive, publishArchive, readPublication } = require('./archives');

const DEFAULT_VOTING_DEADLINE_AT = '2026-12-10T21:00:00+08:00';
const DEFAULT_CLOUD_ENDPOINT = 'https://tga2026-vote.app.workbuddy.host';
const DEFAULT_CLOUD_PUBLISHABLE_KEY = 'wbpk_RAfiDZV87lfCVLYCIsVx2i_koKqsmoDnjqi8P9mcDNluoNgES5IO3Yc';

function resolveDeadlineMs(raw = DEFAULT_VOTING_DEADLINE_AT, endpoint = '') {
  // 正式票库按迁移中的北京时间截止；旧站的零点配置不能提前冻结选票。
  if (endpoint.replace(/\/+$/, '').toLowerCase() === DEFAULT_CLOUD_ENDPOINT) {
    return Date.parse(DEFAULT_VOTING_DEADLINE_AT);
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : Date.parse(DEFAULT_VOTING_DEADLINE_AT);
}

function voteCount(value, label) {
  const count = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(count) || count < 0) throw new Error('票数无效：' + label);
  return count;
}

function checkCountMap(map, entries, label) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) throw new Error('缺少有效明细：' + label);
  const ids = new Set(entries.map(entry => entry.id));
  for (const id of Object.keys(map)) {
    if (!ids.has(id)) throw new Error('明细与本次提名不符：' + label);
  }
}

function buildResultsFromTallies(categories, summary = {}) {
  const totalVotes = voteCount(summary.totalVotes, '总票数');
  const voters = voteCount(summary.voters, '参与人数');
  if (voters > totalVotes) throw new Error('参与人数超过总票数');
  const { tallies, categories: categoryTotals } = summary;
  checkCountMap(tallies, categories, '各奖项候选得票');
  if (categoryTotals !== undefined) checkCountMap(categoryTotals, categories, '各奖项合计');
  let computedTotalVotes = 0;

  const resultCategories = categories.map((category) => {
    // 零票项目可以省略；已返回的项目必须有合法数值，最后再核对总数。
    const tally = Object.hasOwn(tallies, category.id) ? tallies[category.id] : {};
    checkCountMap(tally, category.nominees, category.id);
    const counts = category.nominees.map((nominee) => {
      const votes = Object.hasOwn(tally, nominee.id) ? voteCount(tally[nominee.id], nominee.id) : 0;
      return { id: nominee.id, name: nominee.name, en: nominee.en, votes };
    });
    const total = counts.reduce((sum, nominee) => sum + nominee.votes, 0);
    if (categoryTotals !== undefined) {
      const expected = Object.hasOwn(categoryTotals, category.id) ? voteCount(categoryTotals[category.id], category.id) : 0;
      if (total !== expected) throw new Error('候选合计与奖项票数不符：' + category.id);
    }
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

  if (computedTotalVotes !== totalVotes) throw new Error('各奖项合计与总票数不符');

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
    if (!summary || typeof summary !== 'object' || (Array.isArray(payload) && payload.length !== 1)) {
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
