const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  DEFAULT_VOTING_DEADLINE_AT,
  DEFAULT_CLOUD_ENDPOINT,
  resolveDeadlineMs,
  buildResultsFromTallies,
  ensurePublished
} = require('../data/results');
const { readPublication } = require('../data/archives');

const sampleCategories = [
  {
    id: 'goty',
    en: 'GAME OF THE YEAR',
    cn: '年度最佳游戏',
    tab: 'game',
    nominees: [
      { id: 'alpha', name: '游戏甲', en: 'Alpha' },
      { id: 'beta', name: '游戏乙', en: 'Beta' },
      { id: 'gamma', name: '游戏丙', en: 'Gamma' }
    ]
  },
  {
    id: 'tie-award',
    en: 'TIE AWARD',
    cn: '并列奖项',
    tab: 'production',
    nominees: [
      { id: 'one', name: '作品一', en: 'One' },
      { id: 'two', name: '作品二', en: 'Two' }
    ]
  },
  {
    id: 'empty-award',
    en: 'EMPTY AWARD',
    cn: '空票奖项',
    tab: 'esports',
    nominees: [
      { id: 'none', name: '候选零', en: 'None' }
    ]
  }
];

test('default voting deadline is 2026-12-10 21:00 Beijing time', () => {
  assert.equal(DEFAULT_VOTING_DEADLINE_AT, '2026-12-10T21:00:00+08:00');
  assert.equal(resolveDeadlineMs(), Date.parse('2026-12-10T21:00:00+08:00'));
  assert.equal(resolveDeadlineMs('invalid-date'), Date.parse('2026-12-10T21:00:00+08:00'));
  const oldDeadline = '2026-12-10T00:00:00+08:00';
  assert.equal(resolveDeadlineMs(oldDeadline, DEFAULT_CLOUD_ENDPOINT + '/'), Date.parse(DEFAULT_VOTING_DEADLINE_AT));
  assert.equal(resolveDeadlineMs(oldDeadline, 'http://127.0.0.1:3001'), Date.parse(oldDeadline));
});

test('buildResultsFromTallies sorts nominees and resolves single, tied and empty winners', () => {
  const results = buildResultsFromTallies(sampleCategories, {
    totalVotes: 20,
    voters: 9,
    tallies: {
      goty: { alpha: 3, beta: 9, gamma: 2 },
      'tie-award': { one: 3, two: 3 }
    }
  });
  assert.equal(results.totalVotes, 20);
  assert.equal(results.voters, 9);

  const goty = results.categories.find((c) => c.id === 'goty');
  assert.deepEqual(goty.winners, ['beta']);
  assert.deepEqual(goty.nominees.map((n) => [n.id, n.votes, n.pct]), [
    ['beta', 9, 64.3],
    ['alpha', 3, 21.4],
    ['gamma', 2, 14.3]
  ]);

  const tie = results.categories.find((c) => c.id === 'tie-award');
  assert.deepEqual(tie.winners, ['one', 'two']);
  assert.equal(tie.nominees[0].pct, 50);

  const empty = results.categories.find((c) => c.id === 'empty-award');
  assert.deepEqual(empty.winners, []);
  assert.equal(empty.total, 0);
});

test('publication waits for complete consistent vote counts, then retries the same 37 votes', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'suyou-final-tally-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const complete = { totalVotes: 37, voters: 14, categories: { goty: 37 }, tallies: { goty: { alpha: 22, beta: 15 } } };
  const publish = summary => ensurePublished({
    now: Date.parse(DEFAULT_VOTING_DEADLINE_AT), availableAt: Date.parse(DEFAULT_VOTING_DEADLINE_AT),
    archiveDir: dir, categories: sampleCategories, fetchSummary: async () => summary
  });
  for (const invalid of [
    { ...complete, tallies: undefined }, { ...complete, tallies: { goty: { alpha: 22 } } },
    { ...complete, categories: { goty: 36, 'tie-award': 1 } },
    { ...complete, tallies: { ...complete.tallies, unknown: { extra: 1 } } },
    { ...complete, tallies: { goty: { alpha: 37, extra: 2 } } },
    { ...complete, tallies: { goty: { alpha: 38, beta: -1 } } },
    { ...complete, tallies: { goty: { alpha: 21.5, beta: 15.5 } } },
    { totalVotes: null, voters: 0, tallies: {} }, { totalVotes: 0, voters: 0, tallies: [] }
  ]) {
    const attempt = await publish(invalid);
    assert.ok(attempt.error);
    assert.equal(attempt.publication, null);
    assert.deepEqual(fs.readdirSync(dir), []);
  }
  const published = (await publish(complete)).publication;
  assert.equal(published.totalVotes, 37);
  assert.deepEqual(published.categories[0].nominees.map(n => n.votes), [22, 15, 0]);
  assert.deepEqual(readPublication(dir), published);
  assert.equal(buildResultsFromTallies(sampleCategories, { totalVotes: 0, voters: 0, tallies: {} }).totalVotes, 0);
});

test('ensurePublished waits until deadline, skips freezing on cloud error, and publishes once available', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'suyou-autopub-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const archiveDir = path.join(root, 'votes.json.archives');
  const deadline = Date.parse('2026-12-10T21:00:00+08:00');

  const early = await ensurePublished({
    now: deadline - 1000,
    availableAt: deadline,
    archiveDir,
    categories: sampleCategories,
    fetchSummary: async () => { throw new Error('should not fetch before deadline'); }
  });
  assert.equal(early.publication, null);
  assert.equal(readPublication(archiveDir), null);

  const failed = await ensurePublished({
    now: deadline,
    availableAt: deadline,
    archiveDir,
    categories: sampleCategories,
    fetchSummary: async () => { throw new Error('temporary network outage'); }
  });
  assert.equal(failed.publication, null);
  assert(failed.error);
  assert.equal(readPublication(archiveDir), null);

  let fetchCalls = 0;
  const published = await ensurePublished({
    now: deadline + 500,
    availableAt: deadline,
    archiveDir,
    categories: sampleCategories,
    fetchSummary: async () => {
      fetchCalls++;
      return { totalVotes: 12, voters: 5, tallies: { goty: { beta: 8, alpha: 4 } } };
    }
  });
  assert.equal(published.created, true);
  assert.equal(published.publication.totalVotes, 12);
  assert.deepEqual(published.publication.categories[0].winners, ['beta']);
  assert.equal(fetchCalls, 1);

  const second = await ensurePublished({
    now: deadline + 2000,
    availableAt: deadline,
    archiveDir,
    categories: sampleCategories,
    fetchSummary: async () => {
      fetchCalls++;
      return { totalVotes: 99, voters: 50, tallies: {} };
    }
  });
  assert.equal(second.created, false);
  assert.equal(second.publication.totalVotes, 12);
  assert.equal(fetchCalls, 1);
});

async function startMockCloud(summaryProvider) {
  const calls = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/.cloud/database/rest/rpc/vote_summary') {
      calls.push({ key: req.headers['x-wb-webapp-access-key'] });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(summaryProvider()));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, url: `http://127.0.0.1:${port}`, calls };
}

async function startAppServer(env) {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, HOST: '127.0.0.1', ...env },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let logs = '';
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server startup timeout:\n' + logs)), 6000);
    child.stdout.on('data', (chunk) => {
      logs += chunk.toString();
      if (logs.includes('溯游工作室票选已启动')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on('data', (chunk) => { logs += chunk.toString(); });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early (${code}):\n${logs}`));
    });
  });
  await ready;
  return { child, stop: () => child.kill('SIGTERM') };
}

test('server closes voting and auto-publishes cloud winners right at deadline', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'suyou-server-e2e-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const mockCloud = await startMockCloud(() => ({
    totalVotes: 37,
    voters: 14,
    categories: { goty: 37 },
    tallies: {
      goty: {
        gta6: 22,
        'phantom-blade-zero': 15
      }
    }
  }));
  t.after(() => mockCloud.server.close());

  const port = 38100 + Math.floor(Math.random() * 1000);
  const deadline = new Date(Date.now() + 700).toISOString();
  const dataFile = path.join(root, 'votes.json');
  const app = await startAppServer({
    PORT: String(port),
    DATA_FILE: dataFile,
    VOTING_DEADLINE_AT: deadline,
    CLOUD_ENDPOINT: mockCloud.url,
    CLOUD_PUBLISHABLE_KEY: 'wbpk_test_key'
  });
  t.after(() => app.stop());

  const base = `http://127.0.0.1:${port}`;

  // Before deadline
  const stateBefore = await (await fetch(`${base}/api/state`)).json();
  assert.equal(stateBefore.event.votingClosed, false);
  assert.equal(stateBefore.event.resultsOpen, false);
  assert.equal(stateBefore.event.publishedSnapshot, false);
  assert.equal(stateBefore.event.votingEndsAt, Date.parse(deadline));

  const resBefore = await fetch(`${base}/api/results`);
  assert.equal(resBefore.status, 403);
  const bodyBefore = await resBefore.json();
  assert.equal(bodyBefore.results, null);
  assert.equal(bodyBefore.availableAt, Date.parse(deadline));

  const pageBefore = await fetch(`${base}/results`);
  assert.equal(pageBefore.status, 200);

  // Wait past deadline for automatic timer publication
  await new Promise((resolve) => setTimeout(resolve, 1000));

  const resAfter = await fetch(`${base}/api/results`);
  assert.equal(resAfter.status, 200);
  const bodyAfter = await resAfter.json();
  assert(bodyAfter.results, 'Expected auto-published results after deadline');
  assert.equal(bodyAfter.results.totalVotes, 37);
  assert.equal(bodyAfter.results.voters, 14);
  const goty = bodyAfter.results.categories.find((c) => c.id === 'goty');
  assert.deepEqual(goty.winners, ['gta6']);
  assert.equal(goty.nominees[0].id, 'gta6');
  assert.equal(goty.nominees[0].votes, 22);
  assert.equal(mockCloud.calls.length, 1);
  assert.equal(mockCloud.calls[0].key, 'wbpk_test_key');

  const stateAfter = await (await fetch(`${base}/api/state`)).json();
  assert.equal(stateAfter.event.votingClosed, true);
  assert.equal(stateAfter.event.resultsOpen, true);
  assert.equal(stateAfter.event.publishedSnapshot, true);
  assert.equal(stateAfter.event.totalVotes, 37);
  assert.equal(stateAfter.categories.find((c) => c.id === 'goty').total, 37);
});
