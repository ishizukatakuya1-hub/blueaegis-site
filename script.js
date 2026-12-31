/* Blue Aegis — 共通スクリプト */

/* スクロール連動フェードイン。
   セレクタは style.css 側と同一に保つこと（片方だけ変えると要素が消えたままになる）。 */
(function(){
  var SEL = 'section .lead, section .intro, .card, .domain, .offer,'
          + '.steps > li, .pol > div, .stat, .stat-note,'
          + '.faq dt, .faq dd, .scroller,'
          + '.message p, .message .pull,'
          + '.creed blockquote, .creed p, .mail, .bot,'
          + '.article p, .article h3, .article ul, .article .source, .postlist li';
  var els = document.querySelectorAll(SEL);
  var motionOK = window.matchMedia && window.matchMedia('(prefers-reduced-motion: no-preference)').matches;

  if (!motionOK || !('IntersectionObserver' in window)) {
    for (var i = 0; i < els.length; i++) els[i].classList.add('in');
    return;
  }
  var io = new IntersectionObserver(function(entries){
    entries.forEach(function(e){
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
  for (var j = 0; j < els.length; j++) io.observe(els[j]);
})();

/* 問い合わせの出所：記事側の導線は「index.html#from=記事のパス」で来る。
   クエリではなくフラグメントにしているのは、記事の数だけトップページの別URLを作らないため。
   出所を控えたら、アドレス欄を #contact に戻して問い合わせ欄まで移動する。
   旧形式（?from=...#contact）のリンクも下の処理で引き続き読める。 */
var FROM = '';
(function(){
  var m = /^#from=(.+)$/.exec(window.location.hash);
  if (!m) return;
  FROM = m[1];
  try { history.replaceState(null, '', window.location.pathname + window.location.search + '#contact'); } catch (e) {}
  var go = function(){
    var t = document.getElementById('contact');
    if (t) t.scrollIntoView();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();

/* 問い合わせ：選択内容から mailto の下書きを組み立てる。
   外部サービスを介さないため、送信するまでデータはどこにも渡らない。
   表示文言はフォームの data 属性から読むので、このファイルは日英共通で使える。 */
(function(){
  var form = document.getElementById('inq');
  if (!form) return;
  var L = form.dataset;
  form.addEventListener('submit', function(e){
    e.preventDefault();
    var v = function(n){
      var el = form.querySelector('[name="'+n+'"]:checked') || form.querySelector('[name="'+n+'"]');
      return el ? el.value.trim() : '';
    };
    /* どの記事を読んで相談に至ったかを本文に添える。
       記事側の導線が ?from=... を付けてくるので、それを読むだけ。
       外部へ送るものは何もなく、本人が送信するメールに1行入るだけ。 */
    var m = FROM ? [null, FROM] : /[?&]from=([^&]+)/.exec(window.location.search);
    var src = '';
    if (m) {
      try { src = decodeURIComponent(m[1]); } catch (e) { src = ''; }
      /* このサイトのページのパスにしか見えないものだけ通す。
         タグ一覧は日本語を含むので文字種では絞れない。空白・記号を弾き、
         .html で終わることを求める。細工したURLで本文に文言を差し込めないように。 */
      if (!/^[^\s:<>"'\\]+\.html$/.test(src)) src = '';
    }

    var lines = [
      L.labelBody,
      v('body') || L.blank,
      '',
      L.labelKind + v('kind'),
      L.labelArea + v('area'),
      L.labelWho  + (v('who') || L.blank),
      '',
      '--------------------'
    ];
    if (src && L.labelFrom) lines.push(L.labelFrom + src);
    lines.push(L.footer);
    window.location.href = 'mailto:info@blueaegis.co.jp'
      + '?subject=' + encodeURIComponent(L.subject + v('kind'))
      + '&body='    + encodeURIComponent(lines.join('\r\n'));
  });
})();

/* 問い合わせ：会話式の案内（相談ナビ）。
   台本は同じページの <script type="application/json" id="botflow"> に置いてあるので、
   このファイルは日英共通で使える。文言をここに書かないこと。

   選択肢を押して進むだけで、自由入力も外部との通信もない。最後にやるのは
   下のフォームのラジオと自由記述欄へ選択内容を移すことだけで、送信は従来どおり
   利用者のメールソフトが行う。「送信するまで当社には何も届かない」という
   問い合わせ欄の約束はこの機能を足しても変わらない。

   台本が壊れていた場合は何も表示せず黙って降りる（フォーム単体で完結するため）。 */
(function(){
  var box  = document.getElementById('bot');
  var src  = document.getElementById('botflow');
  var form = document.getElementById('inq');
  if (!box || !src || !form) return;

  var flow;
  try { flow = JSON.parse(src.textContent); } catch (e) { return; }
  if (!flow || !flow.nodes || !flow.first || !flow.nodes[flow.first]) return;

  var UI    = flow.ui || {};
  var log   = box.querySelector('.bot-log');
  var opts  = box.querySelector('.bot-opts');
  var again = box.querySelector('.bot-restart');
  if (!log || !opts) return;

  var picked = {};
  var filled = '';                     /* 前回ナビが入れた文。やり直したときはこれだけを差し替える */

  function say(text, who){
    if (!text) return;
    var p = document.createElement('p');
    p.className = who;                 /* says＝当社側 / picked＝利用者が選んだもの */
    p.textContent = text;              /* 台本は必ず文字として入れる（HTMLとして解釈させない） */
    log.appendChild(p);
  }

  function empty(el){ while (el.firstChild) el.removeChild(el.firstChild); }

  function button(label, cls, run){
    var b = document.createElement('button');
    b.type = 'button';                 /* フォームの外にあるが、念のため送信させない */
    if (cls) b.className = cls;
    b.textContent = label;
    b.addEventListener('click', run);
    opts.appendChild(b);
  }

  function go(id){
    var node = flow.nodes[id];
    if (!node) return;
    empty(opts);
    say(node.q, 'says');
    if (node.final) { button(UI.fill || 'OK', 'bot-go', fill); return; }
    (node.opts || []).forEach(function(o){
      button(o.label, '', function(){
        say(o.label, 'picked');
        if (o.set) for (var k in o.set) picked[k] = o.set[k];
        if (o.body) picked.body = o.body;
        go(o.next);
      });
    });
  }

  /* 選んだ内容をフォームへ移す。値の一致でラジオを探す（属性セレクタを組み立てない）。 */
  function fill(){
    empty(opts);
    ['kind', 'area'].forEach(function(name){
      if (!picked[name]) return;
      var list = form.querySelectorAll('[name="' + name + '"]');
      for (var i = 0; i < list.length; i++) {
        if (list[i].value === picked[name]) { list[i].checked = true; break; }
      }
    });
    var body = form.querySelector('[name="body"]');
    if (body) {
      var had = body.value;
      if (filled) had = had.split('\n').filter(function(l){ return l !== filled; }).join('\n');
      had = had.replace(/\s+$/, '');
      filled = picked.body || '';
      body.value = had && filled ? had + '\n' + filled : had || filled;
      try { body.focus({ preventScroll: true }); } catch (e) { /* 古い実装では位置指定なしで諦める */ }
    }
    say(UI.filled, 'says');
    form.scrollIntoView({ block: 'start' });
  }

  function start(){ say(flow.intro, 'says'); go(flow.first); }

  if (again) again.addEventListener('click', function(){
    picked = {};
    empty(log);
    empty(opts);
    start();
  });

  start();
})();

/* トップのヘッダー：Hero の上にいる間だけ header.over を付ける（透明になるのは 881px 以上）。
   既定は白のヘッダー。印が付かない限り透明にならないので、IntersectionObserver が無い環境や
   古いスクリプトがキャッシュに残った環境でも、ロゴとナビが見えなくなることはない。 */
(function(){
  var hero = document.querySelector('.home .hero');
  var header = document.querySelector('.home header');
  if (!hero || !header || !('IntersectionObserver' in window)) return;
  /* ヘッダーの高さ（92px）ぶん上を削って監視し、ヘッダーの下に Hero が残っている間は透明 */
  var first = true;
  new IntersectionObserver(function(entries){
    /* 開いた直後の1回は色の切り替えを動かさない（白→透明がちらついて見えるため） */
    if (first) header.classList.add('nofx');
    header.classList.toggle('over', entries[0].isIntersecting);
    if (first) { void header.offsetWidth; header.classList.remove('nofx'); first = false; }
  }, { rootMargin: '-92px 0px 0px 0px' }).observe(hero);
})();

/* 「140件超」のカウントアップ。HTML の数値はそのまま（JS 無効・検索・動きを望まない人には最初から 140）。
   動かしている間だけ読み上げから外し、数字が連続して読まれないようにする。 */
(function(){
  var el = document.querySelector('.home .stat b');
  var motionOK = window.matchMedia && window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
  if (!el || !motionOK || !('IntersectionObserver' in window) || !window.requestAnimationFrame) return;
  var target = parseInt(el.textContent, 10);
  if (!(target > 0)) return;
  el.textContent = '0';
  el.setAttribute('aria-hidden', 'true');
  var io = new IntersectionObserver(function(entries){
    if (!entries[0].isIntersecting) return;
    io.disconnect();
    var t0 = null, DUR = 1400;
    function step(t){
      if (t0 === null) t0 = t;
      var p = Math.min((t - t0) / DUR, 1);
      el.textContent = String(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) window.requestAnimationFrame(step);
      else el.removeAttribute('aria-hidden');
    }
    window.requestAnimationFrame(step);
  }, { threshold: 0.6 });
  io.observe(el);
})();


/* Learning Centre: local-only education and self-assessment. No account, storage, or network requests. */
(function(){
  var root = document.getElementById('learn');
  if (!root) return;
  var ja = document.documentElement.lang === 'ja';
  var tr = function(j,e){ return ja ? j : e; };
  var topics = Array.from(root.querySelectorAll('.learn-topic'));
  var panels = Array.from(root.querySelectorAll('.learn-track'));
  var form = document.getElementById('inq');
  if (!topics.length || topics.length !== panels.length) return;
  root.classList.add('learn-live');
  function active(i){
    topics.forEach(function(b,n){ b.setAttribute('aria-pressed',String(n===i)); });
    panels.forEach(function(p,n){ p.hidden=n!==i; });
  }
  active(0);
  topics.forEach(function(b,i){ b.addEventListener('click',function(){ active(i); }); });
  panels.forEach(function(panel){
    var quiz = panel.querySelector('.learn-quiz');
    var feedback=quiz.querySelector('.learn-feedback');
    var answers=Array.from(quiz.querySelectorAll('[data-answer]'));
    feedback.hidden=true;
    answers.forEach(function(b){b.addEventListener('click',function(){
      answers.forEach(function(a){a.setAttribute('aria-pressed',String(a===b));});
      var correct=b.dataset.answer==='yes';
      feedback.textContent=(correct?tr('その通りです。','That is right. '):tr('もう一つの視点も考えてみましょう。','Consider the other perspective, too. '))+feedback.dataset.explanation;
      feedback.hidden=false;
      feedback.setAttribute('role','status');
    });});
    var checks=Array.from(panel.querySelectorAll('[data-check]'));
    var result=panel.querySelector('.learn-result'), status=panel.querySelector('.learn-status');
    var list=result.querySelector('[data-result-list]'), intro=result.querySelector('[data-result-intro]');
    var summary='';
    function clear(){ summary='';result.hidden=true;status.textContent=''; }
    checks.forEach(function(c){c.addEventListener('change',clear);});
    panel.querySelector('[data-plan]').addEventListener('click',function(){
      clear();
      var missing=checks.find(function(c){return !c.value;});
      if(missing){status.textContent=tr('3つの項目を選択してください。','Please answer all three questions.');missing.focus();return;}
      var gaps=checks.filter(function(c){return c.value!=='yes';});
      intro.textContent=gaps.length?tr('未確認・不明な項目から、次の確認を始めましょう。','Start with the items you have not checked or are unsure about.'):tr('3項目とも確認済みです。内容と根拠が現在の業務に合っているか、定期的に見直しましょう。','All three items are marked as checked. Revisit the evidence regularly as your operations change.');
      list.replaceChildren();
      var actions=gaps.length?gaps.map(function(c){return c.dataset.action;}):[tr('確認済みの内容と根拠を担当者と再確認する','Review the existing answers and evidence with the responsible team.')];
      actions.forEach(function(action){var li=document.createElement('li');li.textContent=action;list.appendChild(li);});
      var lines=[tr('Blue Aegis 学習・社内確認メモ','Blue Aegis learning checklist'),tr('テーマ：','Topic: ')+panel.dataset.title,'',tr('社内確認項目','Internal checks')];
      checks.forEach(function(c){lines.push(c.getAttribute('aria-label')+' — '+c.options[c.selectedIndex].text);});
      lines.push('',tr('次に確認すること','Next steps'),...actions.map(function(a){return '• '+a;}),'',tr('自己申告の整理です。適合性等を判定するものではありません。','This is a summary of self-reported answers, not a compliance determination.'));
      summary=lines.join('\n');result.hidden=false;status.textContent=tr('確認メモを作成しました。','Your checklist is ready.');
      result.scrollIntoView({block:'nearest'});
    });
    result.querySelector('[data-download]').addEventListener('click',function(){
      if(!summary)return;
      var blob=new Blob(['\uFEFF'+summary],{type:'text/plain;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download='Blue-Aegis-learning-checklist.txt';document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(url);},1000);
    });
    result.querySelector('[data-consult]').addEventListener('click',function(){
      if(!summary||!form)return;
      var body=form.querySelector('[name="body"]');
      if(!body)return;
      if(!body.value.includes(summary))body.value=body.value.trim()?(body.value.trim()+'\n\n'+summary):summary;
      var area=Array.from(form.querySelectorAll('input[name="area"]')).find(function(c){return c.value===panel.dataset.area;});
      if(area)area.checked=true;
      form.scrollIntoView({block:'start'});body.focus({preventScroll:true});
    });
  });
})();
