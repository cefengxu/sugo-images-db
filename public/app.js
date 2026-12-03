const PAGE_SIZE = 50;

const state = {
  page: 1,
  q: '',
  filter: 'all',
  selectedQid: null,
};

const $ = (sel) => document.querySelector(sel);

function imgUrl(filePath) {
  if (!filePath) return '';
  return `/uploads/${filePath}`;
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
    el.classList.toggle('top-bar__health--warn', warn);
    el.classList.toggle('top-bar__health--ok', !warn);
  } catch (err) {
    el.textContent = `健康检查失败: ${err.message}`;
    el.classList.add('top-bar__health--warn');
  }
}

function renderListItems(items) {
  const list = $('#list');
  if (!items.length) {
    list.innerHTML = '<p class="list-status">无匹配景点</p>';
    return;
  }
  list.innerHTML = '';
  for (const item of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'list__row' + (item.wikidata_qid === state.selectedQid ? ' list__row--active' : '');
    btn.role = 'listitem';
    const pending = Number(item.pending_count) > 0;
    btn.innerHTML = `
      <div class="list__names">
        <span class="list__name-zh">${escapeHtml(item.name_zh || '—')}</span>
        <span class="list__name-en">${escapeHtml(item.name_en || '')}</span>
        <span class="list__meta">${escapeHtml(item.countries_zh || '')}</span>
      </div>
      <div class="list__badges">
        ${pending ? '<span class="badge badge--pending">待审</span>' : ''}
        <span class="badge badge--count">已确认 ${Number(item.confirmed_count) || 0}</span>
      </div>
    `;
    btn.addEventListener('click', () => selectDetail(item.wikidata_qid));
    list.appendChild(btn);
  }
}

function updatePager(items) {
  $('#page-info').textContent = `第 ${state.page} 页`;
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
    renderListItems(data.items || []);
    updatePager(data.items || []);
  } catch (err) {
    list.innerHTML = `<p class="list-status">列表加载失败: ${escapeHtml(err.message)}</p>`;
    updatePager([]);
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function metaValue(v) {
  if (v === null || v === undefined || v === '') return '—';
  return escapeHtml(v);
}

function renderDetail(data) {
  const a = data.attraction;
  const images = data.images || [];
  const confirmed = images.filter((i) => i.status === 'confirmed');
  const pending = images.filter((i) => i.status === 'pending');

  const detail = $('#detail');
  detail.innerHTML = `
    <header class="detail__head">
      <h2 class="detail__title">${metaValue(a.name_zh)}</h2>
      <p class="detail__subtitle">${metaValue(a.name_en)} · ${metaValue(a.wikidata_qid)}</p>
    </header>
    <dl class="meta-grid">
      <div><dt>国家/地区</dt><dd>${metaValue(a.countries_zh)}</dd></div>
      <div><dt>类型</dt><dd>${metaValue(a.type_zh)}</dd></div>
      <div><dt>评分</dt><dd>${metaValue(a.tour_score)}</dd></div>
      <div><dt>坐标</dt><dd>${a.lat != null && a.lon != null ? `${a.lat}, ${a.lon}` : '—'}</dd></div>
      <div><dt>世界遗产</dt><dd>${a.is_world_heritage ? '是' : '否'}</dd></div>
      <div><dt>UNESCO</dt><dd>${metaValue(a.unesco_id)}</dd></div>
    </dl>

    <h3 class="section-title">已确认图片</h3>
  `;

  const confirmedWrap = document.createElement('div');
  confirmedWrap.className = 'thumb-grid';
  if (!confirmed.length) {
    confirmedWrap.innerHTML = '<p class="detail-empty">暂无已确认图片</p>';
  } else {
    for (const img of confirmed) {
      confirmedWrap.appendChild(thumbCard(img, false));
    }
  }
  detail.appendChild(confirmedWrap);

  const pendingTitle = document.createElement('h3');
  pendingTitle.className = 'section-title';
  pendingTitle.textContent = '待审核';
  detail.appendChild(pendingTitle);

  const pendingWrap = document.createElement('div');
  pendingWrap.className = 'thumb-grid';
  if (!pending.length) {
    pendingWrap.innerHTML = '<p class="detail-empty">暂无待审图片</p>';
  } else {
    for (const img of pending) {
      pendingWrap.appendChild(thumbCard(img, true));
    }
  }
  detail.appendChild(pendingWrap);

  detail.appendChild(uploadForm(a.wikidata_qid));
}

function thumbCard(img, showActions) {
  const card = document.createElement('article');
  card.className = 'thumb-card';
  const cap = [
    img.source_platform,
    img.author,
    img.license,
    img.commercial_ok ? '可商用' : '不可商用',
  ]
    .filter(Boolean)
    .join(' · ');
  card.innerHTML = `
    <img src="${escapeHtml(imgUrl(img.file_path))}" alt="" loading="lazy" />
    <p class="thumb-card__caption">${escapeHtml(cap)}</p>
  `;
  if (showActions) {
    const actions = document.createElement('div');
    actions.className = 'thumb-card__actions';
    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'btn btn--primary';
    confirmBtn.textContent = '确认';
    confirmBtn.addEventListener('click', () => confirmImage(img.id));
    const rejectBtn = document.createElement('button');
    rejectBtn.type = 'button';
    rejectBtn.className = 'btn btn--secondary';
    rejectBtn.textContent = '拒绝';
    rejectBtn.addEventListener('click', () => rejectImage(img.id));
    actions.append(confirmBtn, rejectBtn);
    card.appendChild(actions);
  }
  return card;
}

function uploadForm(qid) {
  const form = document.createElement('form');
  form.className = 'upload-form';
  form.innerHTML = `
    <h3 class="section-title">上传新图</h3>
    <label class="field">
      <span class="field__label">图片文件</span>
      <input type="file" name="file" accept="image/jpeg,image/png,image/webp" class="field__input" required />
    </label>
    <div class="field__row">
      <label class="field">
        <span class="field__label">来源平台</span>
        <input type="text" name="source_platform" class="field__input" required />
      </label>
      <label class="field">
        <span class="field__label">作者</span>
        <input type="text" name="author" class="field__input" required />
      </label>
    </div>
    <div class="field__row">
      <label class="field">
        <span class="field__label">许可</span>
        <input type="text" name="license" class="field__input" required />
      </label>
      <label class="field">
        <span class="field__label">来源 URL</span>
        <input type="url" name="source_url" class="field__input" />
      </label>
    </div>
    <div class="field__row">
      <label class="field">
        <span class="field__label">可商用</span>
        <select name="commercial_ok" class="field__input" required>
          <option value="">请选择</option>
          <option value="true">是</option>
          <option value="false">否</option>
        </select>
      </label>
      <label class="field">
        <span class="field__label">需署名</span>
        <select name="attribution_required" class="field__input">
          <option value="false">否</option>
          <option value="true">是</option>
        </select>
      </label>
    </div>
    <label class="field">
      <span class="field__label">备注</span>
      <textarea name="notes" class="field__input" rows="2"></textarea>
    </label>
    <button type="submit" class="btn btn--primary">提交上传</button>
  `;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    handleUpload(form, qid);
  });
  return form;
}

function validateUpload(form) {
  const file = form.elements.file.files[0];
  const source_platform = form.elements.source_platform.value.trim();
  const author = form.elements.author.value.trim();
  const license = form.elements.license.value.trim();
  const commercial_ok = form.elements.commercial_ok.value;

  if (!file) {
    alert('请选择图片文件');
    return false;
  }
  if (!source_platform || !author || !license) {
    alert('请填写来源平台、作者与许可');
    return false;
  }
  if (!commercial_ok) {
    alert('请选择是否可商用');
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
    await refreshAfterMutation(qid);
  } catch (err) {
    alert(`上传失败: ${err.message}`);
  }
}

async function confirmImage(id) {
  try {
    await fetchJson(`/api/images/${id}/confirm`, { method: 'POST' });
    await refreshAfterMutation(state.selectedQid);
  } catch (err) {
    alert(`确认失败: ${err.message}`);
  }
}

async function rejectImage(id) {
  try {
    await fetchJson(`/api/images/${id}/reject`, { method: 'POST' });
    await refreshAfterMutation(state.selectedQid);
  } catch (err) {
    alert(`拒绝失败: ${err.message}`);
  }
}

async function refreshAfterMutation(qid) {
  await loadList(state.page);
  if (qid) await selectDetail(qid, { keepPage: true });
}

async function selectDetail(qid, opts = {}) {
  state.selectedQid = qid;
  const detail = $('#detail');
  detail.innerHTML = '<p class="detail-empty">加载详情…</p>';

  try {
    const data = await fetchJson(`/api/attractions/${encodeURIComponent(qid)}`);
    renderDetail(data);
    if (!opts.keepPage) {
      document.querySelectorAll('.list__row').forEach((row) => {
        row.classList.toggle('list__row--active', false);
      });
    }
    const active = [...document.querySelectorAll('.list__row')].find((row) =>
      row.textContent.includes(qid),
    );
    if (active) active.classList.add('list__row--active');
    else await loadList(state.page);
  } catch (err) {
    detail.innerHTML = `<p class="detail-empty">详情加载失败: ${escapeHtml(err.message)}</p>`;
  }
}

function bindEvents() {
  $('#search-btn').addEventListener('click', () => {
    state.q = $('#search').value.trim();
    state.filter = $('#filter').value;
    state.selectedQid = null;
    $('#detail').innerHTML = '<p class="detail-empty">从左侧选择景点查看详情、审核或上传图片。</p>';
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
    if (state.page > 1) loadList(state.page - 1);
  });

  $('#next-page').addEventListener('click', () => {
    loadList(state.page + 1);
  });
}

async function init() {
  bindEvents();
  await loadHealth();
  await loadList(1);
}

init();