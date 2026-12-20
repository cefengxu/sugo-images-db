const PAGE_SIZE = 50;

let page = 1;
let expandedId = null;
let createCountries = [];
let lastItems = [];
/** Survives form close/cancel so reopen can skip create and resolve-only. */
const createdQidsByLogId = Object.create(null);

const summaryEl = document.getElementById('summary');
const rowsEl = document.getElementById('rows');
const pagerEl = document.getElementById('pager');
const emptyEl = document.getElementById('empty');
const healthEl = document.getElementById('health');

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function pct(rate) {
  return `${(Number(rate) * 100).toFixed(1)}%`;
}

function formatTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso ?? '');
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function statusBadge(status) {
  const s = String(status || '');
  const cls =
    s === 'ok' ? 'badge badge--ok' : s === 'miss' ? 'badge badge--miss' : 'badge badge--ambiguous';
  return `<span class="${cls}">${escapeHtml(s)}</span>`;
}

function resolvedBadge(row) {
  if (!row.resolved_at) return '';
  const qid = row.resolved_qid || '';
  return `<span class="badge badge--resolved" title="${escapeHtml(qid)}">resolved</span>`;
}

function renderSummary(summary) {
  const hit = pct(summary.ok_rate);
  healthEl.textContent = `命中率 ${hit}`;
  summaryEl.innerHTML = `
    <span class="logs-summary__item">
      <span class="logs-summary__label">total</span>
      <strong class="logs-summary__value mono">${summary.total}</strong>
    </span>
    <span class="logs-summary__item logs-summary__item--ok">
      <span class="logs-summary__label">ok</span>
      <strong class="logs-summary__value mono">${summary.ok}</strong>
      <span class="logs-summary__rate mono">${pct(summary.ok_rate)}</span>
    </span>
    <span class="logs-summary__item logs-summary__item--miss">
      <span class="logs-summary__label">miss</span>
      <strong class="logs-summary__value mono">${summary.miss}</strong>
      <span class="logs-summary__rate mono">${pct(summary.miss_rate)}</span>
    </span>
    <span class="logs-summary__item logs-summary__item--amb">
      <span class="logs-summary__label">ambiguous</span>
      <strong class="logs-summary__value mono">${summary.ambiguous}</strong>
      <span class="logs-summary__rate mono">${pct(summary.ambiguous_rate)}</span>
    </span>
  `;
}

function renderRows(items) {
  lastItems = items || [];
  if (!lastItems.length) {
    rowsEl.innerHTML = '';
    emptyEl.hidden = false;
    expandedId = null;
    return;
  }
  emptyEl.hidden = true;
  rowsEl.innerHTML = lastItems
    .map(
      (row) => `
        <tr data-id="${escapeHtml(row.id)}">
          <td class="mono col-time" title="${escapeHtml(row.queried_at)}">${escapeHtml(formatTime(row.queried_at))}</td>
          <td class="col-name" title="${escapeHtml(row.name)}">${escapeHtml(row.name)}</td>
          <td class="col-name-zh" title="${escapeHtml(row.name_zh ?? '')}">${escapeHtml(row.name_zh ?? '')}</td>
          <td class="col-norm" title="${escapeHtml(row.name_norm)}">${escapeHtml(row.name_norm)}</td>
          <td class="col-status">${statusBadge(row.match_status)}${resolvedBadge(row)}</td>
          <td class="mono col-count">${escapeHtml(row.result_count)}</td>
          <td class="mono col-qids" title="${escapeHtml((row.qids || []).join(', '))}">${escapeHtml((row.qids || []).join(', '))}</td>
          <td class="mono col-ms">${escapeHtml(row.duration_ms)}</td>
          <td class="col-error" title="${escapeHtml(row.error ?? '')}">${escapeHtml(row.error ?? '')}</td>
          <td class="col-country">${escapeHtml(row.country ?? '')}</td>
          <td class="col-actions">
            ${
              row.match_status === 'miss' && !row.resolved_at
                ? `<button type="button" class="btn btn--secondary js-create-log" data-id="${escapeHtml(row.id)}" aria-label="补录">补录</button>`
                : ''
            }
            <button type="button" class="btn btn--secondary js-delete-log" data-id="${escapeHtml(row.id)}" aria-label="删除">删</button>
          </td>
        </tr>
      `,
    )
    .join('');
  if (expandedId != null) {
    const still = lastItems.find((r) => Number(r.id) === Number(expandedId));
    if (still && still.match_status === 'miss' && !still.resolved_at) {
      openCreateForm(still);
    } else {
      expandedId = null;
    }
  }
}

function jumpToPage(totalPages) {
  const input = pagerEl.querySelector('#page-jump');
  const raw = Number(input?.value);
  if (!Number.isFinite(raw) || raw < 1) {
    summaryEl.textContent = '请输入有效页码';
    healthEl.textContent = '页码无效';
    return;
  }
  const max = Math.max(1, Number(totalPages) || 1);
  const nextPage = Math.min(max, Math.floor(raw));
  if (nextPage === page) return;
  page = nextPage;
  load();
}

function renderPager(total, pageSizeNow) {
  const totalPages = Math.max(1, Math.ceil(total / pageSizeNow));
  pagerEl.innerHTML = '';

  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'btn btn--secondary';
  prev.textContent = '上页';
  prev.disabled = page <= 1;
  prev.addEventListener('click', () => {
    page -= 1;
    load();
  });

  const info = document.createElement('span');
  info.className = 'rail__page';
  info.textContent = `第 ${page} / ${totalPages} 页`;

  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'btn btn--secondary';
  next.textContent = '下页';
  next.disabled = page >= totalPages;
  next.addEventListener('click', () => {
    page += 1;
    load();
  });

  const jump = document.createElement('label');
  jump.className = 'rail__jump';
  jump.innerHTML = `
    <span class="visually-hidden">跳转页码</span>
    <input id="page-jump" class="input input--page" type="number" min="1" step="1" />
    <button type="button" id="jump-page" class="btn btn--secondary">跳转</button>
  `;
  const jumpInput = jump.querySelector('#page-jump');
  jumpInput.value = String(page);
  jumpInput.max = String(totalPages);
  jump.querySelector('#jump-page').addEventListener('click', () => jumpToPage(totalPages));
  jumpInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') jumpToPage(totalPages);
  });

  pagerEl.append(prev, info, next, jump);
}

async function deleteLog(id) {
  if (!window.confirm('删除这条查询日志？')) return;

  try {
    const res = await fetch(`/api/lookup-logs/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      let message = `删除失败 HTTP ${res.status}`;
      try {
        const body = await res.json();
        if (body?.error?.message) message = `删除失败: ${body.error.message}`;
      } catch {
        // ignore JSON parse errors
      }
      summaryEl.textContent = message;
      healthEl.textContent = '删除失败';
      return;
    }

    const remainingOnPage = rowsEl.querySelectorAll('tr').length;
    if (remainingOnPage <= 1 && page > 1) {
      page -= 1;
    }
    await load();
  } catch (err) {
    summaryEl.textContent = `删除失败: ${err.message}`;
    healthEl.textContent = '删除失败';
  }
}

function closeCreateForm() {
  rowsEl.querySelectorAll('tr.logs-create-row').forEach((tr) => tr.remove());
  expandedId = null;
}

/** Local QL_ id ≤32 chars. Avoids crypto.randomUUID (secure-context only; breaks on http://IP). */
function generateLocalQid() {
  let hex = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(15);
    crypto.getRandomValues(bytes);
    hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 29);
  } else {
    while (hex.length < 29) {
      hex += Math.floor(Math.random() * 16).toString(16);
    }
  }
  return `QL_${hex}`;
}

function typeOptions() {
  const types = [
    '国家公园',
    '城堡',
    '宫殿',
    '博物馆',
    '考古遗址',
    '美术馆',
    '主题公园',
    '动物园',
    '植物园',
    '自然',
    '水族馆',
    '文化',
    '地铁站',
  ];
  return types.map((t) => `<option value="${t}">${t}</option>`).join('');
}

function countryOptions(selected) {
  // facets countries are `{ name, continent, count }` (same as homepage `renderCreateCountryOptions`)
  const names = [...createCountries]
    .map((c) => c.name)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'zh'));
  const opts = ['<option value="">请选择国家</option>'];
  for (const name of names) {
    opts.push(
      `<option value="${escapeHtml(name)}"${name === selected ? ' selected' : ''}>${escapeHtml(name)}</option>`,
    );
  }
  return opts.join('');
}

async function ensureCountries() {
  if (createCountries.length) return;
  const res = await fetch('/api/geo/facets');
  if (!res.ok) throw new Error(`国家列表加载失败 HTTP ${res.status}`);
  const data = await res.json();
  createCountries = data.countries || [];
}

function openCreateForm(row) {
  closeCreateForm();
  expandedId = Number(row.id);
  const dataTr = rowsEl.querySelector(`tr[data-id="${CSS.escape(String(row.id))}"]`);
  if (!dataTr) {
    expandedId = null;
    return;
  }

  const prefZh = row.name_zh || '';
  const prefEn = row.name || '';
  const prefCountry = row.country || '';
  const savedQid = createdQidsByLogId[row.id] || '';
  const defaultQid = savedQid || generateLocalQid();

  const tr = document.createElement('tr');
  tr.className = 'logs-create-row';
  tr.dataset.forId = String(row.id);
  tr.innerHTML = `
    <td colspan="11">
      <form class="logs-create-form js-create-form">
        <label class="field">
          <span class="field__label">Wikidata QID（默认已填本地 QL_，可改为真实 Q 号）</span>
          <input type="text" name="wikidata_qid" class="input" placeholder="Q12345" autocomplete="off" value="${escapeHtml(defaultQid)}" />
        </label>
        <div class="rail__create-row">
          <label class="field">
            <span class="field__label">中文名</span>
            <input type="text" name="name_zh" class="input" autocomplete="off" value="${escapeHtml(prefZh)}" />
          </label>
          <label class="field">
            <span class="field__label">英文名</span>
            <input type="text" name="name_en" class="input" autocomplete="off" value="${escapeHtml(prefEn)}" />
          </label>
        </div>
        <label class="field">
          <span class="field__label">国家（必填）</span>
          <select name="countries_zh" class="input js-create-country" required>
            ${countryOptions(prefCountry)}
          </select>
        </label>
        <div class="rail__create-row">
          <label class="field">
            <span class="field__label">类型</span>
            <select name="type_zh" class="input">
              <option value="">（空）</option>
              ${typeOptions()}
            </select>
          </label>
          <label class="field">
            <span class="field__label">类型组</span>
            <select name="type_group" class="input">
              <option value="">（空）</option>
              <option value="core">core</option>
              <option value="museum">museum</option>
              <option value="arch">arch</option>
              <option value="historic">historic</option>
              <option value="garden">garden</option>
            </select>
          </label>
        </div>
        <div class="rail__create-row">
          <label class="field">
            <span class="field__label">纬度</span>
            <input type="number" name="lat" class="input" step="any" />
          </label>
          <label class="field">
            <span class="field__label">经度</span>
            <input type="number" name="lon" class="input" step="any" />
          </label>
        </div>
        <div class="rail__create-row">
          <label class="field">
            <span class="field__label">世界遗产</span>
            <select name="is_world_heritage" class="input js-create-heritage">
              <option value="false" selected>否</option>
              <option value="true">是</option>
            </select>
          </label>
          <label class="field js-unesco-field" hidden>
            <span class="field__label">UNESCO ID</span>
            <input type="text" name="unesco_id" class="input" placeholder="遗产编号" />
          </label>
        </div>
        <label class="field">
          <span class="field__label">游览热度分 tour_score（可空）</span>
          <input type="number" name="tour_score" class="input" step="1" placeholder="越高列表越靠前" />
        </label>
        <div class="rail__create-actions">
          <button type="submit" class="btn btn--primary">保存</button>
          <button type="button" class="btn btn--secondary js-create-cancel">取消</button>
        </div>
        <p class="rail__create-hint">中/英文名至少填一个；国家必选。保存后将标记本条日志为 resolved。</p>
        <p class="logs-create-error js-create-error" hidden></p>
      </form>
    </td>
  `;
  dataTr.after(tr);

  const form = tr.querySelector('.js-create-form');
  if (savedQid) form.dataset.createdQid = savedQid;
  const heritage = form.querySelector('.js-create-heritage');
  const unescoField = form.querySelector('.js-unesco-field');
  const syncUnesco = () => {
    unescoField.hidden = String(heritage.value) !== 'true';
  };
  heritage.addEventListener('change', syncUnesco);
  syncUnesco();

  form.querySelector('.js-create-cancel').addEventListener('click', () => closeCreateForm());
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    handleCreateSubmit(form, row);
  });
}

async function resolveLog(id, wikidata_qid) {
  const res = await fetch(`/api/lookup-logs/${id}/resolve`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wikidata_qid }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = body?.error?.message || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return body;
}

async function handleCreateSubmit(form, row) {
  const errEl = form.querySelector('.js-create-error');
  const submitBtn = form.querySelector('button[type="submit"]');
  errEl.hidden = true;
  errEl.textContent = '';

  if (form.dataset.inFlight === '1') return;

  const finishResolve = async (qid) => {
    await resolveLog(row.id, qid);
    delete createdQidsByLogId[row.id];
    closeCreateForm();
    await load();
  };

  const showCreateError = (err) => {
    const qid = form.dataset.createdQid;
    const extra = qid ? `（景点已创建 ${qid}，可再次保存以标记日志）` : '';
    errEl.textContent = `补录失败: ${err.message}${extra}`;
    errEl.hidden = false;
  };

  const setInFlight = (on) => {
    if (on) form.dataset.inFlight = '1';
    else delete form.dataset.inFlight;
    if (submitBtn) submitBtn.disabled = on;
  };

  if (form.dataset.createdQid) {
    setInFlight(true);
    try {
      await finishResolve(form.dataset.createdQid);
    } catch (err) {
      showCreateError(err);
    } finally {
      setInFlight(false);
    }
    return;
  }

  const fd = new FormData(form);
  const name_zh = String(fd.get('name_zh') || '').trim();
  const name_en = String(fd.get('name_en') || '').trim();
  const countries_zh = String(fd.get('countries_zh') || '').trim();
  if (!name_zh && !name_en) {
    errEl.textContent = '请填写中文名或英文名';
    errEl.hidden = false;
    return;
  }
  if (!countries_zh) {
    errEl.textContent = '请填写国家';
    errEl.hidden = false;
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

  let qid = payload.wikidata_qid;

  setInFlight(true);
  try {
    const res = await fetch('/api/attractions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 409 && qid) {
      // attraction already exists with this QID — proceed to resolve only
    } else if (!res.ok) {
      const msg = body?.error?.message || `HTTP ${res.status}`;
      throw new Error(msg);
    } else {
      qid = body.attraction?.wikidata_qid || qid;
      if (qid) {
        form.dataset.createdQid = qid;
        createdQidsByLogId[row.id] = qid;
        const qidInput = form.querySelector('input[name="wikidata_qid"]');
        if (qidInput) qidInput.value = qid;
      }
    }
    if (!qid) throw new Error('补录成功但未返回 QID');

    await finishResolve(qid);
  } catch (err) {
    showCreateError(err);
  } finally {
    setInFlight(false);
  }
}

rowsEl.addEventListener('click', async (ev) => {
  const createBtn = ev.target.closest('.js-create-log');
  if (createBtn && rowsEl.contains(createBtn)) {
    const id = Number(createBtn.getAttribute('data-id'));
    const row = lastItems.find((r) => Number(r.id) === id);
    if (!row) return;
    if (expandedId === id) {
      closeCreateForm();
      return;
    }
    try {
      await ensureCountries();
      openCreateForm(row);
    } catch (err) {
      summaryEl.textContent = `补录表单打开失败: ${err.message}`;
    }
    return;
  }

  const btn = ev.target.closest('.js-delete-log');
  if (!btn || !rowsEl.contains(btn)) return;
  const id = Number(btn.getAttribute('data-id'));
  if (!Number.isFinite(id)) return;
  deleteLog(id);
});

async function load() {
  summaryEl.textContent = '加载中…';
  healthEl.textContent = '加载中…';
  rowsEl.innerHTML = '';
  pagerEl.innerHTML = '';
  emptyEl.hidden = true;

  try {
    const res = await fetch(`/api/lookup-logs?page=${page}&pageSize=${PAGE_SIZE}`);
    if (!res.ok) {
      summaryEl.textContent = `加载失败 HTTP ${res.status}`;
      healthEl.textContent = '加载失败';
      return;
    }

    const data = await res.json();
    page = Number(data.page) || page;
    const total = Number(data.total) || 0;
    const pageSizeNow = Number(data.pageSize) || PAGE_SIZE;
    const totalPages = Math.max(1, Math.ceil(total / pageSizeNow));
    if (page > totalPages) {
      page = totalPages;
      if (total > 0) {
        await load();
        return;
      }
    }

    renderSummary(data.summary);
    renderRows(data.items || []);
    renderPager(total, pageSizeNow);
  } catch (err) {
    summaryEl.textContent = `加载失败: ${err.message}`;
    healthEl.textContent = '加载失败';
  }
}

load();
