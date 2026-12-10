const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { randomUUID } = require('node:crypto');
const { readArchive, listArchives } = require('../data/archives');

async function startSite(env) {
  const reservation = http.createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const password = randomUUID();
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, HOST: '127.0.0.1', RESULTS_DEMO: '0', ...env, PORT: String(port), ADMIN_PASSWORD: password },
    stdio: ['ignore', 'pipe', 'inherit']
  });
  const stopped = once(child, 'exit');
  const stop = async () => { child.kill(); await stopped; };
  try {
    const lines = createInterface({ input: child.stdout });
    for await (const line of lines) {
      if (line.includes('溯游工作室票选已启动')) break;
    }
    const root = 'http://127.0.0.1:' + port;
    const login = await fetch(root + '/api/admin/login', {
      method: 'POST', body: JSON.stringify({ password })
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    return {
      stop,
      get: route => fetch(root + route, { headers: { cookie } }),
      post: (route, body) => fetch(root + '/api/admin/' + route, {
        method: 'POST', headers: { cookie }, body: JSON.stringify(body)
      })
    };
  } catch (error) {
    await stop();
    throw error;
  }
}

test('archive captures current server totals and manual publication retries only the final source', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vote-manual-publish-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dataFile = path.join(dir, 'votes.json');
  const archiveDir = dataFile + '.archives';
  let source = { totalVotes: 1, voters: 1, categories: { goty: 1 }, tallies: { goty: { gta6: 1 } } };
  const cloud = http.createServer((req, res) => {
    assert.equal(req.url, '/.cloud/database/rest/rpc/vote_summary');
    res.writeHead(source ? 200 : 503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(source));
  });
  cloud.listen(0, '127.0.0.1');
  await once(cloud, 'listening');
  t.after(() => cloud.close());
  const env = { CLOUD_ENDPOINT: 'http://127.0.0.1:' + cloud.address().port, DATA_FILE: dataFile };
  const before = await startSite({ ...env, VOTING_DEADLINE_AT: '2099-12-10T21:00:00+08:00' });
  let archive;
  try {
    const saved = await before.post('archives', { results: { totalVotes: 99, voters: 99, categories: [] } });
    assert.equal(saved.status, 201);
    archive = (await saved.json()).archive;
    assert.equal(readArchive(archiveDir, archive.id).results.totalVotes, 1);
    const csv = await before.get('/api/admin/archives/' + archive.id + '/results');
    assert.equal(csv.status, 200);
    assert.match(await csv.text(), /年度最佳游戏/);
    assert.equal((await before.post('publish-results')).status, 409);
    source = null;
    assert.equal((await before.post('archives')).status, 503);
    assert.equal(listArchives(archiveDir).length, 1);
  } finally {
    await before.stop();
  }

  const after = await startSite({ ...env, VOTING_DEADLINE_AT: '2001-12-10T21:00:00+08:00' });
  try {
    assert.equal((await after.post('publish-results', { archiveId: archive.id })).status, 409);
    assert.equal((await after.post('publish-results')).status, 503);
    assert.equal((await (await after.get('/api/results')).json()).results, null);
    source = { totalVotes: 8, voters: 4, categories: { goty: 8 }, tallies: { goty: { 'phantom-blade-zero': 8 } } };
    const published = await Promise.all([after.post('publish-results'), after.post('publish-results')]);
    assert.ok(published.every(response => response.status === 200));
    const finalIds = await Promise.all(published.map(async response => (await response.json()).id));
    assert.equal(finalIds[0], finalIds[1]);
    assert.notEqual(finalIds[0], archive.id);
    const { results } = await (await after.get('/api/results')).json();
    assert.equal(results.totalVotes, 8);
    assert.deepEqual(results.categories.find(category => category.id === 'goty').winners, ['phantom-blade-zero']);
    assert.equal(listArchives(archiveDir).length, 2);
  } finally {
    await after.stop();
  }
});

test('missing cloud configuration cannot publish local votes outside an explicit local preview', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vote-no-cloud-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = {
    CLOUD_ENDPOINT: '', DATA_FILE: path.join(dir, 'votes.json'), VOTING_DEADLINE_AT: '2001-12-10T21:00:00+08:00'
  };
  const normal = await startSite(env);
  try {
    assert.equal((await normal.post('archives')).status, 503);
    assert.equal((await normal.post('publish-results')).status, 503);
    assert.equal((await (await normal.get('/api/results')).json()).results, null);
  } finally {
    await normal.stop();
  }
  const demo = await startSite({ ...env, RESULTS_DEMO: '1' });
  try {
    const result = await (await demo.get('/api/results')).json();
    assert.equal(result.preview, true);
    assert.equal(result.results.totalVotes, 0);
    assert.equal(listArchives(env.DATA_FILE + '.archives').length, 0);
    assert.equal(listArchives(env.DATA_FILE + '.demo.archives').length, 1);
  } finally {
    await demo.stop();
  }
});
