const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { parseBest1List, parseBest1Detail } = require('../src/parse-best1');

const fx = (f) => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');

test('ベストワン一覧：出発日と詳細パスの組', () => {
  const list = parseBest1List(fx('best1-list.html'), '/B/ASUKATH/');
  assert.ok(list.length >= 20, `件数 ${list.length}`);
  const row = list.find((r) => r.depart === '2026-11-04');
  assert.ok(row, '11/4 の行がある');
  assert.match(row.path, /^\/B\/ASUKATH\/.+\.html$/);
});

test('ベストワン詳細：客室ごとの状態の文言', () => {
  const { texts, fallback } = parseBest1Detail(fx('best1-detail.html'), '2026-11-04');
  assert.strictEqual(fallback, false);
  assert.ok(texts.length >= 5, `客室数 ${texts.length}`);
  texts.forEach((t) => assert.ok(t.length > 0));
});

test('ベストワン詳細：日付の表が見つからなければ先頭の表で代用し fallback:true', () => {
  const r = parseBest1Detail(fx('best1-detail.html'), '2030-01-01');
  assert.strictEqual(r.fallback, true);
  assert.ok(r.texts.length >= 5);
});

// 飛鳥IIのページ（asukall.php）はボタンが出発日と別の div にあり、飛鳥IIの便が /B/ASUKATH/…_ASUKA_ にも混ざる
test('ベストワン一覧（飛鳥II）：別 div のボタンでも出発日が取れ、分類ずれの便も拾う', { skip: !fs.existsSync(path.join(__dirname, 'fixtures', 'best1-list-asuka2.html')) }, () => {
  const list = parseBest1List(fx('best1-list-asuka2.html'), ['/B/ASU/', '/B/ASUKATH/NI__ASUKATH_ASUKA_']);
  assert.ok(list.length >= 40, `件数 ${list.length}`);
  assert.ok(list.some((r) => r.path.startsWith('/B/ASUKATH/NI__ASUKATH_ASUKA_')), '分類ずれの便がある');
  assert.ok(!list.some((r) => r.path.includes('_ASUTH_')), '飛鳥IIIの便は入らない');
  list.forEach((r) => assert.match(r.depart, /^\d{4}-\d{2}-\d{2}$/));
});
