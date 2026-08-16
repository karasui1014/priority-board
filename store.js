/* =========================================================
 * 優先順位ボード — データ層
 * 端末内(localStorage)にだけ保存する。外には一切送らない。
 * ======================================================= */
'use strict';

const Store = (() => {
  const KEY = 'priority-board:v1';

  /* 所要時間の段階。玉の見た目の大きさもここで決める */
  const EFFORT = {
    1: { label: '15分',  size: 34 },
    2: { label: '30分',  size: 40 },
    3: { label: '1時間', size: 47 },
    4: { label: '半日',  size: 55 },
    5: { label: '1日〜', size: 64 },
  };

  let state = { tasks: [], options: { showDone: false } };

  /* ---------- 読み書き ---------- */

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        state.tasks = Array.isArray(parsed.tasks) ? parsed.tasks.map(normalize) : [];
        state.options = Object.assign({ showDone: false }, parsed.options || {});
      }
    } catch (e) {
      console.warn('保存データを読めませんでした', e);
    }
    return state;
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      console.error('保存できませんでした', e);
      return false;
    }
  }

  /* 欠けた項目を埋めて、古い形式でも壊れないようにする */
  function normalize(t) {
    return {
      id: t.id || newId(),
      title: String(t.title || '無題'),
      category: t.category === 'private' ? 'private' : 'work',
      importance: clamp(num(t.importance, 65)),
      urgency: clamp(num(t.urgency, 50)),
      autoUrgency: t.autoUrgency !== false && !!t.due,
      due: t.due || null,
      effort: Math.min(5, Math.max(1, num(t.effort, 3))),
      memo: String(t.memo || ''),
      done: !!t.done,
      doneAt: t.doneAt || null,
      createdAt: t.createdAt || Date.now(),
      updatedAt: t.updatedAt || Date.now(),
    };
  }

  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const clamp = (v) => Math.min(100, Math.max(0, Math.round(v)));
  const newId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /* ---------- 締切から緊急度を割り出す ---------- */

  /* 締切までの残り日数。今日なら0、過ぎていればマイナス */
  function daysUntil(due) {
    if (!due) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const d = new Date(due + 'T00:00:00');
    if (isNaN(d)) return null;
    return Math.round((d - today) / 86400000);
  }

  /* 締切が近いほど100に寄る。7日で約54、1か月先で約13 */
  function urgencyFromDue(due) {
    const days = daysUntil(due);
    if (days === null) return null;
    if (days <= 0) return 100;
    if (days >= 90) return 6;
    const decay = Math.pow(0.5, days / 7);
    return clamp(100 * decay + 6 * (1 - decay));
  }

  /* 盤面に置くときの実効緊急度。自動なら締切から、手動ならそのまま */
  function effectiveUrgency(t) {
    if (t.autoUrgency && t.due) {
      const u = urgencyFromDue(t.due);
      if (u !== null) return u;
    }
    return t.urgency;
  }

  /* 並べ替え用のスコア。重要度をやや重く見る */
  function score(t) {
    return t.importance * 0.6 + effectiveUrgency(t) * 0.4;
  }

  /* 締切の状態 */
  function dueState(t) {
    const days = daysUntil(t.due);
    if (days === null) return { kind: 'none', text: '' };
    if (days < 0)  return { kind: 'over',  text: `${-days}日超過` };
    if (days === 0) return { kind: 'today', text: '今日まで' };
    if (days === 1) return { kind: 'soon',  text: '明日まで' };
    if (days <= 7)  return { kind: 'soon',  text: `あと${days}日` };
    return { kind: 'far', text: `あと${days}日` };
  }

  /* ---------- タスク操作 ---------- */

  function add(data) {
    const t = normalize(Object.assign({ createdAt: Date.now() }, data));
    state.tasks.push(t);
    save();
    return t;
  }

  function update(id, patch) {
    const t = state.tasks.find(x => x.id === id);
    if (!t) return null;
    Object.assign(t, patch, { updatedAt: Date.now() });
    const fixed = normalize(t);
    Object.assign(t, fixed);
    save();
    return t;
  }

  function remove(id) {
    const i = state.tasks.findIndex(x => x.id === id);
    if (i < 0) return false;
    state.tasks.splice(i, 1);
    save();
    return true;
  }

  function get(id) {
    return state.tasks.find(x => x.id === id) || null;
  }

  function complete(id, done = true) {
    return update(id, { done, doneAt: done ? Date.now() : null });
  }

  /* 盤面に出すぶん。フィルタとオプションを反映してスコア順で返す */
  function visible(filter = 'all') {
    return state.tasks
      .filter(t => (state.options.showDone ? true : !t.done))
      .filter(t => (filter === 'all' ? true : t.category === filter))
      .sort((a, b) => score(b) - score(a));
  }

  function active(filter = 'all') {
    return state.tasks
      .filter(t => !t.done)
      .filter(t => (filter === 'all' ? true : t.category === filter))
      .sort((a, b) => score(b) - score(a));
  }

  function completed(filter = 'all') {
    return state.tasks
      .filter(t => t.done)
      .filter(t => (filter === 'all' ? true : t.category === filter))
      .sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  }

  /* 「今日の3つ」— 重要度が中央より上のものを優先し、足りなければスコア順で補う */
  function todayPicks(filter = 'all', n = 3) {
    const list = active(filter);
    const strong = list.filter(t => t.importance >= 50);
    const rest = list.filter(t => t.importance < 50);
    return strong.concat(rest).slice(0, n);
  }

  /* ---------- オプション ---------- */

  function setOption(key, value) {
    state.options[key] = value;
    save();
  }

  /* ---------- 書き出し・読み込み ---------- */

  function exportJSON() {
    return JSON.stringify({
      app: 'priority-board',
      version: 1,
      exportedAt: new Date().toISOString(),
      tasks: state.tasks,
      options: state.options,
    }, null, 2);
  }

  /* 既存を置き換えず、IDが重複しないものだけ足す */
  function importJSON(text) {
    const parsed = JSON.parse(text);
    const incoming = Array.isArray(parsed) ? parsed : parsed.tasks;
    if (!Array.isArray(incoming)) throw new Error('タスクの配列が見つかりません');

    const known = new Set(state.tasks.map(t => t.id));
    let added = 0;
    incoming.forEach(raw => {
      const t = normalize(raw);
      if (known.has(t.id)) return;
      known.add(t.id);
      state.tasks.push(t);
      added++;
    });
    save();
    return { added, total: incoming.length };
  }

  function clearDone() {
    const before = state.tasks.length;
    state.tasks = state.tasks.filter(t => !t.done);
    save();
    return before - state.tasks.length;
  }

  function clearAll() {
    const n = state.tasks.length;
    state.tasks = [];
    save();
    return n;
  }

  return {
    EFFORT,
    load, save,
    add, update, remove, get, complete,
    visible, active, completed, todayPicks,
    score, effectiveUrgency, urgencyFromDue, daysUntil, dueState,
    setOption,
    exportJSON, importJSON, clearDone, clearAll,
    get options() { return state.options; },
    get tasks() { return state.tasks; },
  };
})();
