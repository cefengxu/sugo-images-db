const PAGE_SIZE = 50;

let page = 1;

const summaryEl = document.getElementById('summary');
const rowsEl = document.getElementById('rows');
const pagerEl = document.getElementById('pager');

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

function renderSummary(summary) {
  summaryEl.innerHTML = `
    <span>total <strong class="mono">${summary.total}</strong></span>
    <span>ok <strong class="mono">${summary.ok}</strong> (${pct(summary.ok_rate)})</span>
    <span>miss <strong class="mono">${summary.miss}</strong> (${pct(summary.miss_rate)})</span>
    <span>ambiguous <strong class="mono">${summary.ambiguous}</strong> (${pct(summary.ambiguous_rate)})</span>
  `;
}

function renderRows(items) {
  rowsEl.innerHTML = items
    .map(
      (row) => `
        <tr>
          <td class="mono">${escapeHtml(row.queried_at)}</td>
          <td>${escapeHtml(row.name)}</td>
          <td>${escapeHtml(row.name_norm)}</td>
          <td>${escapeHtml(row.match_status)}</td>
          <td class="mono">${escapeHtml(row.result_count)}</td>
          <td class="mono">${escapeHtml((row.qids || []).join(', '))}</td>
          <td class="mono">${escapeHtml(row.duration_ms)}</td>
          <td>${escapeHtml(row.error ?? '')}</td>
          <td>${escapeHtml(row.country ?? '')}</td>
        </tr>
      `,
    )
    .join('');
}

function renderPager(total, pageSizeNow) {
  const totalPages = Math.max(1, Math.ceil(total / pageSizeNow));
  pagerEl.innerHTML = '';

  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'btn btn--secondary';
  prev.textContent = '上一页';
  prev.disabled = page <= 1;
  prev.addEventListener('click', () => {
    page -= 1;
    load();
  });

  const info = document.createElement('span');
  info.className = 'mono';
  info.textContent = `${page} / ${totalPages}`;

  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'btn btn--secondary';
  next.textContent = '下一页';
  next.disabled = page >= totalPages;
  next.addEventListener('click', () => {
    page += 1;
    load();
  });

  pagerEl.append(prev, info, next);
}

async function load() {
  summaryEl.textContent = '加载中…';
  rowsEl.innerHTML = '';
  pagerEl.innerHTML = '';

  try {
    const res = await fetch(`/api/lookup-logs?page=${page}&pageSize=${PAGE_SIZE}`);
    if (!res.ok) {
      summaryEl.textContent = `加载失败 HTTP ${res.status}`;
      return;
    }

    const data = await res.json();
    page = Number(data.page) || page;
    renderSummary(data.summary);
    renderRows(data.items || []);
    renderPager(Number(data.total) || 0, Number(data.pageSize) || PAGE_SIZE);
  } catch (err) {
    summaryEl.textContent = `加载失败: ${err.message}`;
  }
}

load();
