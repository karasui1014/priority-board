/* =========================================================
 * 優先順位ボード — 見た目（テーマと自分の画像）
 * 画像も含めて端末内にだけ保存する。外には出さない。
 * ======================================================= */
'use strict';

const Look = (() => {
  /* タスクとは別のキーに入れる。画像が大きすぎて保存に失敗しても、
   * タスクのデータを巻き添えにしないため */
  const KEY = 'priority-board:look:v1';

  /* swatch の3色は、設定画面に出す小さな見本の色 */
  const THEMES = [
    { id: 'dark',   name: 'ダーク', hint: '夜の作業机',       bg: '#0e1116', c1: '#5b8dff', c2: '#37d3c0', c3: '#8b7bf4' },
    { id: 'light',  name: 'ライト', hint: '朝の白い机',       bg: '#f4f6fa', c1: '#3b6fd4', c2: '#0f9487', c3: '#6a5ae0' },
    { id: 'amber',  name: '琥珀',   hint: '炭と琥珀の暗室',   bg: '#14161c', c1: '#e2a13c', c2: '#4bb3c4', c3: '#d9b04a' },
    { id: 'ocean',  name: '深海',   hint: '沈んだ青',         bg: '#071722', c1: '#4aa8e0', c2: '#3fd2a8', c3: '#5f7fe8' },
    { id: 'sakura', name: '桜',     hint: 'やわらかい春',     bg: '#fdf4f6', c1: '#d16386', c2: '#6a58cf', c3: '#f2a5be' },
    { id: 'forest', name: '森',     hint: '苔と木漏れ日',     bg: '#0d1512', c1: '#7fb069', c2: '#d9a441', c3: '#4a8f6e' },
    { id: 'neon',   name: 'ネオン', hint: '深夜のサイバー街', bg: '#0b0616', c1: '#ff5fc8', c2: '#4de2f0', c3: '#b14dff' },
  ];

  const DEFAULTS = {
    theme: 'dark',
    title: '',      // 空ならもとの「優先順位ボード」
    tagline: '',    // 空ならもとの「いま、なにをやるべきか」
    bg: null,       // 背景写真（データURL）
    bgBlur: 0,      // 背景のぼかし（px）。盤面やカードは常に不透明なので、調整はこれだけでよい
    logo: null,     // ロゴ画像（データURL）
  };

  const BASE_TITLE = '優先順位ボード';
  const BASE_TAGLINE = 'いま、なにをやるべきか';

  /* 既定のロゴ。4象限のうち右上（今すぐやる）に玉がひとつ乗っている図 */
  const BASE_MARK = `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35"
       stroke-linecap="round" focusable="false">
    <rect x="2.6" y="2.6" width="14.8" height="14.8" rx="3.6"/>
    <path d="M10 2.6v14.8M2.6 10h14.8" opacity=".5"/>
    <circle cx="13.9" cy="6.1" r="1.9" fill="currentColor" stroke="none"/>
  </svg>`;

  let look = Object.assign({}, DEFAULTS);

  /* ---------- 読み書き ---------- */

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        /* 使わなくなった項目を引きずらないよう、今ある項目だけを拾う */
        look = Object.assign({}, DEFAULTS);
        Object.keys(DEFAULTS).forEach(k => {
          if (saved[k] !== undefined) look[k] = saved[k];
        });
      }
    } catch (e) {
      console.warn('見た目の設定を読めませんでした', e);
    }
    if (!THEMES.some(t => t.id === look.theme)) look.theme = DEFAULTS.theme;
    return look;
  }

  /* 保存できたかを返す。画像で容量を超えることがあるので呼び出し側で見る */
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(look));
      return { ok: true };
    } catch (e) {
      console.error('見た目の設定を保存できませんでした', e);
      return { ok: false, error: e };
    }
  }

  /* ---------- 反映 ---------- */

  function apply() {
    const root = document.documentElement;
    root.setAttribute('data-theme', look.theme);
    root.style.setProperty('--bg-blur', look.bgBlur + 'px');

    /* スマホの上下のバーの色もテーマに合わせる */
    const theme = THEMES.find(t => t.id === look.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && theme) meta.setAttribute('content', theme.bg);

    const layer = document.getElementById('bgLayer');
    if (layer) layer.style.backgroundImage = look.bg ? `url("${look.bg}")` : '';
    document.body.classList.toggle('has-bg', !!look.bg);

    const titleEl = document.querySelector('.app-title');
    const tagEl = document.querySelector('.app-tagline');
    if (titleEl) titleEl.textContent = look.title || BASE_TITLE;
    if (tagEl) tagEl.textContent = look.tagline || BASE_TAGLINE;

    const mark = document.querySelector('.logo-mark');
    if (mark) {
      mark.classList.toggle('has-image', !!look.logo);
      if (look.logo) {
        mark.innerHTML = '';
        const img = document.createElement('img');
        img.src = look.logo;
        img.alt = '';
        mark.appendChild(img);
      } else if (!mark.querySelector('svg')) {
        mark.innerHTML = BASE_MARK;
      }
    }
  }

  function set(patch) {
    Object.assign(look, patch);
    const r = save();
    apply();
    return r;
  }

  function reset() {
    look = Object.assign({}, DEFAULTS);
    save();
    apply();
  }

  /* ---------- 画像の取り込み ---------- */

  /* そのまま入れると容量を食うので、縮めてから保存する。
   * 背景は横1600pxのJPEG、ロゴは256pxのPNG（透過を残すため）を想定 */
  function readImage(file, { maxSize, type, quality }) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('ファイルがありません'));
      if (!/^image\//.test(file.type)) return reject(new Error('画像ファイルを選んでください'));

      const url = URL.createObjectURL(file);
      const img = new Image();

      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);

        try {
          resolve(canvas.toDataURL(type, quality));
        } catch (e) {
          reject(new Error('画像を変換できませんでした'));
        }
      };

      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('画像を読み込めませんでした'));
      };

      img.src = url;
    });
  }

  const readBackground = file => readImage(file, { maxSize: 1600, type: 'image/jpeg', quality: 0.72 });
  const readLogo = file => readImage(file, { maxSize: 256, type: 'image/png' });

  /* だいたいの保存サイズ（KB）。データURLはbase64なので実体の約4/3 */
  function sizeKB(dataUrl) {
    if (!dataUrl) return 0;
    return Math.round((dataUrl.length * 0.75) / 1024);
  }

  return {
    THEMES, BASE_TITLE, BASE_TAGLINE,
    load, save, apply, set, reset,
    readBackground, readLogo, sizeKB,
    get value() { return look; },
  };
})();
