import { STATE_LABEL, SENSOR_TEXT, DEMO_SCENES, GUIDE, SENSITIVITY_PCT, SMELL_LEVELS_KEY, VIBRATE_PATTERNS, ALERT_STRENGTH_KEY, DEFAULT_ALERT_STRENGTH } from './config.js';
import * as ble from './ble.js';
import * as db from './db.js';
import { icon } from './icons.js';
import { matchFor } from './match.js';
import { MATCH_PAST_PEAK } from './config.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let params = new URLSearchParams(location.search);
const MOCK = params.has('mock'); // ?mock=1 : preview with made-up data (mock.js), nothing written to IndexedDB
const TABS = ['home']; // the 기기 tab was removed (user decision 2026-12-15); its contents live on the 빠른 설정 page
const PAGES = ['recent', 'detail', 'smells', 'settings', 'fast']; // full-screen pages from the Figma design, no bottom tabs
const PAGE = 15;

const store = MOCK
  ? (await import('./mock.js')).createStore()
  : { all: () => db.getAll('events'), save: (ev) => db.put('events', ev) };

let session = null;
let device = null; // the watch picked in the chooser this page load (auto-reconnect target)
let reconnecting = false;
let reconnectTimer = null;
let live = MOCK ? store.live : null;
let battery = MOCK ? store.battery : null;
let finding = false;
let events = []; // newest first

for (const el of document.querySelectorAll('[data-icon]')) el.outerHTML = icon(el.dataset.icon);
$('mock-banner').hidden = !MOCK;

// --- URL state (global CLAUDE.md §14 ⑤): ?page=&ev= · ?rp= (recent page) · ?sq=&slv= (smell filter) ---
// Opening a page pushes a history entry (Android back button = 나가기); everything else replaces it.
function setParams(changes, push = false) {
  for (const [k, v] of Object.entries(changes)) {
    if (v === '' || v == null) params.delete(k); else params.set(k, v);
  }
  const depth = (history.state?.depth ?? 0) + (push ? 1 : 0);
  history[push ? 'pushState' : 'replaceState']({ depth }, '', `?${params}`);
}
function openPage(page, extra = {}) {
  setParams({ page, ...extra }, true);
  route();
}
function back() {
  if (history.state?.depth > 0) { history.back(); return; }
  setParams({ page: '', ev: '', rp: '', sq: '', slv: '' }); // opened from a shared link: go home
  route();
}
addEventListener('popstate', () => {
  params = new URLSearchParams(location.search);
  route();
});
for (const b of document.querySelectorAll('.js-back')) b.addEventListener('click', back);
for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => openPage(b.dataset.open));

function route() {
  if (params.has('tab')) setParams({ tab: '' }); // old ?tab=device links land on home
  const page = PAGES.includes(params.get('page')) ? params.get('page') : '';
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'home';
  document.body.dataset.tab = tab;
  document.body.dataset.page = page;
  for (const t of TABS) $(`tab-${t}`).hidden = !!page || t !== tab;
  for (const p of PAGES) $(`page-${p}`).hidden = p !== page;
  document.title = `${(page ? $(`page-${page}`) : $(`tab-${tab}`)).dataset.title} — Synapse`;
  $('main').scrollTop = 0;
  if (page === 'recent') renderRecent();
  else if (page === 'detail') renderDetail();
  else if (page === 'smells') openSmells();
  else if (page === 'settings') openSettings();
}

// --- formatting (times shown in KST, global CLAUDE.md §5) ---
const kstShort = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const kstFull = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const kstIso = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const kstDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' });
const fmtTime = (ev, f = kstShort) => (ev.timeUnsynced ? '시각 미확인' : f.format(new Date(ev.startUtc * 1000)));
const fmtOhm = (o) => (o >= 1000 ? `${(o / 1000).toFixed(1)} kΩ` : `${o} Ω`);
const fmtDur = (s) => (s < 60 ? `${s}초` : `${Math.floor(s / 60)}분${s % 60 ? ` ${s % 60}초` : ''}`);
function ago(ev) {
  if (ev.timeUnsynced) return '시각 미확인';
  const m = Math.floor(Math.max(0, Date.now() / 1000 - ev.startUtc) / 60);
  if (m < 1) return '방금 전';
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}시간 ${m % 60}분 전` : `${h}시간 전`;
  return fmtTime(ev);
}
const keyOf = (ev) => `${ev.storeId}:${ev.seq}`;
const byKey = (k) => events.find((e) => keyOf(e) === k);
const scene = (ev) => DEMO_SCENES[ev.demoScene];
// Honest display (CLAUDE.md Constraints 2): a gas/smell name appears only on demo events.
const title = (ev) => (ev.demo ? scene(ev)?.name ?? '시연' : '새로운 냄새');
const evIcon = (ev) => (ev.demo ? scene(ev)?.icon ?? 'wind' : ev.level === 3 ? 'triangle-alert' : 'wind');
function place(ev) {
  const p = ev.place;
  if (!p) return '위치 미기록';
  const text = p.addr ?? `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;
  return p.approx ? `${text} (동기화 시점 위치, 추정)` : text;
}
const badges = (ev) => `<span class="badges"><span class="lv lv-${ev.level}">${esc(STATE_LABEL[ev.level])}</span>${
  ev.demo ? '<span class="tag-demo">시연</span>' : ''}${ev.open ? '<span class="tag">진행 중</span>' : ''}</span>`;

function note(text) {
  const p = document.createElement('p');
  p.textContent = text;
  $('notes').prepend(p);
}

async function reload() {
  events = (await store.all()).sort((a, b) => b.startUtc - a.startUtc);
  renderHome();
  const page = document.body.dataset.page;
  if (page === 'recent') renderRecent();
  if (page === 'smells') renderSmells();
}

// --- home (Figma 457:1064) ---
const RING_R = 75.2;
const RING_C = 2 * Math.PI * RING_R;
function renderHome() {
  const pct = battery ?? 0;
  $('ring-value').innerHTML = battery == null ? '—' : `<span>${battery}<small>%</small></span>`;
  $('ring-arc').style.strokeDasharray = RING_C;
  $('ring-arc').style.strokeDashoffset = RING_C * (1 - pct / 100);
  // the arc runs counter-clockwise from 12 o'clock; the knob sits on its end
  const a = (-90 - 3.6 * pct) * Math.PI / 180;
  $('ring-knob').setAttribute('cx', (87 + RING_R * Math.cos(a)).toFixed(1));
  $('ring-knob').setAttribute('cy', (87 + RING_R * Math.sin(a)).toFixed(1));
  $('ring-knob').style.display = battery == null ? 'none' : '';

  const connected = MOCK || !!session;
  const st = connected && live ? SENSOR_TEXT[live.state] ?? `알 수 없음(${live.state})` : '';
  $('sensor-state').textContent = st && live.state >= 1 && live.state <= 3 ? `${st} (가스 저항 ${live.dropPct.toFixed(1)}% 하락)` : st;

  const list = events.slice(0, 8);
  $('recent-cards').innerHTML = list.length
    ? list.map((ev, i) => `<button type="button" class="log-card${i === 0 ? ' first' : ''}" aria-label="최근 로그 보기">
        <span class="log-card-title">${esc(title(ev))} 감지</span>${icon(evIcon(ev), 'log-card-icon')}${badges(ev)}
        <span class="log-card-time">${esc(ago(ev))}</span></button>`).join('')
    : '<p class="empty-home">아직 감지 기록이 없습니다</p>';
}
$('recent-cards').addEventListener('click', (e) => { // design: the card strip opens 최근 로그
  if (e.target.closest('.log-card')) openPage('recent');
});

// --- 최근 로그 (Figma 457:462) ---
const logLines = (ev) => `<span class="log-lines">
  <span class="log-line">${icon('clock')}<span>${esc(ago(ev))}</span></span>
  <span class="log-line strong">${icon('map-pin')}<span>${esc(place(ev))}</span></span>
  <span class="log-line gap">${icon('wind')}<span><b class="${ev.demo ? '' : 'hl'}">${esc(title(ev))}</b>인식됨 ${badges(ev)}</span></span></span>`;

function renderRecent() {
  const pages = Math.max(1, Math.ceil(events.length / PAGE));
  const page = Math.min(Math.max(1, parseInt(params.get('rp'), 10) || 1), pages);
  const slice = events.slice((page - 1) * PAGE, page * PAGE);
  $('recent-count').textContent = events.length
    ? `${(page - 1) * PAGE + 1}–${(page - 1) * PAGE + slice.length} / ${events.length}건` : '0건';
  $('recent-list').innerHTML = slice.length
    ? slice.map((ev) => `<li><button type="button" class="log-item" data-key="${esc(keyOf(ev))}">${logLines(ev)}</button></li>`).join('')
    : '<li class="muted">아직 감지 기록이 없습니다</li>';
  $('pager').hidden = pages <= 1;
  $('pg-info').textContent = `${page} / ${pages}`;
  $('pg-prev').disabled = page <= 1;
  $('pg-next').disabled = page >= pages;
}
$('recent-list').addEventListener('click', (e) => {
  const item = e.target.closest('[data-key]');
  if (item) openPage('detail', { ev: item.dataset.key });
});
function recentPage(delta) {
  setParams({ rp: String((parseInt(params.get('rp'), 10) || 1) + delta) });
  renderRecent();
  $('main').scrollTop = 0;
}
$('pg-prev').addEventListener('click', () => recentPage(-1));
$('pg-next').addEventListener('click', () => recentPage(1));

// CSV of all real events (demo events left out, docs/ble-protocol.md §3.4). UTF-8 BOM so Excel reads Korean.
const BOM = String.fromCharCode(0xfeff);
$('btn-csv').addEventListener('click', () => {
  const rows = events.filter((e) => !e.demo);
  const cell = (v) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ['time_kst', 'time_utc', 'level', 'peak_drop_pct', 'baseline_ohm', 'label', 'lat', 'lon', 'address', 'location_approx', 'replay', 'time_unsynced'];
  const lines = rows.map((e) => [
    e.timeUnsynced ? '' : kstIso.format(new Date(e.startUtc * 1000)),
    e.timeUnsynced ? '' : new Date(e.startUtc * 1000).toISOString(),
    STATE_LABEL[e.level], e.peakDropPct, e.baselineOhm ?? '', e.label ?? '',
    e.place?.lat ?? '', e.place?.lon ?? '', e.place?.addr ?? '', e.place?.approx ? 1 : 0,
    e.replay ? 1 : 0, e.timeUnsynced ? 1 : 0,
  ].map(cell).join(','));
  const blob = new Blob([BOM + [head.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `synapse-log-${kstIso.format(new Date()).replace(/[-:]/g, '').replace(' ', '-').slice(0, 13)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  const skipped = events.length - rows.length;
  $('recent-msg').textContent = `${rows.length}건을 내보냈습니다${skipped ? ` (시연 ${skipped}건 제외)` : ''}`;
});

// --- 상세 정보 (Figma 457:953) ---
function traceSvg(t) {
  if (!t?.dropsPct?.length) {
    return `<p class="muted small">그래프 데이터가 없습니다${session ? '' : ' (워치를 연결하면 불러옵니다)'}</p>`;
  }
  const d = t.dropsPct;
  const W = 300, H = 150, L = 34, R = 8, T = 10, B = 22;
  const maxY = Math.max(10, Math.ceil(Math.max(...d) / 10) * 10); // multiples of 10 keep the mid tick whole
  const minY = Math.min(0, Math.floor(Math.min(...d) / 10) * 10);
  const x = (i) => L + (W - L - R) * (d.length === 1 ? 0 : i / (d.length - 1));
  const y = (v) => T + (H - T - B) * (1 - (v - minY) / (maxY - minY));
  const grid = [0, 0.5, 1].map((f) => minY + (maxY - minY) * f).map((v) =>
    `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 4}" y="${y(v) + 3}" text-anchor="end">${Math.round(v)}%</text>`).join('');
  const total = (d.length - 1) * t.intervalS;
  const xs = [[0, 'start'], [0.5, 'middle'], [1, 'end']].map(([f, a]) =>
    `<text x="${L + (W - L - R) * f}" y="${H - 6}" text-anchor="${a}">${fmtDur(Math.round(total * f))}</text>`).join('');
  const pts = d.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return `<svg class="trace" viewBox="0 0 ${W} ${H}" role="img" aria-label="가스 저항 하락률 변화, 최대 ${Math.max(...d).toFixed(1)}%">${grid}${xs}<polyline class="trace-line" points="${pts}"/></svg>
    <p class="muted small">세로: 기준선 대비 가스 저항 하락률 · 가로: 시간</p>`;
}

const kv = (k, v) => `<div class="kv"><span class="pill">${k}</span><span>${v}</span></div>`;
// Honest display (CLAUDE.md Constraints 2): the watch does not know the smell. A real event shows the
// user's own label when there is one, never a measured gas name.
function smellKind(ev) {
  if (ev.demo) return `${esc(scene(ev)?.name ?? '시연')} <span class="tag-demo">시연</span>`;
  return ev.label ? `${esc(ev.label)} <span class="muted">(직접 붙인 라벨)</span>` : '새로운 냄새 <span class="muted">(종류 미판별)</span>';
}
function labelForm(ev) {
  const opts = smellNames().map((s) => s.name);
  return `<div class="block"><span class="pill">냄새 라벨</span>
    <p class="muted small">무슨 냄새였는지 적어 두면 2단계(냄새 종류 학습)의 데이터가 됩니다.</p>
    <form id="label-form" class="form-row">
      <label class="fr-field grow"><span class="label">라벨</span><input id="label-input" list="label-options" maxlength="40" placeholder="예: 커피, 손소독제" value="${esc(ev.label ?? '')}"></label>
      <datalist id="label-options">${opts.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>
      <button type="submit" class="btn-accent small">저장</button>
    </form>
    <p id="label-msg" class="muted small" aria-live="polite"></p></div>`;
}

// 냄새 알림 (추정): the labelled smell whose drop size is close to this event's (match.js)
function similarLine(ev) {
  if (ev.demo || ev.label) return '';
  const m = matchFor(ev, events);
  return m ? kv('비슷한 냄새', `<span class="match-line">«${esc(m.label)}» 와 비슷함 <span class="tag-est">추정</span></span>`) : '';
}

let detailEv = null;
async function renderDetail() {
  const ev = byKey(params.get('ev'));
  detailEv = ev;
  if (!ev) {
    $('detail-body').innerHTML = '<p class="muted">이 기록을 찾지 못했습니다</p>';
    return;
  }
  $('detail-body').innerHTML = `
    <div class="detail-head"><span class="log-bar"></span>${logLines(ev)}</div>
    ${kv('냄새 종류', smellKind(ev))}
    ${kv('위험도', badges(ev))}
    ${similarLine(ev)}
    ${ev.demo ? '' : kv('하락률', `최대 ${ev.peakDropPct.toFixed(1)}%${ev.baselineOhm ? ` <span class="muted">· 기준선 ${fmtOhm(ev.baselineOhm)}</span>` : ''}`)}
    ${kv('시각', esc(fmtTime(ev, kstFull)))}
    <div class="block"><span class="pill">변화 그래프</span>
      <div id="trace-box" class="chart">${ev.demo ? '<p class="muted small">시연 이벤트는 측정 그래프가 없습니다</p>' : traceSvg(ev.trace)}</div></div>
    <div class="block"><span class="pill">대처 방법</span>
      <ul class="guide">${(GUIDE[ev.level] ?? []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
    ${ev.demo ? '<p class="muted small">시연 화면입니다. 실제로 냄새 종류를 판별한 결과가 아닙니다.</p>' : labelForm(ev)}`;

  $('label-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = $('label-input').value.trim();
    if (v) ev.label = v; else delete ev.label;
    try {
      await store.save(ev);
      $('label-msg').textContent = v ? '저장했습니다' : '라벨을 지웠습니다';
      $('detail-body').querySelector('.kv span:last-child').innerHTML = smellKind(ev);
    } catch (err) {
      $('label-msg').textContent = `저장 실패: ${err.message}`;
    }
  });

  // Offline events: fetch the drop-rate trace from the watch (docs/ble-protocol.md §2.6)
  if (!ev.demo && !ev.trace && session) {
    try {
      const t = await session.readTrace(ev.seq);
      if (t.seq === ev.seq && t.dropsPct.length) {
        ev.trace = { intervalS: t.intervalS, dropsPct: t.dropsPct };
        await store.save(ev);
        if (detailEv === ev) $('trace-box').innerHTML = traceSvg(ev.trace);
      } else if (detailEv === ev) {
        $('trace-box').innerHTML = '<p class="muted small">워치에 이 이벤트의 그래프가 남아 있지 않습니다</p>';
      }
    } catch (err) {
      if (detailEv === ev) $('trace-box').innerHTML = `<p class="muted small">그래프를 읽지 못했습니다: ${esc(err.message)}</p>`;
    }
  }
}

// --- 냄새 목록 (Figma 458:1301): a risk level per smell name, saved on this phone ---
function savedLevels() {
  try { return JSON.parse(localStorage.getItem(SMELL_LEVELS_KEY)) ?? {}; } catch { return {}; }
}
function smellNames() {
  const saved = savedLevels();
  const m = new Map();
  for (const s of Object.values(DEMO_SCENES)) m.set(s.name, { demo: true, level: s.level });
  for (const e of events) if (e.label && !m.has(e.label)) m.set(e.label, { demo: false, level: 1 });
  for (const n of Object.keys(saved)) if (!m.has(n)) m.set(n, { demo: false, level: 1 });
  return [...m].map(([name, v]) => ({ name, demo: v.demo, level: saved[name] ?? v.level }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}
// Draft rows: level and name edits wait for 저장. `orig` is the name in storage (event labels + levels),
// `name` the edited one. Demo smells are the watch's fixed scenes and cannot be renamed.
let smellRows = [];
let smellEditing = null; // orig of the row whose name is being edited
function syncSmellRows() {
  for (const s of smellNames()) if (!smellRows.some((r) => r.orig === s.name)) smellRows.push({ orig: s.name, name: s.name, level: s.level, demo: s.demo });
}
function openSmells() {
  smellRows = [];
  smellEditing = null;
  syncSmellRows();
  $('smell-msg').textContent = '';
  renderSmells();
}
function smellDirty() { $('smell-msg').textContent = '저장하지 않은 변경이 있습니다'; }
function renderSmells() {
  const q = params.get('sq') ?? '';
  const lv = params.get('slv') ?? '';
  syncSmellRows(); // labels added elsewhere while the page is open
  const all = [...smellRows].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const ql = q.trim().toLowerCase();
  const rows = all.filter((s) => s.orig === smellEditing || ((!ql || s.name.toLowerCase().includes(ql)) && (!lv || String(s.level) === lv)));
  const filtered = !!(q || lv);
  if (document.activeElement !== $('smell-q')) $('smell-q').value = q;
  $('smell-lv').value = lv;
  $('smell-reset').hidden = !filtered;
  // Figma 458:1301 shows no count; it appears only while a search/filter narrows the list
  $('smell-count').textContent = filtered ? `${rows.length} / 전체 ${all.length}개` : '';
  const opt = (n, cur) => `<option value="${n}" ${cur === n ? 'selected' : ''}>${esc(STATE_LABEL[n])}</option>`;
  const nameCell = (s) => {
    if (s.orig === smellEditing) {
      return `<input class="name-input" data-orig="${esc(s.orig)}" value="${esc(s.name)}" maxlength="40" aria-label="${esc(s.name)} 새 이름" enterkeyhint="done">`;
    }
    const renamed = s.name !== s.orig ? ` <span class="muted small">(${esc(s.orig)})</span>` : '';
    const edit = s.demo ? '<span class="tag-demo">시연</span>'
      : `<button type="button" class="icon-btn js-rename" data-orig="${esc(s.orig)}" aria-label="${esc(s.name)} 이름 바꾸기" title="이름 바꾸기">${icon('pencil')}</button>`;
    return `<span class="name">${esc(s.name)}${renamed}</span>${edit}`;
  };
  $('smell-list').innerHTML = rows.length
    ? rows.map((s) => `<li class="smell-row"><b>위험 등급</b><span class="divider" aria-hidden="true"></span>
        <select class="bare-select" data-orig="${esc(s.orig)}" aria-label="${esc(s.name)} 위험 등급">${[1, 2, 3].map((n) => opt(n, s.level)).join('')}</select>
        ${nameCell(s)}</li>`).join('')
    : `<li class="empty muted">${filtered ? '조건에 맞는 냄새가 없습니다' : '저장된 냄새가 없습니다. 상세 정보에서 라벨을 붙이면 여기에 나옵니다.'}</li>`;
  const input = $('smell-list').querySelector('.name-input');
  if (input && document.activeElement !== input) { input.focus(); input.select(); }
}
const rowOf = (orig) => smellRows.find((r) => r.orig === orig);
function finishRename(input, keep) {
  const row = rowOf(input.dataset.orig);
  smellEditing = null;
  if (row && keep) {
    const v = input.value.trim();
    if (!v) $('smell-msg').textContent = '이름을 비울 수 없습니다';
    else if (smellRows.some((r) => r !== row && r.name === v)) $('smell-msg').textContent = `«${v}» 은(는) 이미 있는 이름입니다`;
    else if (v !== row.name) { row.name = v; smellDirty(); }
  }
  renderSmells();
}
$('smell-list').addEventListener('change', (e) => {
  const sel = e.target.closest('select[data-orig]');
  if (!sel) return;
  rowOf(sel.dataset.orig).level = Number(sel.value);
  smellDirty();
  if (params.get('slv')) renderSmells();
});
$('smell-list').addEventListener('click', (e) => {
  const b = e.target.closest('.js-rename');
  if (!b) return;
  smellEditing = b.dataset.orig;
  renderSmells();
});
$('smell-list').addEventListener('keydown', (e) => {
  if (!e.target.matches('.name-input')) return;
  if (e.key === 'Enter') { e.preventDefault(); finishRename(e.target, true); }
  else if (e.key === 'Escape') finishRename(e.target, false);
});
$('smell-list').addEventListener('focusout', (e) => {
  // only the input being edited: a removed one can report focusout late, after another row's edit began
  if (e.target.matches('.name-input') && e.target.isConnected && e.target.dataset.orig === smellEditing) finishRename(e.target, true);
});
$('smell-q').addEventListener('input', () => { setParams({ sq: $('smell-q').value }); renderSmells(); });
$('smell-lv').addEventListener('change', () => { setParams({ slv: $('smell-lv').value }); renderSmells(); });
$('smell-reset').addEventListener('click', (e) => { e.preventDefault(); setParams({ sq: '', slv: '' }); renderSmells(); });
$('smell-save').addEventListener('click', async () => {
  const input = $('smell-list').querySelector('.name-input');
  if (input) finishRename(input, true);
  $('smell-save').disabled = true;
  try {
    // Renames: every event labelled with the old name gets the new one (labels are the source of the list).
    const renames = new Map(smellRows.filter((r) => r.name !== r.orig).map((r) => [r.orig, r.name]));
    let moved = 0;
    for (const ev of events) {
      if (ev.label && renames.has(ev.label)) { ev.label = renames.get(ev.label); await store.save(ev); moved++; }
    }
    localStorage.setItem(SMELL_LEVELS_KEY, JSON.stringify(Object.fromEntries(smellRows.map((r) => [r.name, r.level]))));
    for (const r of smellRows) r.orig = r.name;
    await reload();
    $('smell-msg').textContent = renames.size ? `저장했습니다 · 이름 ${renames.size}개 변경${moved ? `, 기록 ${moved}건 라벨 갱신` : ''}` : '저장했습니다';
  } catch (err) {
    $('smell-msg').textContent = `저장 실패: ${err.message}`;
  } finally {
    $('smell-save').disabled = false;
  }
});

// --- 알림 설정 (Figma 458:1400) ---
const fmtPct = (v) => String(Math.round(v * 10) / 10);
let cfgNow = null;
async function openSettings() {
  $('cfg-msg').textContent = '';
  $('vib-msg').textContent = '';
  cfgNow = null;
  let err = '';
  $('cfg-state').textContent = '워치 설정을 읽는 중…';
  if (MOCK) cfgNow = { ...store.config };
  else if (session) {
    try { cfgNow = await session.readConfig(); rememberStrength(cfgNow.alertStrength); } catch (e) { err = e.message; }
  }
  $('cfg-state').textContent = cfgNow ? '워치에 저장된 설정입니다'
    : err ? `설정을 읽지 못했습니다: ${err}` : '워치를 연결하면 바꿀 수 있습니다';
  const t = cfgNow?.thresholdPct;
  let idx = 2;
  if (t != null) idx = SENSITIVITY_PCT.reduce((best, v, i) => (Math.abs(v - t) < Math.abs(SENSITIVITY_PCT[best] - t) ? i : best), 0);
  $('sens-steps').innerHTML = SENSITIVITY_PCT.map((v, i) => `<label><input type="radio" name="sens" value="${i}" ${i === idx ? 'checked' : ''}>
    <span class="dot"></span><span class="cap">${i * 25}%</span></label>`).join('');
  $('strength-opts').innerHTML = [1, 2, 3, 4].map((n) => `<label><input type="radio" name="strength" value="${n}" ${cfgNow?.alertStrength === n ? 'checked' : ''}><span>${n}</span></label>`).join('');
  $('cfg-sens').disabled = $('cfg-strength').disabled = $('cfg-save').disabled = !cfgNow;
  showSens();
}
function showSens() {
  const i = Number(document.querySelector('input[name="sens"]:checked')?.value ?? 2);
  const v = SENSITIVITY_PCT[i];
  const t = cfgNow?.thresholdPct;
  const off = t != null && t !== v && !SENSITIVITY_PCT.includes(t) ? ` (워치의 지금 값 ${fmtPct(t)}% 에 가장 가까운 단계)` : '';
  $('sens-now').textContent = `가스 저항이 기준선보다 ${fmtPct(v)}% 떨어지면 주의, ${fmtPct(v * 2)}% 면 위험${off}`;
}
$('sens-steps').addEventListener('change', showSens);
// 진동 시험: the same call a live event makes, but from a tap, so Chrome's user-activation rule and a
// hidden page are ruled out. If this does not buzz either, the phone itself is muting web vibration
// (Chrome on Android skips navigator.vibrate while the ringer is on 무음; some phones also tie it to
// the touch/notification vibration strength).
function tryVibrate(n) {
  const pattern = VIBRATE_PATTERNS[n - 1];
  if (!('vibrate' in navigator)) return '이 브라우저는 진동(navigator.vibrate)을 지원하지 않습니다';
  if (!navigator.vibrate(pattern)) return 'Chrome 이 진동을 막았습니다(화면을 한 번 누른 뒤 다시 시도)';
  return `강도 ${n} 진동을 보냈습니다. 안 느껴지면 무음 모드·진동 세기 설정을 확인하세요`;
}
const pickedStrength = () => Number(document.querySelector('input[name="strength"]:checked')?.value)
  || Number(localStorage.getItem(ALERT_STRENGTH_KEY)) || DEFAULT_ALERT_STRENGTH;
$('strength-opts').addEventListener('change', () => { $('vib-msg').textContent = tryVibrate(pickedStrength()); });
$('vib-test').addEventListener('click', () => { $('vib-msg').textContent = tryVibrate(pickedStrength()); playAlert(); });
$('sens-help').textContent = '알림 민감도입니다. 오른쪽(100%)으로 갈수록 작은 변화에도 알립니다. 단계별 값은 임시값이며, 측정을 마치면 확정합니다.';
$('sens-help-btn').addEventListener('click', () => {
  const show = $('sens-help').hidden;
  $('sens-help').hidden = !show;
  $('sens-help-btn').setAttribute('aria-expanded', String(show));
});
$('cfg-save').addEventListener('click', async () => {
  const i = Number(document.querySelector('input[name="sens"]:checked')?.value);
  const alertStrength = Number(document.querySelector('input[name="strength"]:checked')?.value);
  if (!(i >= 0) || !alertStrength) {
    $('cfg-msg').textContent = '알람 임계값과 알림 강도를 모두 정하세요';
    return;
  }
  const thresholdPct = SENSITIVITY_PCT[i];
  try {
    if (MOCK) Object.assign(store.config, { thresholdPct, alertStrength });
    else await session.writeConfig({ thresholdPct, alertStrength });
    cfgNow = { thresholdPct, alertStrength };
    rememberStrength(alertStrength);
    showSens();
    $('cfg-msg').textContent = '워치에 저장했습니다';
  } catch (err) {
    $('cfg-msg').textContent = `저장 실패(워치가 범위 밖 값을 거절했을 수 있음): ${err.message}`;
  }
});

// --- 나의 찾기 (Figma 458:1634) ---
async function startFind() {
  $('find').hidden = false;
  finding = true;
  try {
    await session?.findMe(true);
  } catch (err) {
    finding = false;
    $('find').hidden = true;
    note(`나의 찾기 실패: ${err.message}`);
  }
}
async function stopFind() {
  $('find').hidden = true;
  if (!finding) return;
  finding = false;
  try { await session?.findMe(false); } catch (err) { note(`나의 찾기 멈추기 실패: ${err.message}`); }
}
for (const b of document.querySelectorAll('.js-find')) b.addEventListener('click', startFind);
$('find-stop').addEventListener('click', stopFind);

// --- demo scenes popup (빠른 설정 page) ---
let sheetAction = null;
function openSheet(bodyHtml, actionText, onAction) {
  $('sheet-body').innerHTML = bodyHtml;
  $('sheet-action').textContent = actionText;
  sheetAction = onAction;
  $('sheet').hidden = false;
  $('sheet-body').scrollTop = 0;
}
const closeSheet = () => { $('sheet').hidden = true; };
$('sheet-action').addEventListener('click', () => sheetAction?.());
$('sheet-close').addEventListener('click', closeSheet);
$('sheet').addEventListener('click', (e) => { if (e.target === $('sheet')) closeSheet(); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('match').hidden) closeMatch();
  else if (!$('sheet').hidden) closeSheet();
  else if (!$('find').hidden) stopFind();
});
$('btn-demo').addEventListener('click', () => {
  openSheet(`<h2 id="sheet-title" class="sheet-title">시연 띄우기</h2>
    <p class="muted small">발표용 화면입니다. 워치와 앱에 «시연» 표시가 붙습니다.</p>
    <ul class="smell-list">${Object.entries(DEMO_SCENES).map(([n, s]) => `<li class="smell">
      <span class="smell-icon">${icon(s.icon)}</span>
      <span class="grow"><b>${esc(s.name)}</b> <span class="lv lv-${s.level}">${esc(STATE_LABEL[s.level])}</span></span>
      <button type="button" class="btn-accent small" data-scene="${n}">워치에 띄우기</button></li>`).join('')}</ul>`, '닫기', closeSheet);
  $('sheet-body').querySelector('.smell-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-scene]');
    if (!b) return;
    const n = Number(b.dataset.scene);
    try {
      if (MOCK) await onEvent(store.addDemo(n), true);
      else await session.demo(n);
      closeSheet();
    } catch (err) {
      note(`시연 실패: ${err.message}`);
    }
  });
});

// --- 빠른 설정 (no Figma screen: watch name, connect/disconnect, battery, demo) ---
const WATCH_NAME_KEY = 'synapse.watchName';
function renderDevice() {
  const connected = MOCK || !!session;
  $('watch-name').textContent = localStorage.getItem(WATCH_NAME_KEY) || '사용자의 시계';
  $('device-model').textContent = MOCK ? '미리보기' : session ? session.device.name || 'Synapse' : '연결 안 됨';
  $('battery').innerHTML = battery == null ? '—' : `${battery}<small>%</small>`;
  for (const b of document.querySelectorAll('.js-find')) b.disabled = !connected;
  $('btn-demo').disabled = !connected;
  for (const el of document.querySelectorAll('.js-conn')) {
    el.textContent = connected ? '핸드폰과 연결되어 있습니다' : reconnecting ? '연결이 끊겨 다시 연결하는 중…' : '워치와 연결되어 있지 않습니다';
  }
  for (const b of document.querySelectorAll('.js-connect')) b.textContent = session ? '연결 끊기' : reconnecting ? '다시 연결 멈추기' : '워치 연결';
  $('tab-home').querySelector('.js-connect').hidden = MOCK; // shows «연결 끊기» while connected
}
$('btn-rename').addEventListener('click', () => {
  const v = prompt('시계 이름', $('watch-name').textContent);
  if (v === null) return;
  if (v.trim()) localStorage.setItem(WATCH_NAME_KEY, v.trim()); else localStorage.removeItem(WATCH_NAME_KEY);
  renderDevice();
});

// --- BLE ---
function onLive(l) {
  live = l;
  renderHome();
  // While a real event is open, the largest live drop is the event's peak so far (the watch only
  // sends EVENT at open, escalation and close), so the estimate can firm up as the drop grows.
  if (matchEv?.open && (l.state === 2 || l.state === 3)) {
    matchLast = l.dropPct;
    matchPeak = Math.max(matchPeak, l.dropPct);
    updateMatch();
  }
}

// --- 냄새 알림 (추정) popup ---
let matchEv = null;       // the real event the popup is about
let matchPeak = 0;        // its largest drop so far (%)
let matchLast = 0;        // latest live drop while it is open (%)
let matchDismissed = false;
function trackMatch(ev, fresh) {
  if (fresh || !matchEv || keyOf(matchEv) !== keyOf(ev)) { matchPeak = 0; matchLast = 0; matchDismissed = false; }
  matchEv = ev;
  matchPeak = ev.open ? Math.max(matchPeak, ev.peakDropPct) : ev.peakDropPct; // close = confirmed peak
  if (ev.open && !matchLast) matchLast = ev.peakDropPct; // no live sample yet: still at the opening drop
  updateMatch();
}
function updateMatch() {
  if (!matchEv) return;
  const m = matchFor(matchEv, events, matchPeak);
  if ($('match').hidden) {
    // Compare only once the drop has passed its peak (or the event closed): while it is still
    // growing, an early small drop would look like a milder smell (e.g. ethanol at 15 % ≈ coffee).
    const pastPeak = !matchEv.open || matchLast <= matchPeak * MATCH_PAST_PEAK;
    if (!m || matchDismissed || !pastPeak) return;
    $('match').hidden = false;
  }
  renderMatch(m);
}
function renderMatch(m) {
  const ev = matchEv;
  const lv = ev.level;
  const cur = matchPeak;
  const scale = Math.max(10, cur, m?.peakPct ?? 0);
  const bar = (v) => `<span class="cmp-bar"><i style="width:${Math.min(100, (v / scale) * 100).toFixed(1)}%"></i></span>`;
  $('match-body').innerHTML = m ? `
    <span class="badges"><span class="lv lv-${lv}">${esc(STATE_LABEL[lv])}</span><span class="tag-est">추정</span></span>
    <span class="match-icon lv-bg-${lv}">${icon('sparkles')}</span>
    <h2 id="match-title" class="match-title"><b>${esc(m.label)}</b> 냄새일 수 있어요</h2>
    <p id="match-sub" class="match-sub">저장한 «${esc(m.label)}» 기록과 가스 저항이 비슷하게 떨어졌어요.</p>
    <div class="cmp">
      <div class="cmp-row"><span>이번 감지 최대 하락률</span><b>${fmtPct(cur)}%</b>${bar(cur)}</div>
      <div class="cmp-row ref"><span>«${esc(m.label)}» 기록 평균 (${m.n}건)</span><b>${fmtPct(m.peakPct)}%</b>${bar(m.peakPct)}</div>
    </div>
    ${ev.open ? '<p class="match-live">측정 중이라 결과가 바뀔 수 있어요</p>' : ''}
    <p class="match-note">워치는 냄새 종류를 직접 알지 못합니다. 하락 폭만 비교한 추정이니 주변을 꼭 확인하세요.</p>`
    : `
    <span class="badges"><span class="lv lv-${lv}">${esc(STATE_LABEL[lv])}</span></span>
    <span class="match-icon lv-bg-${lv}">${icon(lv === 3 ? 'triangle-alert' : 'wind')}</span>
    <h2 id="match-title" class="match-title">새로운 냄새</h2>
    <p id="match-sub" class="match-sub">하락률이 ${fmtPct(cur)}% 까지 커져 저장한 냄새와 비슷하지 않아요.</p>
    <p class="match-note">상세 정보에서 라벨을 붙이면 다음에 비교할 수 있어요.</p>`;
}
function closeMatch() {
  $('match').hidden = true;
  matchDismissed = true;
}
$('match-ok').addEventListener('click', closeMatch);
$('match-detail').addEventListener('click', () => {
  const ev = matchEv;
  closeMatch();
  if (ev) openPage('detail', { ev: keyOf(ev) });
});
$('match').addEventListener('click', (e) => { if (e.target === $('match')) closeMatch(); });
function rememberStrength(n) {
  if (n >= 1 && n <= 4) localStorage.setItem(ALERT_STRENGTH_KEY, String(n));
}
function vibratePattern() {
  const n = Number(localStorage.getItem(ALERT_STRENGTH_KEY)) || DEFAULT_ALERT_STRENGTH;
  return VIBRATE_PATTERNS[Math.min(4, Math.max(1, n)) - 1];
}
// Alert sound on the phone (the watch has no speaker fitted, CLAUDE.md decision 4). Chrome lets it play
// once the user has tapped the page (e.g. the connect button); a refusal is reported, not thrown.
const alertSound = new Audio('assets/alert.mp3');
alertSound.preload = 'auto';
function playAlert() {
  alertSound.currentTime = 0;
  return alertSound.play().then(() => true, () => false);
}
async function onEvent(ev, isNew) {
  // Vibrate once, when a live (not replayed) event first arrives, with the 알림 강도 pattern.
  // Location: step 5 (Kakao).
  const fresh = isNew && !ev.replay;
  if (fresh && navigator.vibrate && !navigator.vibrate(vibratePattern())) note('Chrome 이 진동을 막았습니다 — 알림 설정의 «진동 시험» 으로 확인하세요');
  if (fresh) playAlert().then((ok) => { if (!ok) note('Chrome 이 알림음을 막았습니다 — 화면을 한 번 누른 뒤 «진동 시험» 으로 확인하세요'); });
  await reload();
  if (fresh) openPage('recent');
  // ble.js passes the raw packet (no storeId); the stored copy is the newest with this seq + start time.
  const stored = events.find((e) => e.seq === ev.seq && e.startUtc === ev.startUtc);
  if (stored && !stored.demo && !ev.replay) trackMatch(stored, fresh);
}
function setConnected(on) {
  if (!on) { finding = false; live = null; $('find').hidden = true; }
  renderDevice();
  renderHome();
}
// Auto-reconnect: a drop the user did not ask for (e.g. 12-15 ethanol test, reason 520) retries the
// same watch with backoff; the sync on reconnect then picks up whatever the watch closed meanwhile.
const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 15000, 30000];
const bleHandlers = {
  onLive, onEvent, onNote: note,
  onBattery: (pct) => { battery = pct; renderHome(); renderDevice(); },
  onDisconnect: () => {
    const unexpected = !!session; // a user disconnect clears session first
    session = null;
    setConnected(false);
    if (unexpected) scheduleReconnect(0);
  },
};
function stopReconnect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  reconnecting = false;
  renderDevice();
}
function scheduleReconnect(attempt) {
  if (attempt >= RECONNECT_DELAYS_MS.length) {
    stopReconnect();
    note('워치와 다시 연결하지 못했습니다. «워치 연결» 을 눌러 주세요.');
    return;
  }
  reconnecting = true;
  renderDevice();
  reconnectTimer = setTimeout(async () => {
    if (!reconnecting) return;
    try {
      const s = await ble.open(device, bleHandlers);
      if (!reconnecting) { s.disconnect(); return; } // cancelled while connecting
      session = s;
      stopReconnect();
      setConnected(true);
      note('워치와 다시 연결되었습니다');
      await reload();
    } catch {
      if (reconnecting) scheduleReconnect(attempt + 1);
    }
  }, RECONNECT_DELAYS_MS[attempt]);
}
for (const btn of document.querySelectorAll('.js-connect')) {
  btn.addEventListener('click', async () => {
    if (MOCK) { note('미리보기 모드에서는 연결하지 않습니다'); return; }
    if (reconnecting) { stopReconnect(); return; } // button reads «다시 연결 멈추기»
    if (session) { const s = session; session = null; s.disconnect(); setConnected(false); return; }
    if (!ble.isSupported()) { note('이 브라우저는 Web Bluetooth 를 지원하지 않습니다. Android Chrome 에서 여세요.'); return; }
    for (const b of document.querySelectorAll('.js-connect')) b.disabled = true;
    for (const el of document.querySelectorAll('.js-conn')) el.textContent = '연결 중…';
    try {
      session = await ble.connect(bleHandlers);
      device = session.device;
      setConnected(true);
      await reload();
    } catch (e) {
      session = null;
      setConnected(false);
      if (e.name !== 'NotFoundError') note(`연결 실패: ${e.message}`); // NotFoundError = user closed the chooser
    } finally {
      for (const b of document.querySelectorAll('.js-connect')) b.disabled = false;
    }
  });
}

// --- installable PWA: service worker + «홈 화면에 앱 설치» tile on 빠른 설정 ---
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; $('btn-install').hidden = false; });
window.addEventListener('appinstalled', () => { installPrompt = null; $('btn-install').hidden = true; note('홈 화면에 Synapse 앱을 설치했습니다'); });
$('btn-install').addEventListener('click', async () => {
  if (!installPrompt) return;
  const p = installPrompt;
  installPrompt = null;
  $('btn-install').hidden = true;
  await p.prompt();
});

renderDevice();
await reload();
route();
setInterval(renderHome, 60_000); // keep "N분 전" fresh

// ?mock=1&sim=30 : simulate a real detection whose drop climbs to 30 % and then closes, to preview
// the 냄새 알림 (추정) popup without a watch. Mock data only, nothing written to IndexedDB.
if (MOCK && params.has('sim')) {
  const target = Number(params.get('sim')) || 30;
  setTimeout(async () => {
    const e = store.addReal(Math.round(target / 8 * 10) / 10); // opens at the first rising sample
    await onEvent(e, true);
    const drops = [1, 2, 3, 4, 5, 6, 7, 8, 7.6, 7].map((i) => Math.round(target * i / 8 * 10) / 10); // rise, then recover
    for (const d of drops) {
      await new Promise((r) => setTimeout(r, 500));
      onLive({ ...store.live, state: target >= 20 ? 3 : 2, dropPct: d });
    }
    await new Promise((r) => setTimeout(r, 1500));
    await store.save({ ...e, open: false, peakDropPct: target, level: target >= 20 ? 3 : 2, durationS: 95 });
    await onEvent({ ...e, open: false, peakDropPct: target }, false);
  }, 800);
}
