const PAGE_SIZE = 50;

let page = 1;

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
  if (!items.length) {
    rowsEl.innerHTML = '';
    emptyEl.hidden = false;
    return;
  }
  emptyEl.hidden = true;
  rowsEl.innerHTML = items
    .map(
      (row) => `
        <tr data-id="${escapeHtml(row.id)}">
          <td class="mono col-time" title="${escapeHtml(row.queried_at)}">${escapeHtml(formatTime(row.queried_at))}</td>
          <td class="col-name" title="${escapeHtml(row.name)}">${escapeHtml(row.name)}</td>
          <td class="col-name-zh" title="${escapeHtml(row.name_zh ?? '')}">${escapeHtml(row.name_zh ?? '')}</td>
          <td class="col-norm" title="${escapeHtml(row.name_norm)}">${escapeHtml(row.name_norm)}</td>
          <td class="col-status">${statusBadge(row.match_status)}</td>
          <td class="mono col-count">${escapeHtml(row.result_count)}</td>
          <td class="mono col-qids" title="${escapeHtml((row.qids || []).join(', '))}">${escapeHtml((row.qids || []).join(', '))}</td>
          <td class="mono col-ms">${escapeHtml(row.duration_ms)}</td>
          <td class="col-error" title="${escapeHtml(row.error ?? '')}">${escapeHtml(row.error ?? '')}</td>
          <td class="col-country">${escapeHtml(row.country ?? '')}</td>
          <td class="col-actions">
            <button type="button" class="btn btn--secondary js-delete-log" data-id="${escapeHtml(row.id)}" aria-label="删除">删</button>
          </td>
        </tr>
      `,
    )
    .join('');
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

rowsEl.addEventListener('click', (ev) => {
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
