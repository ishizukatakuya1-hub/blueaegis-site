#!/usr/bin/env node
/* IndexNow の自動送信（2026-12-28 追加。HANDOVER.md §8-11 の手作業を配信に組み込んだもの）
 *
 *   node tools/indexnow.js plan   … _site/ の各ページの「本文の指紋」を _site/indexnow-manifest.json に書き、
 *                                   公開中のサイトの同じファイルと比べて、新規・本文が変わったURLを
 *                                   indexnow-urls.txt（_site の外）に書く。
 *   node tools/indexnow.js submit … indexnow-urls.txt のURLを api.indexnow.org に送る。
 *
 * 指紋は title・description・<main>（無ければ <body>）の文字だけから作る。CSS の版番号や
 * 計測タグ、関連記事以外の飾りが変わっただけでは送らない。
 * 送信は任意。失敗しても終了コード 0 で抜け、サイトの配信は止めない。
 * 依存なし（Node.js 20 の標準ライブラリと fetch だけ）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '_site');
const MANIFEST = 'indexnow-manifest.json';
const LIST = path.join(ROOT, 'indexnow-urls.txt');
const ENDPOINT = 'https://api.indexnow.org/IndexNow';
const MAX = 10000;

function host() {
  const c = path.join(ROOT, 'CNAME');
  if (!fs.existsSync(c)) throw new Error('CNAME がありません');
  return fs.readFileSync(c, 'utf8').trim();
}

function key() {
  const f = fs.readdirSync(ROOT).find(n => /^[0-9a-f]{32}\.txt$/.test(n));
  if (!f) throw new Error('IndexNow の鍵ファイル（直下の 32桁.txt）がありません');
  const k = f.slice(0, 32);
  if (fs.readFileSync(path.join(ROOT, f), 'utf8').trim() !== k) throw new Error(`${f} の中身がファイル名と違います`);
  return k;
}

function listHtml(dir, base = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, base), { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listHtml(dir, rel));
    else if (e.name.endsWith('.html')) out.push(rel);
  }
  return out;
}

function fingerprint(html) {
  const pick = re => { const m = re.exec(html); return m ? m[1] : ''; };
  const title = pick(/<title>([\s\S]*?)<\/title>/i);
  const desc = pick(/<meta name="description" content="([^"]*)"/i);
  let body = pick(/<main[^>]*>([\s\S]*?)<\/main>/i) || pick(/<body[^>]*>([\s\S]*?)<\/body>/i);
  body = body
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<aside class="related">[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return crypto.createHash('sha1').update(`${title}\n${desc}\n${body}`).digest('hex').slice(0, 16);
}

function urlOf(h, rel) {
  if (rel === 'index.html') return `https://${h}/`;
  if (rel.endsWith('/index.html')) return `https://${h}/${rel.slice(0, -'index.html'.length)}`;
  return `https://${h}/${rel}`;
}

async function plan() {
  const h = host();
  key();
  const now = {};
  for (const rel of listHtml(OUT).sort()) {
    const html = fs.readFileSync(path.join(OUT, rel), 'utf8');
    if (/<meta name="robots" content="[^"]*noindex/i.test(html)) continue;
    const canon = /<link rel="canonical" href="([^"]+)"/i.exec(html);
    const url = canon ? canon[1] : urlOf(h, rel.split('/').map(encodeURIComponent).join('/'));
    if (!url.startsWith(`https://${h}/`)) continue;
    now[url] = fingerprint(html);
  }
  fs.writeFileSync(path.join(OUT, MANIFEST), JSON.stringify(now) + '\n');

  let prev = null;
  try {
    const r = await fetch(`https://${h}/${MANIFEST}`, { headers: { 'cache-control': 'no-cache' } });
    if (r.ok) prev = await r.json();
    else console.log(`公開中の ${MANIFEST} が取れません（${r.status}）。初回として全ページを送ります。`);
  } catch (e) {
    console.log(`公開中の ${MANIFEST} が取れません（${e.message}）。初回として全ページを送ります。`);
  }
  const changed = Object.keys(now).filter(u => !prev || prev[u] !== now[u]).slice(0, MAX);
  fs.writeFileSync(LIST, changed.join('\n') + (changed.length ? '\n' : ''));
  console.log(`IndexNow：対象 ${Object.keys(now).length} ページ中、新規・本文変更 ${changed.length} 件`);
  for (const u of changed.slice(0, 30)) console.log(`  ${u}`);
  if (changed.length > 30) console.log(`  …ほか ${changed.length - 30} 件`);
}

async function submit() {
  const h = host();
  const k = key();
  const urls = fs.existsSync(LIST) ? fs.readFileSync(LIST, 'utf8').split('\n').filter(Boolean) : [];
  if (!urls.length) { console.log('IndexNow：送るURLはありません'); return; }
  const r = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: h, key: k, keyLocation: `https://${h}/${k}.txt`, urlList: urls }),
  });
  const ok = r.status === 200 || r.status === 202;
  console.log(`IndexNow：${urls.length} 件を送信 → ${r.status}${ok ? '（受付）' : '（失敗。配信は続行）'}`);
  if (!ok) console.log(await r.text().catch(() => ''));
}

const cmd = process.argv[2];
const run = cmd === 'plan' ? plan : cmd === 'submit' ? submit : null;
if (!run) { console.error('使い方: node tools/indexnow.js plan|submit'); process.exit(2); }
run().catch(e => { console.log(`IndexNow：${e.message}（配信は続行）`); });
