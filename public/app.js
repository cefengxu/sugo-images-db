const PAGE_SIZE = 50;

const state = {
  page: 1,
  q: '',
  filter: 'all',
  tier: '',
  continent: '',
  country: '',
  selectedQid: null,
  items: [],
  focusIndex: -1,
  detail: null,
  heroMode: 'pending',
  pending: [],
  pendingIndex: 0,
  confirmed: [],
  confirmedIndex: 0,
  total: 0,
  totalPages: 0,
  stats: { attractions: 0, annotated: 0 },
  geoContinents: [],
  geoCountries: [],
  createCountries: [],
  stockOpen: false,
  stockQ: '',
  stockProviders: ['pexels', 'unsplash'],
  stockResults: [],
  stockQid: null,
  stockImportedKeys: [],
  stockPreview: null,
  sidePendingOpen: null,
  sideConfirmedOpen: null,
  urlResignTriedQid: null,
};

function stockItemKey(item) {
  return `${item.provider}::${item.image}`;
}

function clearStockCache() {
  state.stockOpen = false;
  state.stockQ = '';
  state.stockProviders = ['pexels', 'unsplash'];
  state.stockResults = [];
  state.stockQid = null;
  state.stockImportedKeys = [];
  state.stockPreview = null;
}

const $ = (sel) => document.querySelector(sel);

function imgUrl(filePath) {
  if (!filePath) return '';
  return `/uploads/${filePath}`;
}

function thumbSrc(img) {
  return img.thumb_url || img.preview_url || img.url || imgUrl(img.file_path);
}

function previewSrc(img) {
  return img.preview_url || img.url || imgUrl(img.file_path);
}

function originalSrc(img) {
  return img.url || imgUrl(img.file_path);
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function tierLabel(tier) {
  if (tier === 'light') return '轻度';
  if (tier === 'medium') return '中度';
  if (tier === 'heavy') return '重度';
  return '';
}


async function resignDetailUrlsOnce() {
  const qid = state.selectedQid;
  if (!qid || state.urlResignTriedQid === qid) return false;
  state.urlResignTriedQid = qid;
  try {
    await selectDetail(qid, { keepFocus: true, softReload: true });
    return true;
  } catch {
    return false;
  }
}

function bindBrokenMedia(imgEl, { label, asShot = false } = {}) {
  if (!imgEl) return;
  imgEl.addEventListener(
    'error',
    async () => {
      const qid = state.selectedQid;
      if (qid && state.urlResignTriedQid !== qid) {
        const ok = await resignDetailUrlsOnce();
        if (ok) return;
      }
      const wrap = imgEl.parentElement;
      if (!wrap || !imgEl.isConnected) return;
      imgEl.remove();
      const p = document.createElement(asShot ? 'span' : 'p');
      p.className = asShot ? 'shot__broken' : 'review__empty';
      p.textContent = label || '预览不可用';
      wrap.appendChild(p);
      if (!asShot) wrap.classList.add('review__frame--failed');
    },
    { once: true },
  );
}

function toast(message, isError = false) {
  const el = $('#toast');
  el.hidden = false;
  el.textContent = message;
  el.classList.toggle('toast--error', isError);
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    el.hidden = true;
  }, 2600);
}

async function fetchJson(url, opts) {
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.error?.message || data.message || res.statusText;
    throw new Error(msg || `HTTP ${res.status}`);
  }
  return data;
}

async function loadHealth() {
  const el = $('#health');
  try {
    const data = await fetchJson('/api/health');
    const mysql = data.mysql?.ok ? 'MySQL 正常' : `MySQL 异常${data.mysql?.error ? `: ${data.mysql.error}` : ''}`;
    const oss =
      data.oss?.status === 'ok'
        ? 'OSS 正常'
        : data.oss?.status === 'unconfigured'
          ? 'OSS 未配置'
          : `OSS 异常: ${data.oss?.message || 'unknown'}`;
    const warn = !data.mysql?.ok || data.oss?.status === 'error';
    el.textContent = `${mysql} · ${oss}`;
    el.classList.toggle('chrome__health--warn', warn);
  } catch (err) {
    el.textContent = `健康检查失败: ${err.message}`;
    el.classList.add('chrome__health--warn');
  }
}

function renderListItems(items) {
  state.items = items;
  const list = $('#list');
  if (!items.length) {
    list.innerHTML = '<p class="list-status">无匹配景点 — 试试清空筛选或换关键词</p>';
    state.focusIndex = -1;
    return;
  }
  list.innerHTML = '';
  items.forEach((item, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className =
      'rail__row' +
      (item.wikidata_qid === state.selectedQid ? ' rail__row--active' : '') +
      (index === state.focusIndex ? ' rail__row--focus' : '');
    btn.role = 'option';
    btn.dataset.qid = item.wikidata_qid;
    btn.dataset.index = String(index);
    const pending = Number(item.pending_count) > 0;
    const tier = tierLabel(item.catalog_tier);
    btn.innerHTML = `
      <span class="rail__names">
        <span class="rail__zh">${escapeHtml(item.name_zh || '—')}</span>
        <span class="rail__en">${escapeHtml(item.name_en || item.countries_zh || '')}</span>
      </span>
      <span class="rail__badges">
        ${tier ? '<span class="badge badge--tier">' + escapeHtml(tier) + '</span>' : ''}
        ${pending ? '<span class="badge badge--pending">待审 ' + (Number(item.pending_count) || 0) + '</span>' : ''}
        <span class="badge badge--count">${Number(item.confirmed_count) || 0}</span>
      </span>
    `;
    btn.addEventListener('click', () => {
      state.focusIndex = index;
      selectDetail(item.wikidata_qid);
    });
    list.appendChild(btn);
  });
  if (state.focusIndex < 0 && items.length) state.focusIndex = 0;
  syncFocusClass();
}

function syncFocusClass() {
  document.querySelectorAll('.rail__row').forEach((row) => {
    const idx = Number(row.dataset.index);
    row.classList.toggle('rail__row--focus', idx === state.focusIndex);
    row.classList.toggle('rail__row--active', row.dataset.qid === state.selectedQid);
  });
  const focused = document.querySelector('.rail__row--focus');
  if (focused) focused.scrollIntoView({ block: 'nearest' });
}

function updateProgress() {
  const el = $('#progress');
  if (!el) return;
  const annotated = Number(state.stats.annotated) || 0;
  const attractions = Number(state.stats.attractions) || 0;
  el.textContent = `已标注 ${annotated}/${attractions}`;
}

function updatePager() {
  const totalPages = Number(state.totalPages) || 0;
  const page = Number(state.page) || 1;
  $('#page-info').textContent = `第 ${page} / ${totalPages} 页 · ${Number(state.total) || 0} 条`;
  $('#prev-page').disabled = page <= 1 || totalPages === 0;
  $('#next-page').disabled = totalPages === 0 || page >= totalPages;
  const jump = $('#page-jump');
  if (jump) {
    jump.value = String(page);
    jump.max = String(Math.max(1, totalPages));
  }
}

function renderContinentOptions() {
  const el = $('#continent');
  if (!el) return;
  const current = state.continent;
  const opts = ['<option value="">大洲·全部</option>'];
  for (const c of state.geoContinents) {
    const label = c.count > 0 ? `${c.name} (${c.count})` : c.name;
    opts.push(
      `<option value="${escapeHtml(c.id)}"${c.id === current ? ' selected' : ''}>${escapeHtml(label)}</option>`,
    );
  }
  el.innerHTML = opts.join('');
}

function renderCountryOptions() {
  const el = $('#country');
  if (!el) return;
  const current = state.country;
  const opts = ['<option value="">国家·全部</option>'];
  for (const c of state.geoCountries) {
    const label = `${c.name} (${c.count})`;
    opts.push(
      `<option value="${escapeHtml(c.name)}"${c.name === current ? ' selected' : ''}>${escapeHtml(label)}</option>`,
    );
  }
  el.innerHTML = opts.join('');
  if (current && !state.geoCountries.some((c) => c.name === current)) {
    state.country = '';
    el.value = '';
  }
}

async function loadGeoFacets() {
  const params = new URLSearchParams();
  if (state.continent) params.set('continent', state.continent);
  if (state.tier) params.set('tier', state.tier);
  const qs = params.toString();
  const data = await fetchJson(`/api/geo/facets${qs ? `?${qs}` : ''}`);
  if (!state.geoContinents.length) {
    state.geoContinents = data.continents || [];
    renderContinentOptions();
  }
  state.geoCountries = data.countries || [];
  renderCountryOptions();
  if (!state.continent) {
    state.createCountries = data.countries || [];
    renderCreateCountryOptions();
  }
}

function renderCreateCountryOptions() {
  const el = $('#create-country');
  if (!el) return;
  const current = el.value;
  const opts = ['<option value="">请选择国家</option>'];
  const names = [...state.createCountries]
    .map((c) => c.name)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'zh'));
  for (const name of names) {
    opts.push(
      `<option value="${escapeHtml(name)}"${name === current ? ' selected' : ''}>${escapeHtml(name)}</option>`,
    );
  }
  el.innerHTML = opts.join('');
}

function syncCreateUnescoVisibility() {
  const heritage = $('#create-heritage');
  const field = $('#create-unesco-field');
  if (!heritage || !field) return;
  const on = heritage.value === 'true';
  field.hidden = !on;
  if (!on) {
    const input = field.querySelector('input[name="unesco_id"]');
    if (input) input.value = '';
  }
}

async function loadList(page = state.page) {
  state.page = page;
  const params = new URLSearchParams({
    filter: state.filter,
    page: String(state.page),
    pageSize: String(PAGE_SIZE),
  });
  if (state.q) params.set('q', state.q);
  if (state.continent) params.set('continent', state.continent);
  if (state.country) params.set('country', state.country);
  if (state.tier) params.set('tier', state.tier);

  const list = $('#list');
  list.innerHTML = '<p class="list-status">加载中…</p>';

  try {
    const data = await fetchJson(`/api/attractions?${params}`);
    const items = data.items || [];
    state.total = Number(data.total) || 0;
    state.totalPages = Number(data.totalPages) || 0;
    state.stats = data.stats || { attractions: 0, annotated: 0 };
    if (state.focusIndex >= items.length) state.focusIndex = items.length ? items.length - 1 : -1;
    renderListItems(items);
    updatePager();
    updateProgress();
  } catch (err) {
    list.innerHTML = `<p class="list-status">列表失败: ${escapeHtml(err.message)}</p>`;
    state.total = 0;
    state.totalPages = 0;
    updatePager();
  }
}

function caption(img) {
  const size =
    img.width != null && img.height != null ? `${img.width}×${img.height}` : null;
  const attribution =
    img.attribution_required == null
      ? null
      : img.attribution_required
        ? '需署名'
        : '无需署名';
  return [
    img.source_platform,
    img.author,
    img.license,
    size,
    img.commercial_ok ? '可商用' : '不可商用',
    attribution,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** 与 stockImport 入库约定一致的图库预览许可文案（尚未写库，仅展示）。 */
function stockLicensePreview(item) {
  const provider = item?.provider === 'pexels' ? 'pexels' : 'unsplash';
  return [
    provider,
    item?.author || '—',
    provider === 'pexels' ? 'Pexels License' : 'Unsplash License',
    '可商用',
    provider === 'unsplash' ? '需署名' : '无需署名',
  ].join(' · ');
}

function currentPending() {
  return state.pending[state.pendingIndex] || null;
}

function currentConfirmed() {
  return state.confirmed[state.confirmedIndex] || null;
}

function currentHeroImage() {
  if (state.heroMode === 'confirmed') return currentConfirmed();
  return currentPending();
}

function syncShotActive() {
  const stockPreviewing = Boolean(state.stockPreview);
  document.querySelectorAll('.pending-list .shot').forEach((el, j) => {
    el.classList.toggle(
      'shot--active',
      !stockPreviewing && state.heroMode === 'pending' && j === state.pendingIndex,
    );
  });
  document.querySelectorAll('.confirmed-list .shot').forEach((el, j) => {
    el.classList.toggle(
      'shot--active',
      !stockPreviewing && state.heroMode === 'confirmed' && j === state.confirmedIndex,
    );
  });
}

function exitStockPreview({ grid, previewHost } = {}) {
  if (!state.stockPreview) return;
  state.stockPreview = null;
  if (grid && previewHost) {
    renderStockResults(grid, state.selectedQid, state.stockResults, previewHost);
    renderStockPreview(previewHost, state.selectedQid, grid);
  } else {
    const host = document.querySelector('.stock-preview');
    const resultsGrid = document.querySelector('.stock-results');
    if (host && resultsGrid && state.selectedQid) {
      renderStockResults(resultsGrid, state.selectedQid, state.stockResults, host);
      renderStockPreview(host, state.selectedQid, resultsGrid);
    }
  }
  paintHero($('#review-hero'));
  syncShotActive();
}

function renderDetail(data) {
  const a = data.attraction;
  const images = data.images || [];
  const confirmed = images.filter((i) => i.status === 'confirmed');
  const pending = images.filter((i) => i.status === 'pending');
  state.detail = data;
  state.pending = pending;
  state.confirmed = confirmed;
  if (state.pendingIndex >= pending.length) state.pendingIndex = Math.max(0, pending.length - 1);
  if (state.confirmedIndex >= confirmed.length) {
    state.confirmedIndex = Math.max(0, confirmed.length - 1);
  }
  if (state.heroMode === 'confirmed' && !confirmed.length) state.heroMode = 'pending';
  if (state.heroMode === 'pending' && !pending.length && confirmed.length) {
    state.heroMode = 'confirmed';
    state.confirmedIndex = 0;
  }
  // 图库大图只在点击卡片时进入主审区；详情重建/刷新不自动带回预览
  state.stockPreview = null;

  const detail = $('#detail');
  detail.innerHTML = '';
  detail.className = 'stage';

  const body = document.createElement('div');
  body.className = 'stage__body';

  const aliases = Array.isArray(data.aliases) ? data.aliases : [];
  const aliasStrip = aliases.length
    ? `<p class="alias-strip" title="${escapeHtml(aliases.map((x) => x.alias).join(' · '))}">
        <span class="alias-strip__label">别名</span>
        ${aliases.map((x) => `<span>${escapeHtml(x.alias)}</span>`).join('<span class="alias-strip__sep">·</span>')}
      </p>`
    : '';

  const head = document.createElement('header');
  head.className = 'stage__head';
  head.innerHTML = `
    <h2 class="stage__title">${escapeHtml(a.name_zh || '—')}</h2>
    <p class="stage__sub">${escapeHtml(a.name_en || '')} · ${escapeHtml(a.wikidata_qid || '')}</p>
    <p class="meta-strip">
      <span><strong>${escapeHtml(a.countries_zh || '—')}</strong></span>
      <span>${escapeHtml(a.type_zh || '—')}</span>
      <span>分 ${a.tour_score != null ? escapeHtml(a.tour_score) : '—'}</span>
      <span>级别 ${escapeHtml(tierLabel(a.catalog_tier) || '—')}</span>
      <span>${a.lat != null && a.lon != null ? `${a.lat}, ${a.lon}` : '—'}</span>
      <span>${a.is_world_heritage ? '世界遗产' : '非遗产'}${a.unesco_id ? ' · ' + escapeHtml(a.unesco_id) : ''}</span>
      <span>待审 ${pending.length} · 已确认 ${confirmed.length}</span>
    </p>
    ${aliasStrip}
  `;
  body.appendChild(head);

  const review = document.createElement('div');
  review.className = 'review';

  const hero = document.createElement('div');
  hero.className = 'review__hero';
  hero.id = 'review-hero';
  body.appendChild(review);
  review.appendChild(hero);
  paintHero(hero);

  const side = document.createElement('div');
  side.className = 'review__side';

  side.appendChild(
    buildSideFold({
      title: '待审队列',
      count: pending.length,
      listClass: 'pending-list',
      emptyText: '暂无待审',
      openKey: 'sidePendingOpen',
      defaultOpen: pending.length > 0,
      items: pending,
      mode: 'pending',
      qid: a.wikidata_qid,
    }),
  );

  side.appendChild(
    buildSideFold({
      title: '已确认',
      count: confirmed.length,
      listClass: 'confirmed-list',
      emptyText: '暂无已确认图',
      openKey: 'sideConfirmedOpen',
      defaultOpen: confirmed.length > 0,
      items: confirmed,
      mode: 'confirmed',
      qid: a.wikidata_qid,
    }),
  );

  side.appendChild(ingestPanel(a));
  review.appendChild(side);

  detail.appendChild(body);
}

function buildSideFold({
  title,
  count,
  listClass,
  emptyText,
  openKey,
  defaultOpen,
  items,
  mode,
  qid,
}) {
  const fold = document.createElement('details');
  fold.className = 'side-fold';
  const isOpen = state[openKey] == null ? defaultOpen : Boolean(state[openKey]);
  fold.open = isOpen;

  const summary = document.createElement('summary');
  summary.textContent = `${title} · ${count}`;
  fold.appendChild(summary);

  fold.addEventListener('toggle', () => {
    state[openKey] = fold.open;
  });

  const list = document.createElement('div');
  list.className = listClass;
  if (!items.length) {
    list.innerHTML = `<p class="list-status">${escapeHtml(emptyText)}</p>`;
  } else {
    items.forEach((img, i) => {
      const activeIndex = mode === 'confirmed' ? state.confirmedIndex : state.pendingIndex;
      const shot = document.createElement('button');
      shot.type = 'button';
      shot.className =
        'shot' +
        (state.heroMode === mode && i === activeIndex && !state.stockPreview
          ? ' shot--active'
          : '');
      shot.innerHTML = `
        <img src="${escapeHtml(thumbSrc(img))}" alt="" loading="lazy" />
        <p class="shot__cap">${escapeHtml(caption(img))}</p>
      `;
      bindBrokenMedia(shot.querySelector('img'), { label: '无预览', asShot: true });
      shot.addEventListener('click', () => {
        state.stockPreview = null;
        state.heroMode = mode;
        if (mode === 'confirmed') state.confirmedIndex = i;
        else state.pendingIndex = i;
        const host = document.querySelector('.stock-preview');
        const resultsGrid = document.querySelector('.stock-results');
        if (host && resultsGrid) {
          renderStockResults(resultsGrid, qid, state.stockResults, host);
          renderStockPreview(host, qid, resultsGrid);
        }
        paintHero($('#review-hero'));
        syncShotActive();
      });
      list.appendChild(shot);
    });
  }
  fold.appendChild(list);
  return fold;
}

function ingestPanel(attraction) {
  const wrap = document.createElement('div');
  wrap.className = 'ingest';

  const label = document.createElement('p');
  label.className = 'section-label';
  label.textContent = '添加图片';
  wrap.appendChild(label);
  wrap.appendChild(uploadForm(attraction.wikidata_qid));
  wrap.appendChild(stockFetchPanel(attraction));
  return wrap;
}

function stockFetchPanel(attraction) {
  const qid = attraction.wikidata_qid;
  const wrap = document.createElement('details');
  wrap.className = 'stock-panel';
  wrap.innerHTML = `<summary>拉取图库</summary>`;

  const cachedForQid = state.stockQid === qid;
  const defaultQ = cachedForQid && state.stockQ
    ? state.stockQ
    : (attraction.name_en || attraction.name_zh || '').trim();
  const providers = cachedForQid && state.stockProviders.length
    ? state.stockProviders
    : ['pexels', 'unsplash'];

  if (cachedForQid && state.stockOpen) wrap.open = true;

  const body = document.createElement('div');
  body.innerHTML = `
    <div class="stock-panel__tools">
      <input type="search" class="input stock-q" value="${escapeHtml(defaultQ)}" placeholder="检索关键词" />
      <button type="button" class="btn btn--primary stock-search-btn">搜索</button>
    </div>
    <div class="stock-panel__providers">
      <label><input type="checkbox" class="stock-pexels"${providers.includes('pexels') ? ' checked' : ''} /> Pexels</label>
      <label><input type="checkbox" class="stock-unsplash"${providers.includes('unsplash') ? ' checked' : ''} /> Unsplash</label>
    </div>
    <div class="stock-grid"></div>
    <div class="stock-preview" hidden></div>
  `;
  wrap.appendChild(body);

  const grid = body.querySelector('.stock-grid');
  const previewHost = body.querySelector('.stock-preview');

  const syncProvidersFromUi = () => {
    const next = [];
    if (body.querySelector('.stock-pexels').checked) next.push('pexels');
    if (body.querySelector('.stock-unsplash').checked) next.push('unsplash');
    state.stockProviders = next;
    state.stockQid = qid;
  };

  wrap.addEventListener('toggle', () => {
    if (state.stockQid && state.stockQid !== qid) return;
    state.stockOpen = wrap.open;
    state.stockQid = qid;
    state.stockQ = body.querySelector('.stock-q').value.trim();
    syncProvidersFromUi();
  });

  body.querySelector('.stock-q').addEventListener('input', () => {
    state.stockQ = body.querySelector('.stock-q').value.trim();
    state.stockQid = qid;
  });
  body.querySelector('.stock-pexels').addEventListener('change', syncProvidersFromUi);
  body.querySelector('.stock-unsplash').addEventListener('change', syncProvidersFromUi);

  const paintStock = () => {
    renderStockResults(grid, qid, state.stockResults, previewHost);
    renderStockPreview(previewHost, qid, grid);
  };

  const runSearch = async () => {
    const q = body.querySelector('.stock-q').value.trim();
    if (!q) {
      toast('请填写检索关键词', true);
      return;
    }
    syncProvidersFromUi();
    if (!state.stockProviders.length) {
      toast('请至少选择一个图源', true);
      return;
    }
    grid.innerHTML = '<p class="list-status">检索中…</p>';
    previewHost.hidden = true;
    previewHost.innerHTML = '';
    try {
      const data = await fetchJson(
        `/api/stock/search?q=${encodeURIComponent(q)}&providers=${encodeURIComponent(state.stockProviders.join(','))}`,
      );
      state.stockQ = q;
      state.stockQid = qid;
      state.stockOpen = true;
      state.stockResults = data.results || [];
      state.stockImportedKeys = [];
      state.stockPreview = null;
      paintHero($('#review-hero'));
      syncShotActive();
      wrap.open = true;
      paintStock();
    } catch (err) {
      grid.innerHTML = `<p class="list-status">检索失败: ${escapeHtml(err.message)}</p>`;
    }
  };

  body.querySelector('.stock-search-btn').addEventListener('click', runSearch);
  body.querySelector('.stock-q').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runSearch();
    }
  });

  if (cachedForQid && state.stockResults.length) {
    paintStock();
  }

  return wrap;
}

function renderStockResults(grid, qid, results, previewHost) {
  grid.innerHTML = '';
  if (!results.length) {
    grid.innerHTML = '<p class="list-status">无结果</p>';
    return;
  }
  const activeKey = state.stockPreview ? stockItemKey(state.stockPreview) : '';
  for (const item of results) {
    const key = stockItemKey(item);
    const imported = state.stockImportedKeys.includes(key);
    const active = key === activeKey;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className =
      'stock-card' +
      (imported ? ' stock-card--imported' : '') +
      (active ? ' stock-card--active' : '');
    btn.innerHTML = `
      <img src="${escapeHtml(item.thumbnail || item.image)}" alt="" loading="lazy" />
      <p class="stock-card__meta">${escapeHtml(item.provider)} · ${escapeHtml(item.author || '')}${imported ? ' · 已入待审' : ''}</p>
    `;
    btn.addEventListener('click', () => {
      state.stockPreview = item;
      renderStockResults(grid, qid, results, previewHost);
      renderStockPreview(previewHost, qid, grid);
      paintHero($('#review-hero'));
      syncShotActive();
    });
    grid.appendChild(btn);
  }
}

function renderStockPreview(host, qid, grid) {
  if (!host) return;
  const item = state.stockPreview;
  if (!item) {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }

  const key = stockItemKey(item);
  const imported = state.stockImportedKeys.includes(key);
  host.hidden = false;
  host.innerHTML = '';

  const meta = document.createElement('p');
  meta.className = 'stock-preview__meta';
  meta.textContent = `预览在主审区 · ${stockLicensePreview(item)}${imported ? ' · 已入待审' : ''}`;
  host.appendChild(meta);

  const actions = document.createElement('div');
  actions.className = 'stock-preview__actions';

  if (!imported) {
    const joinBtn = document.createElement('button');
    joinBtn.type = 'button';
    joinBtn.className = 'btn btn--primary';
    joinBtn.textContent = '加入待审';
    joinBtn.addEventListener('click', () => importStock(qid, item, { grid, previewHost: host }));
    actions.appendChild(joinBtn);
  } else {
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'btn btn--secondary';
    done.textContent = '已入待审';
    done.disabled = true;
    actions.appendChild(done);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn--secondary';
  closeBtn.textContent = '关闭预览';
  closeBtn.addEventListener('click', () => {
    exitStockPreview({ grid, previewHost: host });
  });
  actions.appendChild(closeBtn);
  host.appendChild(actions);
}

async function importStock(qid, item, ui = {}) {
  const key = stockItemKey(item);
  try {
    await fetchJson(`/api/attractions/${encodeURIComponent(qid)}/images/from-stock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: item.provider,
        imageUrl: item.image,
        pageUrl: item.pageUrl,
        author: item.author,
        authorUrl: item.authorUrl,
        downloadLocation: item.downloadLocation,
      }),
    });
    if (!state.stockImportedKeys.includes(key)) state.stockImportedKeys.push(key);
    state.stockOpen = true;
    state.stockQid = qid;
    state.stockPreview = null;
    toast(`已从 ${item.provider} 拉入待审`);
    await refreshAfterMutation(qid);
  } catch (err) {
    toast(`拉取失败: ${err.message}`, true);
  }
}

function paintStockHero(hero, item) {
  hero.innerHTML = '';
  const frame = document.createElement('div');
  frame.className = 'review__frame';
  frame.innerHTML = `<img src="${escapeHtml(item.image)}" alt="图库预览" />`;
  hero.appendChild(frame);

  const key = stockItemKey(item);
  const imported = state.stockImportedKeys.includes(key);
  const bar = document.createElement('div');
  bar.className = 'review__bar';
  const pageLink = item.pageUrl
    ? ` · <a href="${escapeHtml(item.pageUrl)}" target="_blank" rel="noopener">来源页</a>`
    : '';
  bar.innerHTML = `<p class="review__cap"><strong>图库预览</strong> · ${escapeHtml(stockLicensePreview(item))}${imported ? ' · 已入待审' : ''}${pageLink}</p>`;

  const qid = state.selectedQid;
  if (!imported && qid) {
    const joinBtn = document.createElement('button');
    joinBtn.type = 'button';
    joinBtn.className = 'btn btn--primary';
    joinBtn.textContent = '加入待审 (a)';
    joinBtn.addEventListener('click', () => {
      const host = document.querySelector('.stock-preview');
      const grid = document.querySelector('.stock-results');
      importStock(qid, item, { grid, previewHost: host });
    });
    bar.appendChild(joinBtn);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn--secondary';
  closeBtn.textContent = '关闭预览 (Esc)';
  closeBtn.addEventListener('click', () => exitStockPreview());
  bar.appendChild(closeBtn);

  hero.appendChild(bar);
}

function paintHero(hero) {
  if (!hero) return;
  if (state.stockPreview) {
    paintStockHero(hero, state.stockPreview);
    return;
  }

  const img = currentHeroImage();
  const isConfirmed = state.heroMode === 'confirmed';
  hero.innerHTML = '';
  const frame = document.createElement('div');
  frame.className = 'review__frame';
  if (!img) {
    frame.innerHTML = isConfirmed
      ? '<p class="review__empty">暂无已确认图片</p>'
      : '<p class="review__empty">没有待审图片 — 可点右侧已确认缩略图，或从右侧上传 / 拉取图库</p>';
    hero.appendChild(frame);
    return;
  }
  frame.innerHTML = `<img src="${escapeHtml(previewSrc(img))}" alt="${isConfirmed ? '已确认预览' : '待审预览'}" />`;
  bindBrokenMedia(frame.querySelector('img'), {
    label: isConfirmed ? '已确认预览不可用（检查 OSS）' : '待审预览不可用（检查 OSS）',
  });
  hero.appendChild(frame);

  const bar = document.createElement('div');
  bar.className = 'review__bar';
  const modeLabel = isConfirmed ? '已确认' : '待审';
  const original = originalSrc(img);
  bar.innerHTML = `<p class="review__cap"><strong>${modeLabel}</strong> · ${escapeHtml(caption(img))}${img.source_url ? ' · ' + escapeHtml(img.source_url) : ''} · <a href="${escapeHtml(original)}" target="_blank" rel="noopener">原图</a></p>`;

  const list = isConfirmed ? state.confirmed : state.pending;
  const index = isConfirmed ? state.confirmedIndex : state.pendingIndex;

  const nav = document.createElement('div');
  nav.className = 'review__nav';
  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'btn btn--secondary';
  prev.textContent = '上一张 ([)';
  prev.disabled = index <= 0;
  prev.addEventListener('click', () => shiftHero(-1));
  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'btn btn--secondary';
  next.textContent = '下一张 (])';
  next.disabled = index >= list.length - 1;
  next.addEventListener('click', () => shiftHero(1));
  nav.append(prev, next);
  bar.appendChild(nav);

  if (!isConfirmed) {
    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'btn btn--primary';
    confirmBtn.textContent = '确认 (c)';
    confirmBtn.addEventListener('click', () => confirmImage(img.id));

    const rejectBtn = document.createElement('button');
    rejectBtn.type = 'button';
    rejectBtn.className = 'btn btn--secondary';
    rejectBtn.textContent = '拒绝 (r)';
    rejectBtn.addEventListener('click', () => rejectImage(img.id));
    bar.append(confirmBtn, rejectBtn);
  }

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'btn btn--secondary';
  deleteBtn.textContent = '删除 (d)';
  deleteBtn.addEventListener('click', () => deleteHeroImage(img.id));
  bar.appendChild(deleteBtn);

  hero.appendChild(bar);
}

function shiftHero(delta) {
  if (state.stockPreview) exitStockPreview();
  if (state.heroMode === 'confirmed') {
    const next = state.confirmedIndex + delta;
    if (next < 0 || next >= state.confirmed.length) return;
    state.confirmedIndex = next;
  } else {
    const next = state.pendingIndex + delta;
    if (next < 0 || next >= state.pending.length) return;
    state.pendingIndex = next;
  }
  paintHero($('#review-hero'));
  syncShotActive();
}

function shiftPending(delta) {
  if (state.heroMode !== 'pending') return;
  shiftHero(delta);
}

function uploadForm(qid) {
  const wrap = document.createElement('details');
  wrap.className = 'upload';
  wrap.innerHTML = `<summary>上传新图</summary>`;
  const form = document.createElement('form');
  form.className = 'upload__form';
  form.innerHTML = `
    <label class="field">
      <span class="field__label">文件</span>
      <input type="file" name="file" accept="image/jpeg,image/png,image/webp" class="input" required />
    </label>
    <div class="upload__row">
      <label class="field">
        <span class="field__label">来源平台</span>
        <input type="text" name="source_platform" class="input" required />
      </label>
      <label class="field">
        <span class="field__label">作者</span>
        <input type="text" name="author" class="input" required />
      </label>
    </div>
    <div class="upload__row">
      <label class="field">
        <span class="field__label">许可</span>
        <input type="text" name="license" class="input" required />
      </label>
      <label class="field">
        <span class="field__label">来源 URL</span>
        <input type="url" name="source_url" class="input" />
      </label>
    </div>
    <div class="upload__row">
      <label class="field">
        <span class="field__label">可商用</span>
        <select name="commercial_ok" class="input" required>
          <option value="">请选择</option>
          <option value="true">是</option>
          <option value="false">否</option>
        </select>
      </label>
      <label class="field">
        <span class="field__label">需署名</span>
        <select name="attribution_required" class="input">
          <option value="false">否</option>
          <option value="true">是</option>
        </select>
      </label>
    </div>
    <label class="field">
      <span class="field__label">备注</span>
      <textarea name="notes" class="input" rows="2"></textarea>
    </label>
    <button type="submit" class="btn btn--primary">提交上传</button>
  `;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    handleUpload(form, qid);
  });
  wrap.appendChild(form);
  return wrap;
}

function validateUpload(form) {
  const file = form.elements.file.files[0];
  const source_platform = form.elements.source_platform.value.trim();
  const author = form.elements.author.value.trim();
  const license = form.elements.license.value.trim();
  const commercial_ok = form.elements.commercial_ok.value;
  if (!file) {
    toast('请选择图片文件', true);
    return false;
  }
  if (!source_platform || !author || !license) {
    toast('请填写来源平台、作者与许可', true);
    return false;
  }
  if (!commercial_ok) {
    toast('请选择是否可商用', true);
    return false;
  }
  return true;
}

async function handleUpload(form, qid) {
  if (!validateUpload(form)) return;
  const fd = new FormData();
  fd.append('file', form.elements.file.files[0]);
  fd.append('source_platform', form.elements.source_platform.value.trim());
  fd.append('author', form.elements.author.value.trim());
  fd.append('license', form.elements.license.value.trim());
  fd.append('commercial_ok', form.elements.commercial_ok.value);
  fd.append('attribution_required', form.elements.attribution_required.value);
  const notes = form.elements.notes.value.trim();
  if (notes) fd.append('notes', notes);
  const sourceUrl = form.elements.source_url.value.trim();
  if (sourceUrl) fd.append('source_url', sourceUrl);

  try {
    await fetchJson(`/api/attractions/${encodeURIComponent(qid)}/images`, {
      method: 'POST',
      body: fd,
    });
    form.reset();
    toast('已上传，进入待审');
    await refreshAfterMutation(qid);
  } catch (err) {
    toast(`上传失败: ${err.message}`, true);
  }
}

async function confirmImage(id) {
  try {
    await fetchJson(`/api/images/${id}/confirm`, { method: 'POST' });
    toast('已确认');
    await refreshAfterMutation(state.selectedQid);
  } catch (err) {
    toast(`确认失败: ${err.message}`, true);
  }
}

async function rejectImage(id) {
  try {
    await fetchJson(`/api/images/${id}/reject`, { method: 'POST' });
    toast('已拒绝');
    await refreshAfterMutation(state.selectedQid);
  } catch (err) {
    toast(`拒绝失败: ${err.message}`, true);
  }
}

async function deleteHeroImage(id) {
  if (!window.confirm('确定删除这张图片？此操作不可恢复。')) return;
  try {
    await fetchJson(`/api/images/${id}`, { method: 'DELETE' });
    toast('已删除');
    await refreshAfterMutation(state.selectedQid);
  } catch (err) {
    toast(`删除失败: ${err.message}`, true);
  }
}

async function refreshAfterMutation(qid) {
  await loadList(state.page);
  if (qid) await selectDetail(qid, { keepFocus: true });
}

async function selectDetail(qid, opts = {}) {
  if (state.stockQid && state.stockQid !== qid) {
    clearStockCache();
  }
  if (!opts.softReload || state.selectedQid !== qid) {
    state.urlResignTriedQid = null;
  }
  state.selectedQid = qid;
  if (!opts.keepFocus) {
    const idx = state.items.findIndex((i) => i.wikidata_qid === qid);
    if (idx >= 0) state.focusIndex = idx;
  }
  syncFocusClass();
  const detail = $('#detail');
  if (!opts.softReload) {
    detail.innerHTML = '<div class="stage__empty"><p>加载详情…</p></div>';
  }

  try {
    const data = await fetchJson(`/api/attractions/${encodeURIComponent(qid)}`);
    if (!opts.keepFocus) {
      state.pendingIndex = 0;
      state.confirmedIndex = 0;
      state.heroMode = 'pending';
      state.sidePendingOpen = null;
      state.sideConfirmedOpen = null;
    }
    renderDetail(data);
  } catch (err) {
    detail.innerHTML = `<div class="stage__empty"><p>详情失败: ${escapeHtml(err.message)}</p></div>`;
  }
}

function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function bindKeys() {
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !isTypingTarget(e.target)) {
      e.preventDefault();
      $('#search').focus();
      $('#search').select();
      return;
    }
    if (isTypingTarget(e.target)) return;

    if (e.key === 'j' || e.key === 'ArrowDown') {
      e.preventDefault();
      if (!state.items.length) return;
      state.focusIndex = Math.min(state.items.length - 1, Math.max(0, state.focusIndex) + 1);
      syncFocusClass();
      return;
    }
    if (e.key === 'k' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!state.items.length) return;
      state.focusIndex = Math.max(0, (state.focusIndex < 0 ? 0 : state.focusIndex) - 1);
      syncFocusClass();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const item = state.items[state.focusIndex];
      if (item) selectDetail(item.wikidata_qid);
      return;
    }
    if ((e.key === 'c' || e.key === 'C') && !state.stockPreview && state.heroMode === 'pending') {
      const img = currentPending();
      if (img) {
        e.preventDefault();
        confirmImage(img.id);
      }
      return;
    }
    if ((e.key === 'r' || e.key === 'R') && !state.stockPreview && state.heroMode === 'pending') {
      const img = currentPending();
      if (img) {
        e.preventDefault();
        rejectImage(img.id);
      }
      return;
    }
    if (e.key === 'Escape' && state.stockPreview) {
      e.preventDefault();
      exitStockPreview();
      return;
    }
    if ((e.key === 'a' || e.key === 'A') && state.stockPreview) {
      const item = state.stockPreview;
      const key = stockItemKey(item);
      const qid = state.selectedQid;
      if (qid && !state.stockImportedKeys.includes(key)) {
        e.preventDefault();
        const host = document.querySelector('.stock-preview');
        const grid = document.querySelector('.stock-results');
        importStock(qid, item, { grid, previewHost: host });
      }
      return;
    }
    if ((e.key === 'd' || e.key === 'D') && !state.stockPreview) {
      const img = currentHeroImage();
      if (img) {
        e.preventDefault();
        deleteHeroImage(img.id);
      }
      return;
    }
    if (e.key === '[' ) {
      e.preventDefault();
      shiftHero(-1);
      return;
    }
    if (e.key === ']' ) {
      e.preventDefault();
      shiftHero(1);
    }
  });
}

function bindEvents() {
  $('#search-btn').addEventListener('click', () => {
    state.q = $('#search').value.trim();
    state.filter = $('#filter').value;
    state.selectedQid = null;
    state.focusIndex = -1;
    state.detail = null;
    state.pending = [];
    clearStockCache();
    $('#detail').innerHTML =
      '<div class="stage__empty"><p>从左侧选景点开始审核</p><p class="stage__hint">待审图会放大显示；<kbd>c</kbd> 确认 · <kbd>r</kbd> 拒绝</p></div>';
    loadList(1);
  });

  $('#search').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('#search-btn').click();
  });

  $('#filter').addEventListener('change', () => {
    state.filter = $('#filter').value;
    loadList(1);
  });

  $('#tier')?.addEventListener('change', async () => {
    state.tier = $('#tier').value;
    state.page = 1;
    state.selectedQid = null;
    state.focusIndex = -1;
    try {
      await loadGeoFacets();
    } catch (err) {
      toast(`地理筛选加载失败: ${err.message}`, true);
    }
    loadList(1);
  });

  $('#continent')?.addEventListener('change', async () => {
    state.continent = $('#continent').value;
    state.country = '';
    state.focusIndex = 0;
    try {
      await loadGeoFacets();
    } catch (err) {
      toast(`地理筛选加载失败: ${err.message}`, true);
    }
    loadList(1);
  });

  $('#country')?.addEventListener('change', () => {
    state.country = $('#country').value;
    state.focusIndex = 0;
    loadList(1);
  });

  $('#prev-page').addEventListener('click', () => {
    if (state.page > 1) {
      state.focusIndex = 0;
      loadList(state.page - 1);
    }
  });

  $('#next-page').addEventListener('click', () => {
    if (state.totalPages && state.page < state.totalPages) {
      state.focusIndex = 0;
      loadList(state.page + 1);
    }
  });

  $('#jump-page')?.addEventListener('click', () => {
    const raw = Number($('#page-jump').value);
    if (!Number.isFinite(raw) || raw < 1) {
      toast('请输入有效页码', true);
      return;
    }
    const max = Math.max(1, Number(state.totalPages) || 1);
    const page = Math.min(max, Math.floor(raw));
    state.focusIndex = 0;
    loadList(page);
  });

  $('#page-jump')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('#jump-page')?.click();
  });

  const createPanel = $('#create-attraction');
  const createForm = $('#create-attraction-form');
  $('#create-attraction-btn')?.addEventListener('click', async () => {
    if (!createPanel) return;
    createPanel.open = !createPanel.open;
    if (createPanel.open) {
      if (!state.createCountries.length) {
        try {
          const data = await fetchJson('/api/geo/facets');
          state.createCountries = data.countries || [];
          renderCreateCountryOptions();
        } catch (err) {
          toast(`国家列表加载失败: ${err.message}`, true);
        }
      } else {
        renderCreateCountryOptions();
      }
      syncCreateUnescoVisibility();
      createForm?.querySelector('input[name="name_zh"]')?.focus();
    }
  });
  $('#create-attraction-cancel')?.addEventListener('click', () => {
    if (createPanel) createPanel.open = false;
    createForm?.reset();
    syncCreateUnescoVisibility();
  });
  $('#create-heritage')?.addEventListener('change', syncCreateUnescoVisibility);
  createForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    handleCreateAttraction(createForm, createPanel);
  });

  bindKeys();
}

async function handleCreateAttraction(form, panel) {
  const fd = new FormData(form);
  const name_zh = String(fd.get('name_zh') || '').trim();
  const name_en = String(fd.get('name_en') || '').trim();
  const countries_zh = String(fd.get('countries_zh') || '').trim();
  if (!name_zh && !name_en) {
    toast('请填写中文名或英文名', true);
    return;
  }
  if (!countries_zh) {
    toast('请填写国家', true);
    return;
  }

  const payload = {
    wikidata_qid: String(fd.get('wikidata_qid') || '').trim() || undefined,
    name_zh: name_zh || undefined,
    name_en: name_en || undefined,
    countries_zh,
    type_zh: String(fd.get('type_zh') || '').trim() || undefined,
    type_group: String(fd.get('type_group') || '').trim() || undefined,
    unesco_id: String(fd.get('unesco_id') || '').trim() || undefined,
    is_world_heritage: String(fd.get('is_world_heritage') || 'false'),
  };
  const lat = String(fd.get('lat') || '').trim();
  const lon = String(fd.get('lon') || '').trim();
  const tour_score = String(fd.get('tour_score') || '').trim();
  if (lat) payload.lat = Number(lat);
  if (lon) payload.lon = Number(lon);
  if (tour_score) payload.tour_score = Number(tour_score);

  try {
    const data = await fetchJson('/api/attractions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const qid = data.attraction?.wikidata_qid;
    toast(`已补录 ${data.attraction?.name_zh || data.attraction?.name_en || qid}`);
    form.reset();
    syncCreateUnescoVisibility();
    if (panel) panel.open = false;
    try {
      const data = await fetchJson('/api/geo/facets');
      state.createCountries = data.countries || [];
      renderCreateCountryOptions();
      await loadGeoFacets();
    } catch {
      /* facets refresh is best-effort */
    }
    state.q = '';
    $('#search').value = '';
    await loadList(1);
    if (qid) await selectDetail(qid);
  } catch (err) {
    toast(`补录失败: ${err.message}`, true);
  }
}

async function initApp() {
  bindEvents();
  await loadHealth();
  try {
    await loadGeoFacets();
  } catch (err) {
    toast(`地理筛选加载失败: ${err.message}`, true);
  }
  await loadList(1);
}

initApp();
