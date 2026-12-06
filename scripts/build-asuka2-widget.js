// 飛鳥IIのウィジェット（widget/asuka2-widget.html）を、飛鳥IIIのもの（widget/asuka-widget.html）から作る。
// 使い方: node scripts/build-asuka2-widget.js
// 同じページ（/asuka-status/ 等）に飛鳥IIIと飛鳥IIの両方を置けるよう、id と #asw の CSS をすべて asw2 に変える。
// ロジックは飛鳥III版が正本。直すときは asuka-widget.html を直してから、これを動かし直す。
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'widget', 'asuka-widget.html'), 'utf8');

// [置き換え前, 置き換え後]。どれも1回だけ現れる前提（作りが変わったら止める）
const once = [
  ['data-ship="asuka3"', 'data-ship="asuka2"'],
  ['<b>飛鳥III 販売中のクルーズと旅行会社別の空室</b>', '<b>飛鳥II 販売中のクルーズと旅行会社別の空室</b>'],
  ['※HISの神戸・博多発は「神戸港発」「博多港発」で探せます',
    '※HISは飛鳥IIIの表が先に開きます。「飛鳥Ⅱ」のタブを押すと飛鳥IIのコースが出ます'],
  ["/cruise-widget-data/asuka3.json'", "/cruise-widget-data/asuka2.json'"],
  ['>HISで飛鳥IIIの空室を見る</a>', '>HISで飛鳥IIの空室を見る</a>'],
];

let out = src;
for (const [a, b] of once) {
  const n = out.split(a).length - 1;
  if (n !== 1) throw new Error(`「${a}」が ${n} 回（1回のはず）`);
  out = out.replace(a, b);
}
// id="asw" / id="asw-…"、getElementById('asw…')、CSS の #asw … を asw2 に
out = out
  .replace(/id="asw(?=["-])/g, 'id="asw2')
  .replace(/getElementById\('asw(?=['-])/g, "getElementById('asw2")
  .replace(/#asw(?![\w-])/g, '#asw2');
if (/id="asw["-]|getElementById\('asw['-]|#asw(?![\w-]|2)/.test(out)) throw new Error('asw の置き換え漏れ');

// WordPressは「<」から「>」までをタグとみなし、その中の裸の & を &#038; に書き換える（港ウィジェットで起きた。スクリプトが壊れる）
const bad = out.match(/<[^>]*&(?![a-z]+;|#\d+;)[^>]*>/);
if (bad) throw new Error('WordPressで壊れる並び（< … & … >）があります: ' + bad[0].slice(0, 80));

const header ='<!-- 自動生成: node scripts/build-asuka2-widget.js（元は widget/asuka-widget.html）。ここを直接直さない -->\n';
fs.writeFileSync(path.join(ROOT, 'widget', 'asuka2-widget.html'), header + out);
console.log('widget/asuka2-widget.html を書きました');
