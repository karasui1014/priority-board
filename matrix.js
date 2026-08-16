/* =========================================================
 * 優先順位ボード — 盤面の描画とドラッグ操作
 * 横軸=緊急度(右ほど急ぎ) / 縦軸=重要度(上ほど大事)
 * ======================================================= */
'use strict';

const Matrix = (() => {
  let boardEl, pinsEl;
  let onTap = () => {};
  let onMove = () => {};

  /* タップとドラッグの境目。この距離を超えたら移動とみなす */
  const DRAG_THRESHOLD = 7;

  /* 端に寄せても玉が枠から飛び出しすぎないよう、内側に少し余白を取る */
  const PAD = 6;

  /* 0〜100の値 → 盤面上の位置(%) */
  const toBoard = v => PAD + (v * (100 - PAD * 2)) / 100;

  /* 盤面上の位置(%) → 0〜100の値 */
  const fromBoard = p => {
    const v = ((p - PAD) * 100) / (100 - PAD * 2);
    return Math.min(100, Math.max(0, Math.round(v)));
  };

  function init(board, pins, handlers) {
    boardEl = board;
    pinsEl = pins;
    onTap = handlers.onTap || onTap;
    onMove = handlers.onMove || onMove;
  }

  /* ---------- 描画 ---------- */

  /* 玉どうしのすき間（盤面に対する%） */
  const GAP = 1.2;

  /* 幅を詰めると名前が読めなくなるので、そこまでやるのは重なりが多く残るときだけ。
   * 少し重なるくらいなら、名前が読めるほうを取る（重なっても手前に来るのは優先度の高い玉） */
  const TIGHT_THRESHOLD = 3;

  /* まずはゆったり並べ、ほどけなければ段階的に玉を小さくして置き直す。
   * タスクが少ないうちは名前を2行で見せ、混んできたときだけ削っていく */
  function render(tasks, freshId = null) {
    pinsEl.classList.remove('is-dense', 'is-tight');
    if (layout(tasks, freshId) === 0) return;

    /* 1段目：名前を1行にして締切の字を落とす。幅は保つので名前はだいたい読める */
    pinsEl.classList.add('is-dense');
    const left = layout(tasks, freshId);
    if (left === 0) return;

    /* 2段目：幅も詰める。名前が切れる代償が大きいので、残りが多いときだけ */
    if (left >= TIGHT_THRESHOLD) {
      pinsEl.classList.add('is-tight');
      layout(tasks, freshId);
    }
  }

  /* 配置して、ほどけなかった玉の数を返す */
  function layout(tasks, freshId) {
    pinsEl.innerHTML = '';
    const entries = tasks.map(t => {
      const spot = { x: toBoard(Store.effectiveUrgency(t)), y: toBoard(100 - t.importance) };
      const el = createPin(t, spot, freshId);
      pinsEl.appendChild(el);
      return { el, x: spot.x, y: spot.y };
    });
    return relaxOverlaps(entries);
  }

  /* 重なった玉を縦にずらして読めるようにする。
   * 動かすのは見た目だけで、保存された重要度・緊急度には一切触れない。
   * 玉の幅は名前の長さで変わるので、実際に描いたあとの寸法を測って判定する。 */
  function relaxOverlaps(entries) {
    const board = boardEl.getBoundingClientRect();
    /* タブが非表示などで大きさが取れないときは、表示に戻った時の再描画に任せる */
    if (board.width < 1 || board.height < 1) return 0;

    /* それぞれの玉の寸法を盤面に対する%で持つ */
    entries.forEach(e => {
      const r = e.el.getBoundingClientRect();
      e.w = (r.width / board.width) * 100;
      e.h = (r.height / board.height) * 100;
    });

    const overlap = (a, b) =>
      Math.abs(a.x - b.x) < (a.w + b.w) / 2 + GAP &&
      Math.abs(a.y - b.y) < (a.h + b.h) / 2 + GAP;

    let unresolved = 0;
    const placed = [];
    entries.forEach(e => {
      /* 中央の線を越えると象限が変わって見えるので、玉の中心は元と同じ側に留める */
      const sameSide = (v, orig) => (orig < 50 ? v < 48.5 : v > 51.5);

      const stepY = Math.max(e.h * 0.62, 5);
      const stepX = Math.max(e.w * 0.55, 8);

      /* 近いところから順に空きを探す。まず上下、それでも駄目なら左右にも振る */
      const cands = [{ dx: 0, dy: 0, d: 0 }];
      for (let iy = 0; iy <= 5; iy++) {
        for (let ix = 0; ix <= 2; ix++) {
          if (ix === 0 && iy === 0) continue;
          const xs = ix === 0 ? [0] : [-ix * stepX, ix * stepX];
          const ys = iy === 0 ? [0] : [-iy * stepY, iy * stepY];
          xs.forEach(dx => ys.forEach(dy => cands.push({ dx, dy, d: ix * 1.6 + iy })));
        }
      }
      cands.sort((a, b) => a.d - b.d);

      for (const c of cands) {
        const nx = e.x + c.dx, ny = e.y + c.dy;
        if (nx < 3 || nx > 97 || ny < 3 || ny > 97) continue;
        if (c.dx !== 0 && !sameSide(nx, e.x)) continue;
        if (c.dy !== 0 && !sameSide(ny, e.y)) continue;

        const cand = { x: nx, y: ny, w: e.w, h: e.h };
        if (placed.some(p => overlap(cand, p))) continue;

        e.x = nx; e.y = ny;
        e.el.style.left = nx + '%';
        e.el.style.top = ny + '%';
        placed.push(cand);
        return;
      }
      /* ほどけないときは元の位置のまま重ねる。大事な玉ほど手前に来るようにしてある */
      unresolved++;
      placed.push({ x: e.x, y: e.y, w: e.w, h: e.h });
    });
    return unresolved;
  }

  function createPin(t, spot, freshId) {
    const urgency = Store.effectiveUrgency(t);
    const due = Store.dueState(t);

    const el = document.createElement('button');
    el.type = 'button';
    el.className = `pin pin-${t.category} e${t.effort}`;
    el.dataset.id = t.id;
    el.style.left = spot.x + '%';
    el.style.top = spot.y + '%';
    /* 大事なものほど手前に来るようにする */
    el.style.zIndex = String(10 + Math.round(Store.score(t) / 2));

    if (t.done) el.classList.add('is-done');
    if (due.kind === 'over') el.classList.add('is-over');
    else if (due.kind === 'today') el.classList.add('is-today');
    if (t.autoUrgency && t.due) el.classList.add('is-auto');
    if (freshId && t.id === freshId) el.classList.add('is-new');

    const label = document.createElement('span');
    label.className = 'pin-label';
    label.textContent = t.title;
    el.appendChild(label);

    /* 締切の表示は急ぎのものだけに絞る。全部に出すと盤面が字で埋まる */
    if (due.kind === 'over' || due.kind === 'today' || due.kind === 'soon') {
      const tag = document.createElement('span');
      tag.className = 'pin-due';
      tag.textContent = due.text;
      el.appendChild(tag);
    }

    el.setAttribute('aria-label',
      `${t.title}／${t.category === 'work' ? '仕事' : '私生活'}／重要度${t.importance}・緊急度${Math.round(urgency)}${due.text ? '・' + due.text : ''}`);

    attachDrag(el, t.id);
    return el;
  }

  /* ---------- ドラッグ ---------- */

  function attachDrag(el, id) {
    let startX = 0, startY = 0;
    let rect = null;
    let moved = false;
    let pointerId = null;

    el.addEventListener('pointerdown', e => {
      /* 主ボタン以外は無視 */
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      pointerId = e.pointerId;
      rect = boardEl.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      moved = false;
      /* 捕捉できない環境でも掴めるようにしておく */
      try { el.setPointerCapture(pointerId); } catch (_) {}
      el.classList.add('is-grabbing');
    });

    el.addEventListener('pointermove', e => {
      if (pointerId === null || e.pointerId !== pointerId) return;

      if (!moved) {
        const dist = Math.hypot(e.clientX - startX, e.clientY - startY);
        if (dist < DRAG_THRESHOLD) return;
        moved = true;
        el.classList.add('is-dragging');
      }

      /* 離した後に位置が跳ばないよう、掴んでいる間も余白の内側に収める */
      const pos = toPercent(e.clientX, e.clientY, rect);
      el.style.left = toBoard(fromBoard(pos.x)) + '%';
      el.style.top = toBoard(fromBoard(pos.y)) + '%';
    });

    const finish = e => {
      if (pointerId === null || (e && e.pointerId !== pointerId)) return;
      releaseCapture(el, pointerId);
      el.classList.remove('is-grabbing', 'is-dragging');
      pointerId = null;

      if (moved) {
        const pos = toPercent(e.clientX, e.clientY, rect);
        /* 盤面上の位置を値に戻す。上が重要度100なので縦は反転する */
        onMove(id, {
          urgency: fromBoard(pos.x),
          importance: 100 - fromBoard(pos.y),
        });
      } else {
        onTap(id);
      }
    };

    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', () => {
      releaseCapture(el, pointerId);
      el.classList.remove('is-grabbing', 'is-dragging');
      pointerId = null;
    });

    /* ドラッグ中に画面が動かないように */
    el.addEventListener('contextmenu', e => { if (moved) e.preventDefault(); });
  }

  function releaseCapture(el, pointerId) {
    if (pointerId === null) return;
    try {
      if (el.hasPointerCapture && el.hasPointerCapture(pointerId)) {
        el.releasePointerCapture(pointerId);
      }
    } catch (_) {}
  }

  function toPercent(clientX, clientY, rect) {
    const x = ((clientX - rect.left) / rect.width) * 100;
    const y = ((clientY - rect.top) / rect.height) * 100;
    return {
      x: Math.min(100, Math.max(0, Math.round(x))),
      y: Math.min(100, Math.max(0, Math.round(y))),
    };
  }

  return { init, render };
})();
