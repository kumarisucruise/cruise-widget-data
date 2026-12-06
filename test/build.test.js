const test = require('node:test');
const assert = require('node:assert');
const { buildFeed } = require('../src/build');
const cfg = require('../ships/asuka3.json');

const entry = (depart, extra) => Object.assign({
  depart, days: 4, port: '横浜', course: 'テスト', first_seen: '2026-10-08',
  soldout_at: null, missing_since: null,
  marks: { official: 'ok', his: 'ans', best1: 'ans', jtb: null },
  urls: { best1: '/B/ASUKATH/x.html' },
}, extra || {});

test('出発済み・売り切れ・消えた日程は出さない。日付順', () => {
  const led = { initialized: '2026-10-01', cruises: {
    '2026-12-01': entry('2026-12-01'),
    '2026-11-04': entry('2026-11-04'),
    '2026-10-10': entry('2026-10-10'),
    '2026-11-20': entry('2026-11-20', { soldout_at: '2026-10-08' }),
    '2026-11-25': entry('2026-11-25', { missing_since: '2026-10-08' }),
  } };
  const feed = buildFeed(led, cfg, '2026-10-15');
  assert.deepStrictEqual(feed.cruises.map((c) => c.depart), ['2026-11-04', '2026-12-01']);
  assert.strictEqual(feed.updated, '2026-10-15');
});

test('NEW：初回取得分には付けず、その後14日以内に見つかったものに付ける', () => {
  const led = { initialized: '2026-10-01', cruises: {
    '2026-11-04': entry('2026-11-04', { first_seen: '2026-10-01' }),
    '2026-12-01': entry('2026-12-01', { first_seen: '2026-10-08' }),
  } };
  const feed = buildFeed(led, cfg, '2026-10-15');
  assert.strictEqual(feed.cruises[0].new, false);
  assert.strictEqual(feed.cruises[1].new, true);
  assert.strictEqual(buildFeed(led, cfg, '2026-10-23').cruises[1].new, false, '15日後は外れる');
});

test('リンク：HISは一覧固定、ベストワンはA8経由の個別ページ、記号のない社はリンクなし', () => {
  const led = { initialized: '2026-10-01', cruises: { '2026-11-04': entry('2026-11-04') } };
  const c = buildFeed(led, cfg, '2026-10-15').cruises[0];
  assert.strictEqual(c.st.his, 'ans');
  assert.strictEqual(c.link.his, cfg.agents.his.linkUrl);
  assert.strictEqual(c.link.best1, cfg.agents.best1.affiliatePrefix + encodeURIComponent('https://www.best1cruise.com/B/ASUKATH/x.html'));
  assert.strictEqual(c.st.jtb, null);
  assert.strictEqual(c.link.jtb, null);
});

test('agents は表示順で label と asp を持つ', () => {
  const feed = buildFeed({ initialized: '2026-10-01', cruises: {} }, cfg, '2026-10-15');
  assert.deepStrictEqual(feed.agents.map((a) => a.id), ['his', 'best1', 'jtb']);
  assert.strictEqual(feed.agents[0].asp, 'afb');
  assert.strictEqual(feed.staleDays, 10);
});

test('全表示社の記号が null の日程は出さない（失敗・無効の社は数えない）', () => {
  const nul = { official: 'ok', his: null, best1: null, jtb: null };
  const led = { initialized: '2026-10-01', cruises: {
    '2026-11-04': entry('2026-11-04', { marks: nul }),
    '2026-12-01': entry('2026-12-01'),
  } };
  assert.deepStrictEqual(buildFeed(led, cfg, '2026-10-15').cruises.map((c) => c.depart), ['2026-12-01']);
});

test('一部の社が null でも、他の社に記号があれば出す', () => {
  const led = { initialized: '2026-10-01', cruises: {
    '2026-11-04': entry('2026-11-04', { marks: { official: 'ok', his: 'ok', best1: null, jtb: null } }),
  } };
  assert.strictEqual(buildFeed(led, cfg, '2026-10-15').cruises.length, 1);
});

test('その回に失敗した社は null 判定から除く。取得できた社がすべて null なら除外', () => {
  const nul = { official: 'ok', his: null, best1: null, jtb: null };
  const led = { initialized: '2026-10-01', lastFailed: ['his'], cruises: { '2026-11-04': entry('2026-11-04', { marks: nul }) } };
  assert.strictEqual(buildFeed(led, cfg, '2026-10-15').cruises.length, 0, 'best1 は成功して null → 除外');
});

test('全社が失敗した週は日程を除外しない（フィードが空になるのを防ぐ）', () => {
  const nul = { official: 'ok', his: null, best1: null, jtb: null };
  const led = { initialized: '2026-10-01', lastFailed: ['his', 'best1'], cruises: { '2026-11-04': entry('2026-11-04', { marks: nul }) } };
  assert.strictEqual(buildFeed(led, cfg, '2026-10-15').cruises.length, 1);
});

test('列見出しのリンク：HISはafb固定、ベストワンはA8経由の船の一覧、無効な社はnull（飛鳥II・III共通）', () => {
  for (const ship of ['asuka3', 'asuka2']) {
    const c = require(`../ships/${ship}.json`);
    const feed = buildFeed({ initialized: '2026-10-01', cruises: {} }, c, '2026-10-15');
    const by = Object.fromEntries(feed.agents.map((a) => [a.id, a.link]));
    assert.strictEqual(by.his, c.agents.his.linkUrl);
    assert.ok(by.best1.startsWith('https://px.a8.net/'), by.best1);
    assert.ok(by.best1.endsWith(encodeURIComponent(c.agents.best1.listUrl)), by.best1);
    assert.strictEqual(by.jtb, null);
  }
});
