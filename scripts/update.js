// 使い方: node scripts/update.js asuka3（または asuka2）   （ALLOW_REMOVE=2026-11-08,2026-11-20 で消失を許可）
const fs = require('node:fs');
const path = require('node:path');
const { get } = require('../src/http');
const { textToMark, aggregate } = require('../src/marks');
const { parseOfficialList, parseOfficialDetail, countOfficialPriceRows } = require('../src/parse-official');
const { parseHisSearch, parseHisDetail } = require('../src/parse-his');
const { parseBest1List, parseBest1Detail } = require('../src/parse-best1');
const { mergeRun, checkVanished, checkDrop, addDays } = require('../src/ledger');
const { buildFeed } = require('../src/build');
const { assertOverlap } = require('../src/checks');

const ROOT = path.join(__dirname, '..');
const ship = process.argv[2];
let cfg; // main() 内で読む（読み込み失敗も catch して last-run.json を書くため）
const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); // JST
const ledgerPath = path.join(ROOT, 'ledger', `${ship}.json`);
const feedPath = path.join(ROOT, 'docs', `${ship}.json`);
const lastRunPath = path.join(ROOT, 'ledger', `last-run-${ship}.json`); // 船ごと（同じ回に2隻続けて動かすため）
const readJson = (p) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null);
const writeJson = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');

async function fetchOfficial(unknown, errors, notes) {
  const o = cfg.official;
  const list = parseOfficialList((await get(o.listUrl)).text);
  const cruises = [];
  const marks = {};
  for (const c of list) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.depart || '')) { errors.push(`official:${c.id}: 出発日が取れない`); continue; }
    if (o.listShip && c.ship && c.ship !== o.listShip) continue; // 一覧の時点で別の船（詳細は取りに行かない）
    const page = await get(`${o.base}/cruise/${c.id}/`);
    if (!page.url.includes(o.shipPath)) {
      // 一覧では同じ船なのに詳細の転送先が違う＝公式の作りが変わった。黙って捨てずに知らせる
      if (o.listShip && c.ship === o.listShip) unknown.push(`official:${c.id}: 一覧は${c.ship}だが詳細は ${page.url}`);
      continue; // 別の船
    }
    const texts = parseOfficialDetail(page.text);
    if (texts.length === 0) {
      // 発売前（価格表に行が無い）は異常にしない。価格表に行があるのに空室の行が無いときだけエラーにする
      if (countOfficialPriceRows(page.text) === 0) notes.push(`official:${c.id}: 発売前（価格表なし）${c.depart}`);
      else unknown.push(`official:${c.id}: 空室表示が0件`);
    }
    const cells = texts.map((t) => {
      const r = textToMark(t);
      if (r.unknown) unknown.push(`official:${t}`);
      return r.mark;
    });
    cruises.push({ depart: c.depart, days: c.days, port: c.port, course: c.name });
    marks[c.depart] = aggregate(cells);
  }
  return { cruises, marks };
}

async function fetchHis(unknown, notes) {
  const a = cfg.agents.his;
  const first = parseHisSearch((await get(a.searchUrl + '1')).text);
  let codes = first.codes;
  const pages = Math.ceil(first.total / 30);
  for (let p = 2; p <= pages; p++) codes = codes.concat(parseHisSearch((await get(a.searchUrl + p)).text).codes);
  codes = [...new Set(codes)];
  if (codes.length !== first.total) throw new Error(`HIS 商品数の不一致 ${codes.length}/${first.total}`);
  // 船名の検索は別の船の商品を拾うことがある。商品コードの頭（ASUKA2- 等）で絞り、外したものは記録だけ残す
  if (a.codePrefix) {
    const other = codes.filter((c) => !c.startsWith(a.codePrefix));
    if (other.length) notes.push(`his: 別の船の商品を除外 ${other.join(',')}`);
    codes = codes.filter((c) => c.startsWith(a.codePrefix));
  }
  const marks = {};
  for (const code of codes) {
    const rows = parseHisDetail((await get(a.detailUrl + code)).text);
    if (rows.length !== 1) unknown.push(`his:${code}:rows=${rows.length}`);
    for (const r of rows) {
      if (r.unknown) unknown.push(`his:${code}:${r.icon}`);
      if (r.fallback) notes.push(`his:${code}:催行決定(アイコンなし)要確認`);
      marks[r.depart] = aggregate([marks[r.depart], r.mark]);
    }
  }
  return { marks };
}

async function fetchBest1(unknown) {
  const a = cfg.agents.best1;
  const list = parseBest1List((await get(a.listUrl)).text, a.linkPrefix);
  const marks = {};
  const urls = {};
  // 出発済みのクルーズは詳細ページに日付の表が無い（解析エラー扱いになる）ので、日本時間の今日より前の出発日は見ない
  const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  for (const row of list) {
    if (row.depart < today) continue;
    const { texts, fallback } = parseBest1Detail((await get(a.base + row.path)).text, row.depart);
    if (fallback) unknown.push(`best1:${row.depart}:日付の表が見つからない`);
    const cells = texts.map((t) => {
      const r = textToMark(t, a.statusOverride);
      if (r.unknown) unknown.push(`best1:${t}`);
      return r.mark;
    });
    // 同じ出発日の商品が2つある（飛鳥IIの 2027-04-26 等）ときは記号をまとめ、リンクは空きのよい方の商品にする
    const mark = aggregate(cells);
    const merged = aggregate([marks[row.depart], mark]);
    if (!urls[row.depart] || (mark === merged && marks[row.depart] !== merged)) urls[row.depart] = row.path;
    marks[row.depart] = merged;
  }
  return { marks, urls };
}

async function main() {
  cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'ships', `${ship}.json`), 'utf8'));
  const errors = [];
  const unknown = [];
  const notes = [];
  const failed = [];
  const run = { cruises: [], marks: {}, urls: {}, failed };

  // 公式はクルーズの正本。失敗したら公開しない
  try {
    const off = await fetchOfficial(unknown, errors, notes);
    run.cruises = off.cruises;
    run.marks.official = off.marks;
  } catch (e) {
    errors.push(`official: ${e.message}`);
  }
  // 社ごとの失敗は、その社の列だけ「－」にして続ける
  const fetchers = { his: fetchHis, best1: fetchBest1 };
  for (const id of cfg.display) {
    if (cfg.agents[id].enabled === false) continue;
    try {
      const r = await fetchers[id](unknown, notes);
      assertOverlap(id, r.marks, run.cruises.filter((c) => c.depart > today).map((c) => c.depart));
      run.marks[id] = r.marks;
      if (r.urls) run.urls[id] = r.urls;
    } catch (e) {
      failed.push(id);
      errors.push(`${id}: ${e.message}`);
    }
  }

  const prev = readJson(ledgerPath);
  const allow = (process.env.ALLOW_REMOVE || '').split(',').filter(Boolean);
  let blocking = errors.some((e) => e.startsWith('official:'));
  if (!blocking) {
    const cutoff = cfg.official.listCutoffDays || 0;
    const limit = addDays(today, cutoff); // 締切で公式一覧から消える範囲は比較しない
    const vanished = checkVanished(prev, run, today, allow, cutoff);
    if (vanished.length) { blocking = true; errors.push(`消失: ${vanished.join(', ')}（意図的なら ALLOW_REMOVE）`); }
    const prevCount = prev ? Object.values(prev.cruises).filter((c) => c.depart > limit).filter((c) => !c.missing_since).length : 0;
    const nowCount = run.cruises.filter((c) => c.depart > limit).length;
    if (checkDrop(prevCount, nowCount)) { blocking = true; errors.push(`急減: ${prevCount} → ${nowCount}`); }
  }
  if (unknown.length) errors.push(`知らない文言・アイコン: ${[...new Set(unknown)].join(' / ')}`);

  if (!blocking) {
    const led = mergeRun(prev, run, today, ship, cfg.display);
    writeJson(ledgerPath, led);
    writeJson(feedPath, buildFeed(led, cfg, today));
  }
  // 毎週必ず書く（変化がなくても commit が発生し、60日停止を防ぐ）
  writeJson(lastRunPath, { date: today, ship, published: !blocking, failed, errors, notes });
  console.log(JSON.stringify({ published: !blocking, cruises: run.cruises.length, failed, errors, notes }, null, 2));
  process.exitCode = errors.length ? 1 : 0;
}

main().catch((e) => {
  writeJson(lastRunPath, { date: today, ship, published: false, errors: [`crash: ${e.stack}`] });
  console.error(e);
  process.exitCode = 1;
});
