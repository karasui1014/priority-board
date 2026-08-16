/* =========================================================
 * 優先順位ボード — 画面の制御
 * ======================================================= */
'use strict';

(() => {
  const $ = sel => document.querySelector(sel);
  const $$ = sel => Array.from(document.querySelectorAll(sel));

  let currentView = 'board';
  let currentFilter = 'all';
  let editingId = null;      // 編集中のタスクID。新規なら null
  let formCategory = 'work';
  let formEffort = 3;
  let formAuto = false;      // 締切から緊急度を自動算出するか
  let freshId = null;        // 追加した直後のタスクID。盤面で一度だけ跳ねさせる

  /* ---------- 起動 ---------- */

  function boot() {
    Look.load();
    Look.apply();
    Store.load();

    Matrix.init($('#board'), $('#pins'), {
      onTap: id => openTaskSheet(id),
      onMove: (id, pos) => {
        Store.update(id, {
          urgency: pos.urgency,
          importance: pos.importance,
          autoUrgency: false,   // 手で動かしたら自動追従はやめる
        });
        renderAll();
      },
    });

    bindHeader();
    bindSheet();
    bindSettings();
    bindLook();
    bindForceUpdate();
    bindResize();

    $('#optShowDone').checked = !!Store.options.showDone;
    syncHeaderHeight();
    renderAll();
  }

  /* 画面の大きさが変わると玉の重なり方も変わるので、置き直す。
   * スマホの画面回転やPCのウィンドウ操作で効く */
  function bindResize() {
    let timer = null;
    const onResize = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        syncHeaderHeight();
        renderBoard();
      }, 150);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
  }

  /* 広い画面で盤面を貼り付ける位置の基準にする */
  function syncHeaderHeight() {
    const h = document.querySelector('.app-header').offsetHeight;
    document.documentElement.style.setProperty('--header-h', h + 'px');
  }

  /* ---------- ヘッダー操作 ---------- */

  function bindHeader() {
    $$('.tab').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    $$('.chip').forEach(btn => {
      btn.addEventListener('click', () => {
        currentFilter = btn.dataset.filter;
        $$('.chip').forEach(b => b.classList.toggle('is-active', b === btn));
        renderAll();
      });
    });

    $('#btnAdd').addEventListener('click', () => openTaskSheet(null));
    $('#btnSettings').addEventListener('click', openSettings);
  }

  function switchView(view) {
    currentView = view;
    $$('.tab').forEach(b => {
      const on = b.dataset.view === view;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', String(on));
    });
    $('#viewBoard').classList.toggle('is-active', view === 'board');
    $('#viewToday').classList.toggle('is-active', view === 'today');
    $('#viewList').classList.toggle('is-active', view === 'list');
    renderAll();
  }

  /* ---------- 描画 ---------- */

  function renderAll() {
    renderBoard();
    renderToday();
    renderList();
  }

  function renderBoard() {
    const tasks = Store.visible(currentFilter);
    Matrix.render(tasks, freshId);
    freshId = null;   // 跳ねるのは追加した直後の一度だけ
    $('#boardEmpty').hidden = tasks.length > 0;
  }

  function renderToday() {
    const picks = Store.todayPicks(currentFilter, 3);
    const ol = $('#todayList');
    ol.innerHTML = '';

    picks.forEach(t => {
      const li = document.createElement('li');
      li.className = `today-item cat-${t.category}`;

      const check = document.createElement('button');
      check.type = 'button';
      check.className = 'check';
      check.setAttribute('aria-label', `${t.title} を完了にする`);
      check.addEventListener('click', e => {
        e.stopPropagation();
        li.classList.add('is-clearing');
        setTimeout(() => { Store.complete(t.id, true); renderAll(); toast('完了にしました'); }, 220);
      });

      const body = document.createElement('div');
      body.className = 'today-body';
      body.innerHTML = `<span class="today-title"></span><span class="today-meta"></span>`;
      body.querySelector('.today-title').textContent = t.title;
      body.querySelector('.today-meta').textContent = metaText(t);
      body.addEventListener('click', () => openTaskSheet(t.id));

      li.appendChild(check);
      li.appendChild(body);
      ol.appendChild(li);
    });

    $('#todayEmpty').hidden = picks.length > 0;
  }

  function renderList() {
    const list = Store.active(currentFilter);
    const ul = $('#taskList');
    ul.innerHTML = '';
    list.forEach(t => ul.appendChild(taskRow(t)));
    $('#listEmpty').hidden = list.length > 0;

    const done = Store.completed(currentFilter);
    const dul = $('#doneList');
    dul.innerHTML = '';
    done.forEach(t => dul.appendChild(taskRow(t)));
    $('#doneCount').textContent = String(done.length);
    $('#doneWrap').hidden = done.length === 0;
  }

  function taskRow(t) {
    const li = document.createElement('li');
    li.className = `task-row cat-${t.category}${t.done ? ' is-done' : ''}`;

    const check = document.createElement('button');
    check.type = 'button';
    check.className = 'check' + (t.done ? ' is-checked' : '');
    check.setAttribute('aria-label', t.done ? `${t.title} を未完了に戻す` : `${t.title} を完了にする`);
    check.addEventListener('click', e => {
      e.stopPropagation();
      Store.complete(t.id, !t.done);
      renderAll();
      toast(t.done ? '未完了に戻しました' : '完了にしました');
    });

    const body = document.createElement('div');
    body.className = 'task-body';
    body.innerHTML = `<span class="task-title"></span><span class="task-meta"></span>`;
    body.querySelector('.task-title').textContent = t.title;
    body.querySelector('.task-meta').textContent = metaText(t);

    const scoreEl = document.createElement('span');
    scoreEl.className = 'task-score';
    scoreEl.textContent = String(Math.round(Store.score(t)));
    scoreEl.title = '優先度スコア';

    li.appendChild(check);
    li.appendChild(body);
    li.appendChild(scoreEl);
    li.addEventListener('click', () => openTaskSheet(t.id));
    return li;
  }

  function metaText(t) {
    const parts = [];
    parts.push(t.category === 'work' ? '仕事' : '私生活');
    parts.push(Store.EFFORT[t.effort].label);
    const due = Store.dueState(t);
    if (due.text) parts.push(due.text);
    return parts.join('・');
  }

  /* ---------- タスクのシート ---------- */

  function bindSheet() {
    $('#btnCancel').addEventListener('click', closeSheets);
    $('#sheetBackdrop').addEventListener('click', closeSheets);
    $('#taskForm').addEventListener('submit', onSubmit);
    $('#btnDelete').addEventListener('click', onDelete);
    $('#btnComplete').addEventListener('click', onComplete);

    $$('.seg-btn[data-cat]').forEach(b => {
      b.addEventListener('click', () => {
        formCategory = b.dataset.cat;
        $$('.seg-btn[data-cat]').forEach(x => x.classList.toggle('is-active', x === b));
      });
    });

    $$('.seg-btn[data-effort]').forEach(b => {
      b.addEventListener('click', () => {
        formEffort = Number(b.dataset.effort);
        $$('.seg-btn[data-effort]').forEach(x => x.classList.toggle('is-active', x === b));
      });
    });

    $('#fImportance').addEventListener('input', e => {
      $('#oImportance').textContent = importanceLabel(Number(e.target.value));
    });

    /* 緊急度を手で動かしたら、締切からの自動追従は解除 */
    $('#fUrgency').addEventListener('input', e => {
      formAuto = false;
      $('#autoBadge').hidden = true;
      $('#oUrgency').textContent = urgencyLabel(Number(e.target.value));
    });

    $('#fDue').addEventListener('change', e => {
      if (e.target.value) {
        formAuto = true;
        applyAutoUrgency(e.target.value);
      } else {
        formAuto = false;
        $('#autoBadge').hidden = true;
      }
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') closeSheets();
    });
  }

  function applyAutoUrgency(due) {
    const u = Store.urgencyFromDue(due);
    if (u === null) return;
    $('#fUrgency').value = String(u);
    $('#oUrgency').textContent = urgencyLabel(u);
    $('#autoBadge').hidden = false;
  }

  function openTaskSheet(id) {
    editingId = id;
    const t = id ? Store.get(id) : null;

    $('#sheetTitle').textContent = t ? 'タスクを編集' : 'タスクを追加';
    $('#btnSave').textContent = t ? '保存する' : '追加する';
    $('#btnDelete').hidden = !t;
    $('#btnComplete').hidden = !t;
    if (t) $('#btnComplete').textContent = t.done ? '未完了に戻す' : '完了にする';

    $('#fTitle').value = t ? t.title : '';
    $('#fMemo').value = t ? t.memo : '';
    $('#fDue').value = t && t.due ? t.due : '';
    $('#fImportance').value = String(t ? t.importance : 65);
    $('#fUrgency').value = String(t ? Math.round(Store.effectiveUrgency(t)) : 50);
    $('#oImportance').textContent = importanceLabel(Number($('#fImportance').value));
    $('#oUrgency').textContent = urgencyLabel(Number($('#fUrgency').value));

    formCategory = t ? t.category : 'work';
    formEffort = t ? t.effort : 3;
    formAuto = t ? !!(t.autoUrgency && t.due) : false;
    $('#autoBadge').hidden = !formAuto;

    $$('.seg-btn[data-cat]').forEach(x => x.classList.toggle('is-active', x.dataset.cat === formCategory));
    $$('.seg-btn[data-effort]').forEach(x => x.classList.toggle('is-active', Number(x.dataset.effort) === formEffort));

    showSheet($('#taskSheet'));
    /* スマホでキーボードが出てくるのは新規のときだけにする */
    if (!t) setTimeout(() => $('#fTitle').focus(), 120);
  }

  function onSubmit(e) {
    e.preventDefault();
    const title = $('#fTitle').value.trim();
    if (!title) return;

    const data = {
      title,
      category: formCategory,
      importance: Number($('#fImportance').value),
      urgency: Number($('#fUrgency').value),
      due: $('#fDue').value || null,
      autoUrgency: formAuto && !!$('#fDue').value,
      effort: formEffort,
      memo: $('#fMemo').value.trim(),
    };

    if (editingId) {
      Store.update(editingId, data);
      toast('保存しました');
    } else {
      freshId = Store.add(data).id;
      toast('追加しました');
    }

    closeSheets();
    renderAll();
  }

  function onDelete() {
    if (!editingId) return;
    const t = Store.get(editingId);
    if (!t) return;
    if (!confirm(`「${t.title}」を削除します。元に戻せません。`)) return;
    Store.remove(editingId);
    closeSheets();
    renderAll();
    toast('削除しました');
  }

  function onComplete() {
    if (!editingId) return;
    const t = Store.get(editingId);
    if (!t) return;
    Store.complete(editingId, !t.done);
    closeSheets();
    renderAll();
    toast(t.done ? '未完了に戻しました' : '完了にしました');
  }

  /* ---------- 見た目の設定 ---------- */

  function bindLook() {
    buildThemeGrid();

    $('#fLookTitle').addEventListener('input', e => Look.set({ title: e.target.value.trim() }));
    $('#fLookTagline').addEventListener('input', e => Look.set({ tagline: e.target.value.trim() }));

    $('#btnLogo').addEventListener('click', () => $('#fileLogo').click());
    $('#btnBg').addEventListener('click', () => $('#fileBg').click());

    $('#fileLogo').addEventListener('change', e => pickImage(e, Look.readLogo, 'logo', 'アイコン'));
    $('#fileBg').addEventListener('change', e => pickImage(e, Look.readBackground, 'bg', '背景'));

    $('#btnLogoClear').addEventListener('click', () => { Look.set({ logo: null }); updateLookUI(); toast('アイコンを戻しました'); });
    $('#btnBgClear').addEventListener('click', () => { Look.set({ bg: null }); updateLookUI(); toast('背景を消しました'); });

    $('#fBgDim').addEventListener('input', e => {
      Look.set({ bgDim: Number(e.target.value) });
      $('#oBgDim').textContent = e.target.value + '%';
    });
    $('#fBgBlur').addEventListener('input', e => {
      Look.set({ bgBlur: Number(e.target.value) });
      $('#oBgBlur').textContent = e.target.value + 'px';
    });

    $('#btnLookReset').addEventListener('click', () => {
      if (!confirm('デザイン・タイトル・画像をすべて初期状態に戻します。')) return;
      Look.reset();
      updateLookUI();
      toast('見た目を戻しました');
    });

    updateLookUI();
  }

  function buildThemeGrid() {
    const grid = $('#themeGrid');
    grid.innerHTML = '';

    Look.THEMES.forEach(t => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'theme-card';
      card.dataset.theme = t.id;
      card.setAttribute('aria-label', `${t.name}（${t.hint}）`);

      /* 実際の色で小さな盤面を描いて、選ぶ前に雰囲気が分かるようにする */
      const sw = document.createElement('span');
      sw.className = 'theme-swatch';
      sw.style.background = t.bg;
      [t.c1, t.c2, t.c3].forEach(c => {
        const dot = document.createElement('i');
        dot.style.background = c;
        sw.appendChild(dot);
      });

      const name = document.createElement('span');
      name.className = 'theme-name';
      name.textContent = t.name;

      const hint = document.createElement('span');
      hint.className = 'theme-hint';
      hint.textContent = t.hint;

      card.append(sw, name, hint);
      card.addEventListener('click', () => {
        Look.set({ theme: t.id });
        markActiveTheme();
        toast(`${t.name}にしました`);
      });
      grid.appendChild(card);
    });

    markActiveTheme();
  }

  function markActiveTheme() {
    $$('.theme-card').forEach(c => c.classList.toggle('is-active', c.dataset.theme === Look.value.theme));
  }

  /* 画像を選んだとき。保存に失敗したら元に戻す（容量オーバーが起きうる） */
  async function pickImage(e, reader, key, label) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;

    toast(`${label}を読み込んでいます…`);
    try {
      const dataUrl = await reader(file);
      const before = Look.value[key];
      const r = Look.set({ [key]: dataUrl });
      if (!r.ok) {
        Look.set({ [key]: before });
        updateLookUI();
        toast('画像が大きすぎて保存できませんでした');
        return;
      }
      updateLookUI();
      toast(`${label}を設定しました`);
    } catch (err) {
      toast(err.message);
    }
  }

  function updateLookUI() {
    const v = Look.value;

    $('#fLookTitle').value = v.title || '';
    $('#fLookTagline').value = v.tagline || '';

    const logoBtn = $('#btnLogo');
    logoBtn.style.backgroundImage = v.logo ? `url("${v.logo}")` : '';
    logoBtn.classList.toggle('has-image', !!v.logo);
    $('#btnLogoClear').hidden = !v.logo;

    const bgBtn = $('#btnBg');
    bgBtn.style.backgroundImage = v.bg ? `url("${v.bg}")` : '';
    bgBtn.classList.toggle('has-image', !!v.bg);
    $('#btnBgClear').hidden = !v.bg;

    $('#bgAdjust').hidden = !v.bg;
    $('#fBgDim').value = String(v.bgDim);
    $('#fBgBlur').value = String(v.bgBlur);
    $('#oBgDim').textContent = v.bgDim + '%';
    $('#oBgBlur').textContent = v.bgBlur + 'px';
    $('#bgSize').textContent = v.bg ? `保存サイズ 約${Look.sizeKB(v.bg)}KB` : '';

    markActiveTheme();
  }

  /* ---------- 設定シート ---------- */

  function bindSettings() {
    $('#btnSetClose').addEventListener('click', closeSheets);

    $('#optShowDone').addEventListener('change', e => {
      Store.setOption('showDone', e.target.checked);
      renderAll();
    });

    $('#btnExport').addEventListener('click', () => {
      const blob = new Blob([Store.exportJSON()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `優先順位ボード_${stamp()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('書き出しました');
    });

    $('#btnImport').addEventListener('click', () => $('#fileImport').click());

    $('#fileImport').addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const r = Store.importJSON(String(reader.result));
          renderAll();
          toast(`${r.added}件を読み込みました`);
        } catch (err) {
          toast('読み込めませんでした：' + err.message);
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    $('#btnClearDone').addEventListener('click', () => {
      const n = Store.completed().length;
      if (n === 0) { toast('完了タスクはありません'); return; }
      if (!confirm(`完了タスク${n}件を消します。元に戻せません。`)) return;
      Store.clearDone();
      renderAll();
      toast(`${n}件を消しました`);
    });

    $('#btnClearAll').addEventListener('click', () => {
      const n = Store.tasks.length;
      if (n === 0) { toast('タスクがありません'); return; }
      if (!confirm(`すべてのタスク${n}件を消します。元に戻せません。\n必要なら先にJSONで書き出してください。`)) return;
      Store.clearAll();
      renderAll();
      toast('すべて消しました');
    });
  }

  function openSettings() {
    showSheet($('#settingsSheet'));
    showVersion();
  }

  /* ---------- バージョンの確認と入れ直し ---------- */

  /* いま端末が実際に読み込んでいる版を出す。
   * 「更新したのに変わらない」の切り分けがこれ一つで済む */
  async function showVersion() {
    const el = $('#appVersion');
    if (!('caches' in window)) { el.textContent = 'この端末では確認できません'; return; }
    try {
      const keys = (await caches.keys()).filter(k => k.startsWith('priority-board-'));
      el.textContent = keys.length
        ? `この端末が読み込んでいる版：${keys.join('、')}`
        : '保存された版はありません（毎回サーバーから取得します）';
    } catch (e) {
      el.textContent = '';
    }
  }

  function bindForceUpdate() {
    $('#btnForceUpdate').addEventListener('click', async () => {
      if (!confirm('アプリ本体を最新版に入れ直します。\nタスクと見た目の設定はそのまま残ります。')) return;
      toast('入れ直しています…');
      try {
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map(r => r.unregister()));
        }
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map(k => caches.delete(k)));
        }
      } catch (e) {
        console.warn('入れ直しに失敗しました', e);
      }
      /* キャッシュを経由せず取り直すため、印を付けて読み込み直す */
      location.replace(location.pathname + '?u=' + Date.now());
    });
  }

  /* ---------- シート共通 ---------- */

  function showSheet(el) {
    $('#sheetBackdrop').hidden = false;
    el.hidden = false;
    /* 表示してからクラスを付けて、下からせり上がるアニメを効かせる */
    requestAnimationFrame(() => {
      $('#sheetBackdrop').classList.add('is-open');
      el.classList.add('is-open');
    });
    document.body.classList.add('sheet-open');
  }

  function closeSheets() {
    const sheets = [$('#taskSheet'), $('#settingsSheet')];
    const open = sheets.filter(s => !s.hidden);
    if (open.length === 0) return;

    open.forEach(s => s.classList.remove('is-open'));
    $('#sheetBackdrop').classList.remove('is-open');
    document.body.classList.remove('sheet-open');
    setTimeout(() => {
      open.forEach(s => { s.hidden = true; });
      $('#sheetBackdrop').hidden = true;
    }, 220);
    editingId = null;
  }

  /* ---------- 小物 ---------- */

  function importanceLabel(v) {
    if (v >= 90) return '超大事';
    if (v >= 75) return 'かなり大事';
    if (v >= 50) return '大事';
    if (v >= 25) return 'ふつう';
    return '低め';
  }

  function urgencyLabel(v) {
    if (v >= 90) return '今すぐ';
    if (v >= 75) return '急ぎ';
    if (v >= 50) return '早めに';
    if (v >= 25) return 'ふつう';
    return '急がない';
  }

  function stamp() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('is-open'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('is-open');
      setTimeout(() => { el.hidden = true; }, 250);
    }, 1800);
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
