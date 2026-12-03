import Papa from 'https://cdn.jsdelivr.net/npm/papaparse@5.4.1/+esm';

const CONFIG = {
  title: 'Биндер клуба',
  sheetId: '1olOOj_MbDeDkBCjtr-J6zd3awa9qHwe3_aWGzTCMkWI',
  gid: '995559278',
  pageSize: 60,
};


const COLUMNS = {
  name: (h) => h.startsWith('название'),
  setName: (h) => h.startsWith('издание'),
  set: (h) => h === 'код',
  num: (h) => h === '№',
  lang: (h) => h.startsWith('язык'),
  foil: (h) => h.startsWith('фольга'),
  rarity: (h) => h.startsWith('редкость'),
  qty: (h) => h.startsWith('кол'),
  kzt: (h) => h.includes('₸'),
  dice: (h) => h.includes('дайс'),
};

const RARITY_ORDER = ['Common', 'Uncommon', 'Rare', 'Mythic', 'Special'];

const DICE_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm3 3.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm8 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm-4 4a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm8 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z"/></svg>';

const $ = (id) => document.getElementById(id);
const els = {
  title: $('title'),
  q: $('q'),
  sort: $('sort'),
  filtersToggle: $('filters-toggle'),
  filtersBadge: $('filters-badge'),
  sidebar: $('sidebar'),
  sidebarClose: $('sidebar-close'),
  backdrop: $('backdrop'),
  rarityChips: $('rarity-chips'),
  miscChips: $('misc-chips'),
  setQ: $('set-q'),
  setList: $('set-list'),
  setsClear: $('sets-clear'),
  status: $('status'),
  active: $('active'),
  grid: $('grid'),
  sentinel: $('sentinel'),
  empty: $('empty'),
  resetAll: $('reset-all'),
  modal: $('modal'),
  mImg: $('m-img'),
  mFlip: $('m-flip'),
  mName: $('m-name'),
  mSet: $('m-set'),
  mProps: $('m-props'),
  mPrice: $('m-price'),
  mLink: $('m-link'),
  mPrev: $('m-prev'),
  mNext: $('m-next'),
};


const numberFmt = new Intl.NumberFormat('ru-RU');
const fmt = (n) => numberFmt.format(n);
const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const fold = (s) =>
  String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’‘`]/g, "'")
    .toLowerCase();

const toInt = (s) => {
  const n = parseInt(String(s ?? '').replace(/[^\d-]/g, ''), 10);
  return Number.isFinite(n) ? n : 0;
};

function plural(n, one, few, many) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

const RU = 'йцукенгшщзхъфывапролджэячсмитьбюё';
const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
const fromRuLayout = (s) => s.replace(/[а-яё]/g, (ch) => EN[RU.indexOf(ch)] ?? ch);

const rarityClass = (r) => `r-${String(r).toLowerCase()}`;

const scryfallUrl = (c) =>
  `https://scryfall.com/card/${encodeURIComponent(c.set.toLowerCase())}/${encodeURIComponent(c.num)}`;


const Images = (() => {
  const LS_KEY = 'binder:images:v1';
  const TTL = 14 * 24 * 60 * 60 * 1000;
  const BATCH = 75;

  let cache = {};
  try {
    const saved = JSON.parse(localStorage.getItem(LS_KEY));
    if (saved && Date.now() - saved.t < TTL) cache = saved.d;
  } catch {}

  const waiting = new Map(); 
  const queue = [];
  let timer = 0;
  let busy = false;
  let failures = 0;
  let saveTimer = 0;

  function pick(c) {
    const faces = c.card_faces || [];
    const front = c.image_uris?.normal || faces[0]?.image_uris?.normal;
    const back = !c.image_uris && faces[1]?.image_uris?.normal;
    return front ? (back ? { f: front, b: back } : { f: front }) : null;
  }

  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify({ t: Date.now(), d: cache }));
      } catch {}
    }, 1000);
  }

  function settle(keys) {
    for (const k of keys) {
      const w = waiting.get(k);
      if (w) {
        w.resolve(cache[k] ?? null);
        waiting.delete(k);
      }
    }
  }

  async function flush() {
    timer = 0;
    if (busy || !queue.length) return;
    busy = true;
    const keys = queue.splice(0, BATCH);
    let retry = false;

    try {
      const res = await fetch('https://api.scryfall.com/cards/collection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          identifiers: keys.map((k) => {
            const c = waiting.get(k).card;
            return { set: c.set.toLowerCase(), collector_number: c.num };
          }),
        }),
      });
      if (!res.ok) throw new Error(`Scryfall ${res.status}`);
      const json = await res.json();
      for (const c of json.data || []) {
        cache[`${c.set}/${c.collector_number}`.toLowerCase()] = pick(c);
      }
      for (const k of keys) if (!(k in cache)) cache[k] = null;
      failures = 0;
      settle(keys);
      save();
    } catch (err) {
      console.warn(err);
      if (++failures <= 4) {
        retry = true;
        queue.unshift(...keys);
      } else {
        failures = 0;
        settle(keys); 
      }
    }

    busy = false;
    if (queue.length) timer = setTimeout(flush, retry ? 1500 * failures : 120);
  }

  return {
    get(card) {
      const k = card.key;
      if (k in cache) return Promise.resolve(cache[k]);
      let w = waiting.get(k);
      if (!w) {
        let resolve;
        const promise = new Promise((r) => (resolve = r));
        w = { promise, resolve, card };
        waiting.set(k, w);
        queue.push(k);
        if (!timer && !busy) timer = setTimeout(flush, 30);
      }
      return w.promise;
    },
  };
})();

const large = (url) => url.replace('/normal/', '/large/');

async function loadCards() {
  const url = `https://docs.google.com/spreadsheets/d/${CONFIG.sheetId}/gviz/tq?tqx=out:csv&gid=${CONFIG.gid}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Таблица ответила ${res.status}`);
  const csv = await res.text();
  const { data } = Papa.parse(csv, { skipEmptyLines: true });
  const [head = [], ...rows] = data;

  const headers = head.map((h) => String(h).trim().toLowerCase());
  const idx = Object.fromEntries(Object.entries(COLUMNS).map(([k, test]) => [k, headers.findIndex(test)]));
  const missing = ['name', 'set', 'num'].filter((k) => idx[k] < 0);
  if (missing.length) throw new Error(`В таблице нет колонок: ${missing.join(', ')}`);
  const col = (r, k) => (idx[k] >= 0 ? String(r[idx[k]] ?? '').trim() : '');

  return rows
    .map((r) => {
      const name = col(r, 'name');
      const set = col(r, 'set').toUpperCase();
      const num = col(r, 'num');
      const setName = col(r, 'setName') || set;
      return {
        name,
        set,
        setName,
        num,
        lang: col(r, 'lang').toUpperCase() || 'EN',
        foil: /^(да|yes|true|1|\+)$/i.test(col(r, 'foil')),
        rarity: col(r, 'rarity'),
        qty: toInt(col(r, 'qty')) || 1,
        kzt: toInt(col(r, 'kzt')),
        dice: toInt(col(r, 'dice')),
        key: `${set}/${num}`.toLowerCase(),
        hay: fold(`${name} ${setName} ${set}`),
      };
    })
    .filter((c) => c.name && c.set && c.num);
}


const state = {
  q: '',
  sets: new Set(),
  rarities: new Set(),
  langs: new Set(),
  foil: false,
  sort: 'name',
  setQ: '',
};

let cards = [];
let results = [];
let rendered = 0;
let queryVariants = [];

const sorters = {
  name: (a, b) => collator.compare(a.name, b.name) || collator.compare(a.setName, b.setName),
  'price-desc': (a, b) => b.kzt - a.kzt || collator.compare(a.name, b.name),
  'price-asc': (a, b) => a.kzt - b.kzt || collator.compare(a.name, b.name),
  set: (a, b) => collator.compare(a.setName, b.setName) || collator.compare(a.num, b.num),
};

function readUrl() {
  const p = new URLSearchParams(location.search);
  const list = (k) => (p.get(k) || '').split(',').map((s) => s.trim()).filter(Boolean);
  state.q = p.get('q') || '';
  state.sets = new Set(list('set').map((s) => s.toUpperCase()));
  state.rarities = new Set(list('r'));
  state.langs = new Set(list('lang').map((s) => s.toUpperCase()));
  state.foil = p.get('foil') === '1';
  state.sort = sorters[p.get('sort')] ? p.get('sort') : 'name';
}

function writeUrl() {
  const parts = [];
  const add = (k, v) => parts.push(`${k}=${encodeURIComponent(v).replace(/%2C/g, ',')}`);
  if (state.q) add('q', state.q);
  if (state.sets.size) add('set', [...state.sets].join(','));
  if (state.rarities.size) add('r', [...state.rarities].join(','));
  if (state.langs.size) add('lang', [...state.langs].join(','));
  if (state.foil) add('foil', '1');
  if (state.sort !== 'name') add('sort', state.sort);
  history.replaceState(null, '', parts.length ? `?${parts.join('&')}` : location.pathname);
}

function setQuery(q) {
  state.q = q;
  const raw = q.toLowerCase().trim();
  const variants = [fold(raw)];
  if (/[а-яё]/.test(raw)) variants.push(fold(fromRuLayout(raw)));
  queryVariants = raw ? variants.map((v) => v.split(/\s+/).filter(Boolean)) : [];
}

function matches(c, except) {
  if (except !== 'q' && queryVariants.length && !queryVariants.some((ts) => ts.every((t) => c.hay.includes(t))))
    return false;
  if (except !== 'sets' && state.sets.size && !state.sets.has(c.set)) return false;
  if (except !== 'rarity' && state.rarities.size && !state.rarities.has(c.rarity)) return false;
  if (except !== 'lang' && state.langs.size && !state.langs.has(c.lang)) return false;
  if (except !== 'foil' && state.foil && !c.foil) return false;
  return true;
}

const activeFilterCount = () => state.sets.size + state.rarities.size + state.langs.size + (state.foil ? 1 : 0);


let setItems = []; 
let rarityButtons = new Map();
let langButtons = new Map();
let foilButton = null;

function chip(label, { dot, onClick } = {}) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip';
  b.setAttribute('aria-pressed', 'false');
  b.innerHTML = `${dot ? `<span class="dot ${dot}"></span>` : ''}<span>${esc(label)}</span><span class="count"></span>`;
  b.addEventListener('click', onClick);
  return b;
}

function toggleIn(set, value) {
  if (set.has(value)) set.delete(value);
  else set.add(value);
}

function buildSidebar() {
  const rarities = [...new Set(cards.map((c) => c.rarity).filter(Boolean))].sort((a, b) => {
    const ia = RARITY_ORDER.indexOf(a);
    const ib = RARITY_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  for (const r of rarities) {
    const b = chip(r, {
      dot: rarityClass(r),
      onClick: () => {
        toggleIn(state.rarities, r);
        apply();
      },
    });
    rarityButtons.set(r, b);
    els.rarityChips.append(b);
  }

  foilButton = chip('Только фольга', {
    onClick: () => {
      state.foil = !state.foil;
      apply();
    },
  });
  els.miscChips.append(foilButton);

  const langs = [...new Set(cards.map((c) => c.lang))].sort();
  if (langs.length > 1) {
    for (const l of langs) {
      const b = chip(l, {
        onClick: () => {
          toggleIn(state.langs, l);
          apply();
        },
      });
      langButtons.set(l, b);
      els.miscChips.append(b);
    }
  }

  const sets = new Map();
  for (const c of cards) if (!sets.has(c.set)) sets.set(c.set, c.setName);
  setItems = [...sets]
    .sort((a, b) => collator.compare(a[1], b[1]))
    .map(([code, name]) => {
      const li = document.createElement('li');
      li.innerHTML = `<label title="${esc(name)}"><input type="checkbox" value="${esc(code)}"><span class="set-name">${esc(name)}</span><span class="set-code">${esc(code)}</span><span class="count"></span></label>`;
      const input = li.querySelector('input');
      input.addEventListener('change', () => {
        if (input.checked) state.sets.add(code);
        else state.sets.delete(code);
        apply();
      });
      return { code, name, li, input, countEl: li.querySelector('.count'), search: fold(`${name} ${code}`) };
    });
  els.setList.replaceChildren(...setItems.map((s) => s.li));

  const none = document.createElement('li');
  none.className = 'none';
  none.textContent = 'Нет подходящих сетов';
  none.hidden = true;
  els.setList.append(none);
  els.setList.none = none;
}

function updateSidebar() {
  const count = (except, keyOf) => {
    const m = new Map();
    for (const c of cards) if (matches(c, except)) m.set(keyOf(c), (m.get(keyOf(c)) || 0) + 1);
    return m;
  };

  const rarityCounts = count('rarity', (c) => c.rarity);
  for (const [r, b] of rarityButtons) {
    b.setAttribute('aria-pressed', String(state.rarities.has(r)));
    b.querySelector('.count').textContent = rarityCounts.get(r) || 0;
  }

  const langCounts = count('lang', (c) => c.lang);
  for (const [l, b] of langButtons) {
    b.setAttribute('aria-pressed', String(state.langs.has(l)));
    b.querySelector('.count').textContent = langCounts.get(l) || 0;
  }

  foilButton.setAttribute('aria-pressed', String(state.foil));
  foilButton.querySelector('.count').textContent = count('foil', (c) => c.foil).get(true) || 0;

  const setCounts = count('sets', (c) => c.set);
  const sq = fold(state.setQ).trim();
  let visible = 0;
  for (const s of setItems) {
    const n = setCounts.get(s.code) || 0;
    const checked = state.sets.has(s.code);
    s.input.checked = checked;
    s.countEl.textContent = n;
    s.li.classList.toggle('zero', n === 0);
    const show = (!sq || s.search.includes(sq)) && (n > 0 || checked);
    s.li.hidden = !show;
    if (show) visible++;
  }
  els.setList.none.hidden = visible > 0;
  els.setsClear.hidden = state.sets.size === 0;

  const n = activeFilterCount();
  els.filtersBadge.hidden = n === 0;
  els.filtersBadge.textContent = n;
}

function updateActive() {
  const items = [];
  const add = (label, remove) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.setAttribute('aria-pressed', 'true');
    b.textContent = label;
    b.title = 'Убрать фильтр';
    b.addEventListener('click', () => {
      remove();
      apply();
    });
    items.push(b);
  };
  const setNames = new Map(setItems.map((s) => [s.code, s.name]));
  for (const code of state.sets) add(setNames.get(code) || code, () => state.sets.delete(code));
  for (const r of state.rarities) add(r, () => state.rarities.delete(r));
  for (const l of state.langs) add(l, () => state.langs.delete(l));
  if (state.foil) add('Фольга', () => (state.foil = false));
  if (items.length > 1) {
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'link-btn';
    reset.textContent = 'Сбросить всё';
    reset.addEventListener('click', resetFilters);
    items.push(reset);
  }
  els.active.replaceChildren(...items);
}

function resetFilters() {
  state.sets.clear();
  state.rarities.clear();
  state.langs.clear();
  state.foil = false;
  setQuery('');
  els.q.value = '';
  apply();
}

function openSidebar() {
  els.sidebar.classList.add('open');
  els.backdrop.hidden = false;
}

function closeSidebar() {
  els.sidebar.classList.remove('open');
  els.backdrop.hidden = true;
}


function tile(c, idx) {
  const el = document.createElement('article');
  el.className = 'card';
  el.innerHTML = `
    <button class="card-img${c.foil ? ' foil' : ''}" type="button" data-idx="${idx}" aria-label="${esc(c.name)}">
      <span class="ph">${esc(c.name)}</span>
      <span class="badges">${c.foil ? '<span class="badge foil">FOIL</span>' : ''}${
        c.qty > 1 ? `<span class="badge qty">×${c.qty}</span>` : ''
      }</span>
    </button>
    <div class="card-info">
      <div class="card-name" title="${esc(c.name)}">${esc(c.name)}</div>
      <div class="card-meta" title="${esc(`${c.setName} · ${c.rarity}`)}">
        <span class="dot ${rarityClass(c.rarity)}"></span><span>${esc(c.set)} · #${esc(c.num)}</span>${
          c.lang !== 'EN' ? `<span class="lang">${esc(c.lang)}</span>` : ''
        }
      </div>
      <div class="price">
        <span class="kzt">${fmt(c.kzt)} ₸</span>
        <span class="dice" title="Дайскоины">${fmt(c.dice)} ${DICE_ICON}</span>
      </div>
    </div>`;

  const btn = el.firstElementChild;
  Images.get(c).then((info) => {
    if (!info) {
      btn.classList.add('no-img');
      return;
    }
    const img = new Image();
    img.alt = c.name;
    img.decoding = 'async';
    img.loading = 'lazy';
    img.onload = () => img.classList.add('loaded');
    img.onerror = () => btn.classList.add('no-img');
    img.src = info.f;
    btn.insertBefore(img, btn.querySelector('.badges'));
  });
  return el;
}

function renderMore() {
  const slice = results.slice(rendered, rendered + CONFIG.pageSize);
  if (!slice.length) return;
  const frag = document.createDocumentFragment();
  slice.forEach((c, i) => frag.append(tile(c, rendered + i)));
  els.grid.append(frag);
  rendered += slice.length;
}

const observer = new IntersectionObserver(
  (entries) => {
    if (!entries.some((e) => e.isIntersecting) || rendered >= results.length) return;
    renderMore();
    observer.unobserve(els.sentinel);
    observer.observe(els.sentinel);
  },
  { rootMargin: '1200px 0px' },
);

function updateStatus() {
  const qty = results.reduce((s, c) => s + c.qty, 0);
  els.status.innerHTML =
    results.length === cards.length
      ? `Всего <b>${fmt(cards.length)}</b> ${plural(cards.length, 'позиция', 'позиции', 'позиций')} · ${fmt(qty)} шт.`
      : `Найдено <b>${fmt(results.length)}</b> из ${fmt(cards.length)} · ${fmt(qty)} шт.`;
  els.empty.hidden = results.length > 0;
}

function apply({ keepScroll = false } = {}) {
  results = cards.filter((c) => matches(c)).sort(sorters[state.sort]);
  rendered = 0;
  els.grid.replaceChildren();
  renderMore();
  observer.unobserve(els.sentinel);
  observer.observe(els.sentinel);

  updateStatus();
  updateSidebar();
  updateActive();
  writeUrl();
  if (!keepScroll && window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'instant' });
}

let modalIdx = -1;
let modalInfo = null;
let flipped = false;

function showFace() {
  const url = flipped ? modalInfo.b : modalInfo.f;
  els.mImg.src = url; 
  const big = large(url);
  els.mImg.dataset.want = big;
  const pre = new Image();
  pre.onload = () => {
    if (els.mImg.dataset.want === big) els.mImg.src = big;
  };
  pre.src = big;
}

function openModal(idx) {
  const c = results[idx];
  if (!c) return;
  modalIdx = idx;
  modalInfo = null;
  flipped = false;

  els.mName.textContent = c.name;
  els.mSet.textContent = `${c.setName} (${c.set}) · #${c.num}`;
  els.mProps.innerHTML = `
    <dt>Редкость</dt><dd><span class="dot ${rarityClass(c.rarity)}"></span>${esc(c.rarity || '—')}</dd>
    <dt>Язык</dt><dd>${esc(c.lang)}</dd>
    <dt>Фольга</dt><dd>${c.foil ? 'Да ✨' : 'Нет'}</dd>
    <dt>В наличии</dt><dd>${c.qty} шт.</dd>`;
  els.mPrice.innerHTML = `<span class="kzt">${fmt(c.kzt)} ₸</span><span class="dice" title="Дайскоины">${fmt(
    c.dice,
  )} ${DICE_ICON}</span>`;
  els.mLink.href = scryfallUrl(c);
  els.mImg.removeAttribute('src');
  els.mImg.alt = c.name;
  els.mFlip.hidden = true;
  els.mPrev.disabled = idx <= 0;
  els.mNext.disabled = idx >= results.length - 1;

  Images.get(c).then((info) => {
    if (modalIdx !== idx || !info) return;
    modalInfo = info;
    els.mFlip.hidden = !info.b;
    showFace();
  });

  if (!els.modal.open) els.modal.showModal();
}

function stepModal(d) {
  const next = modalIdx + d;
  if (next < 0 || next >= results.length) return;
  while (rendered <= next && rendered < results.length) renderMore();
  openModal(next);
}


let qTimer = 0;
els.q.addEventListener('input', () => {
  clearTimeout(qTimer);
  qTimer = setTimeout(() => {
    setQuery(els.q.value);
    apply();
  }, 150);
});

els.sort.addEventListener('change', () => {
  state.sort = els.sort.value;
  apply();
});

els.setQ.addEventListener('input', () => {
  state.setQ = els.setQ.value;
  updateSidebar();
});

els.setsClear.addEventListener('click', () => {
  state.sets.clear();
  apply();
});

els.resetAll.addEventListener('click', resetFilters);
els.filtersToggle.addEventListener('click', openSidebar);
els.sidebarClose.addEventListener('click', closeSidebar);
els.backdrop.addEventListener('click', closeSidebar);

els.grid.addEventListener('click', (e) => {
  const b = e.target.closest('.card-img');
  if (b) openModal(Number(b.dataset.idx));
});

els.modal.addEventListener('click', (e) => {
  if (e.target === els.modal || e.target.closest('[data-close]')) els.modal.close();
});
els.mFlip.addEventListener('click', () => {
  flipped = !flipped;
  showFace();
});
els.mPrev.addEventListener('click', () => stepModal(-1));
els.mNext.addEventListener('click', () => stepModal(1));

document.addEventListener('keydown', (e) => {
  if (els.modal.open) {
    if (e.key === 'ArrowLeft') stepModal(-1);
    if (e.key === 'ArrowRight') stepModal(1);
    return;
  }
  if (e.key === 'Escape') closeSidebar();
  if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') {
    e.preventDefault();
    els.q.focus();
  }
});

async function init() {
  document.title = CONFIG.title;
  els.title.textContent = CONFIG.title;

  readUrl();
  els.q.value = state.q;
  els.sort.value = state.sort;
  setQuery(state.q);

  try {
    cards = await loadCards();
  } catch (err) {
    console.error(err);
    els.status.innerHTML = 'Не удалось загрузить таблицу. <button class="link-btn" type="button">Повторить</button>';
    els.status.querySelector('button').addEventListener('click', () => {
      els.status.textContent = 'Загружаю таблицу…';
      init();
    });
    return;
  }

  buildSidebar();
  apply({ keepScroll: true });
}

init();
