const PAGE_SIZE = 50;

const state = {
  page: 1,
  q: '',
  filter: 'all',
  selectedQid: null,
  items: [],
  focusIndex: -1,
  detail: null,
  pending: [],
  pendingIndex: 0,
};

const $ = (sel) => document.querySelector(sel);

function imgUrl(filePath) {
  if (!filePath) return '';
  return `/uploads/${filePath}`;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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
    list.innerHTML = '<p class="list-status">无匹配景点</p>';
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
    btn.innerHTML = `
      <span class="rail__names">
        <span class="rail__zh">${escapeHtml(item.name_zh || '—')}</span>
        <span class="rail__en">${escapeHtml(item.name_en || item.countries_zh || '')}</span>
      </span>
      <span class="rail__badges">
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

function updatePager(items) {
  $('#page-info').textContent = String(state.page);
  $('#prev-page').disabled = state.page <= 1;
  $('#next-page').disabled = items.length < PAGE_SIZE;
}

async function loadList(page = state.page) {
  state.page = page;
  const params = new URLSearchParams({
    filter: state.filter,
    page: String(state.page),
    pageSize: String(PAGE_SIZE),
  });
  if (state.q) params.set('q', state.q);

  const list = $('#list');
  list.innerHTML = '<p class="list-status">加载中…</p>';

  try {
    const data = await fetchJson(`/api/attractions?${params}`);
    const items = data.items || [];
    if (state.focusIndex >= items.length) state.focusIndex = items.length ? items.length - 1 : -1;
    renderListItems(items);
    updatePager(items);
  } catch (err) {
    list.innerHTML = `<p class="list-status">列表失败: ${escapeHtml(err.message)}</p>`;
    updatePager([]);
  }
}

function caption(img) {
  return [img.source_platform, img.author, img.license, img.commercial_ok ? '可商用' : '不可商用']
    .filter(Boolean)
    .join(' · ');
}

function currentPending() {
  return state.pending[state.pendingIndex] || null;
}

function renderDetail(data) {
  const a = data.attraction;
  const images = data.images || [];
  const confirmed = images.filter((i) => i.status === 'confirmed');
  const pending = images.filter((i) => i.status === 'pending');
  state.detail = data;
  state.pending = pending;
  if (state.pendingIndex >= pending.length) state.pendingIndex = Math.max(0, pending.length - 1);

  const detail = $('#detail');
  detail.innerHTML = '';
  detail.className = 'stage';

  const body = document.createElement('div');
  body.className = 'stage__body';

  const head = document.createElement('header');
  head.className = 'stage__head';
  head.innerHTML = `
    <h2 class="stage__title">${escapeHtml(a.name_zh || '—')}</h2>
    <p class="stage__sub">${escapeHtml(a.name_en || '')} · ${escapeHtml(a.wikidata_qid || '')}</p>
    <p class="meta-strip">
      <span><strong>${escapeHtml(a.countries_zh || '—')}</strong></span>
      <span>${escapeHtml(a.type_zh || '—')}</span>
      <span>分 ${a.tour_score != null ? escapeHtml(a.tour_score) : '—'}</span>
      <span>${a.lat != null && a.lon != null ? `${a.lat}, ${a.lon}` : '—'}</span>
      <span>${a.is_world_heritage ? '世界遗产' : '非遗产'}${a.unesco_id ? ' · ' + escapeHtml(a.unesco_id) : ''}</span>
      <span>待审 ${pending.length} · 已确认 ${confirmed.length}</span>
    </p>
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

  const pendingLabel = document.createElement('p');
  pendingLabel.className = 'section-label';
  pendingLabel.textContent = '待审队列';
  side.appendChild(pendingLabel);

  const pendingList = document.createElement('div');
  pendingList.className = 'pending-list';
  if (!pending.length) {
    pendingList.innerHTML = '<p class="list-status">暂无待审</p>';
  } else {
    pending.forEach((img, i) => {
      const shot = document.createElement('button');
      shot.type = 'button';
      shot.className = 'shot' + (i === state.pendingIndex ? ' shot--active' : '');
      shot.innerHTML = `
        <img src="${escapeHtml(imgUrl(img.file_path))}" alt="" loading="lazy" />
        <p class="shot__cap">${escapeHtml(caption(img))}</p>
      `;
      shot.addEventListener('click', () => {
        state.pendingIndex = i;
        paintHero($('#review-hero'));
        side.querySelectorAll('.shot').forEach((el, j) => {
          el.classList.toggle('shot--active', j === i);
        });
      });
      pendingList.appendChild(shot);
    });
  }
  side.appendChild(pendingList);

  const confirmedLabel = document.createElement('p');
  confirmedLabel.className = 'section-label';
  confirmedLabel.textContent = '已确认';
  side.appendChild(confirmedLabel);

  const confirmedList = document.createElement('div');
  confirmedList.className = 'confirmed-list';
  if (!confirmed.length) {
    confirmedList.innerHTML = '<p class="list-status">暂无</p>';
  } else {
    for (const img of confirmed) {
      const shot = document.createElement('div');
      shot.className = 'shot';
      shot.innerHTML = `
        <img src="${escapeHtml(imgUrl(img.file_path))}" alt="" loading="lazy" />
        <p class="shot__cap">${escapeHtml(caption(img))}</p>
      `;
      confirmedList.appendChild(shot);
    }
  }
  side.appendChild(confirmedList);

  side.appendChild(uploadForm(a.wikidata_qid));
  review.appendChild(side);

  detail.appendChild(body);
}

function paintHero(hero) {
  if (!hero) return;
  const img = currentPending();
  hero.innerHTML = '';
  const frame = document.createElement('div');
  frame.className = 'review__frame';
  if (!img) {
    frame.innerHTML = '<p class="review__empty">没有待审图片 — 可在右侧上传</p>';
    hero.appendChild(frame);
    return;
  }
  frame.innerHTML = `<img src="${escapeHtml(imgUrl(img.file_path))}" alt="待审预览" />`;
  hero.appendChild(frame);

  const bar = document.createElement('div');
  bar.className = 'review__bar';
  bar.innerHTML = `<p class="review__cap">${escapeHtml(caption(img))}${img.source_url ? ' · ' + escapeHtml(img.source_url) : ''}</p>`;

  const nav = document.createElement('div');
  nav.className = 'review__nav';
  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'btn btn--secondary';
  prev.textContent = '上一张';
  prev.disabled = state.pendingIndex <= 0;
  prev.addEventListener('click', () => shiftPending(-1));
  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'btn btn--secondary';
  next.textContent = '下一张';
  next.disabled = state.pendingIndex >= state.pending.length - 1;
  next.addEventListener('click', () => shiftPending(1));
  nav.append(prev, next);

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

  bar.append(nav, confirmBtn, rejectBtn);
  hero.appendChild(bar);
}

function shiftPending(delta) {
  const next = state.pendingIndex + delta;
  if (next < 0 || next >= state.pending.length) return;
  state.pendingIndex = next;
  paintHero($('#review-hero'));
  document.querySelectorAll('.pending-list .shot').forEach((el, j) => {
    el.classList.toggle('shot--active', j === state.pendingIndex);
  });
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

async function refreshAfterMutation(qid) {
  await loadList(state.page);
  if (qid) await selectDetail(qid, { keepFocus: true });
}

async function selectDetail(qid, opts = {}) {
  state.selectedQid = qid;
  if (!opts.keepFocus) {
    const idx = state.items.findIndex((i) => i.wikidata_qid === qid);
    if (idx >= 0) state.focusIndex = idx;
  }
  syncFocusClass();
  const detail = $('#detail');
  detail.innerHTML = '<div class="stage__empty"><p>加载详情…</p></div>';

  try {
    const data = await fetchJson(`/api/attractions/${encodeURIComponent(qid)}`);
    state.pendingIndex = 0;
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
    if (e.key === 'c' || e.key === 'C') {
      const img = currentPending();
      if (img) {
        e.preventDefault();
        confirmImage(img.id);
      }
      return;
    }
    if (e.key === 'r' || e.key === 'R') {
      const img = currentPending();
      if (img) {
        e.preventDefault();
        rejectImage(img.id);
      }
      return;
    }
    if (e.key === '[' ) {
      e.preventDefault();
      shiftPending(-1);
      return;
    }
    if (e.key === ']' ) {
      e.preventDefault();
      shiftPending(1);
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

  $('#prev-page').addEventListener('click', () => {
    if (state.page > 1) {
      state.focusIndex = 0;
      loadList(state.page - 1);
    }
  });

  $('#next-page').addEventListener('click', () => {
    state.focusIndex = 0;
    loadList(state.page + 1);
  });

  bindKeys();
}

async function initApp() {
  bindEvents();
  await loadHealth();
  await loadList(1);
}

initApp();
