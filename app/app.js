import { STATE_LABEL, SENSOR_TEXT, DEMO_SCENES, GUIDE } from './config.js';
import * as ble from './ble.js';
import * as db from './db.js';
import { icon } from './icons.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const params = new URLSearchParams(location.search);
const MOCK = params.has('mock'); // ?mock=1 : preview with made-up data (mock.js), nothing written to IndexedDB
const TABS = ['home', 'device', 'life'];
const PAGE = 15;

const store = MOCK
  ? (await import('./mock.js')).createStore()
  : { all: () => db.getAll('events'), save: (ev) => db.put('events', ev) };

let session = null;
let live = MOCK ? store.live : null;
let battery = MOCK ? store.battery : null;
let finding = false;
let events = []; // newest first

for (const el of document.querySelectorAll('[data-icon]')) el.outerHTML = icon(el.dataset.icon);
$('mock-banner').hidden = !MOCK;

// --- URL state (global CLAUDE.md §14 ⑤) ---
function setParams(changes) {
  for (const [k, v] of Object.entries(changes)) {
    if (v === '' || v == null) params.delete(k); else params.set(k, v);
  }
  history.replaceState(null, '', `?${params}`);
}

function showTab(name) {
  if (!TABS.includes(name)) name = 'home';
  document.body.dataset.tab = name;
  for (const t of TABS) $(`tab-${t}`).hidden = t !== name;
  for (const a of document.querySelectorAll('nav a')) {
    if (a.dataset.tab === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.title = `${$(`tab-${name}`).dataset.title} — Synapse`;
  $('main').scrollTop = 0;
}
for (const a of document.querySelectorAll('nav a')) {
  a.addEventListener('click', (e) => {
    e.preventDefault();
    setParams({ tab: a.dataset.tab });
    showTab(a.dataset.tab);
  });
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
  renderLife();
}

// --- home ---
const RING_C = 2 * Math.PI * 88;
function renderHome() {
  $('ring-value').innerHTML = battery == null ? '—' : `${battery}<small>%</small>`;
  $('ring-arc').style.strokeDasharray = RING_C;
  $('ring-arc').style.strokeDashoffset = RING_C * (1 - (battery ?? 0) / 100);

  const today = kstDay.format(new Date());
  const n = events.filter((e) => !e.demo && !e.timeUnsynced && kstDay.format(new Date(e.startUtc * 1000)) === today).length;
  $('today-count').textContent = `${n}건`;

  const connected = MOCK || !!session;
  $('sensor-state').textContent = !connected ? '연결 안 됨' : live ? SENSOR_TEXT[live.state] ?? `알 수 없음(${live.state})` : '수신 대기';
  $('sensor-sub').textContent = live && connected && live.state >= 1 && live.state <= 3 ? `가스 저항 ${live.dropPct.toFixed(1)}% 하락` : '';

  const list = events.slice(0, 8);
  $('recent-cards').innerHTML = list.length
    ? list.map((ev, i) => `<button type="button" class="log-card${i === 0 ? ' first' : ''}" data-key="${esc(keyOf(ev))}">
        <span class="log-card-title">${esc(title(ev))}</span>${icon(evIcon(ev), 'log-card-icon')}${badges(ev)}
        <span class="log-card-time">${esc(ago(ev))}</span></button>`).join('')
    : '<p class="empty-home">아직 감지 기록이 없습니다</p>';
}
$('recent-cards').addEventListener('click', (e) => {
  const card = e.target.closest('[data-key]');
  if (card) openDetail(byKey(card.dataset.key), null);
});
$('open-recent').addEventListener('click', () => openRecent());

// --- popups ---
let sheetAction = null;
let sheetEv = null;
function openSheet(bodyHtml, actionText, onAction) {
  $('sheet-body').innerHTML = bodyHtml;
  $('sheet-action').textContent = actionText;
  sheetAction = onAction;
  $('sheet').hidden = false;
  $('sheet-body').scrollTop = 0;
}
function closeSheet() {
  $('sheet').hidden = true;
  sheetEv = null;
}
$('sheet-action').addEventListener('click', () => sheetAction?.());
$('sheet-close').addEventListener('click', closeSheet);
$('sheet').addEventListener('click', (e) => { if (e.target === $('sheet')) closeSheet(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('sheet').hidden) closeSheet(); });

const logHead = (ev) => `<span class="log-bar"></span><span class="log-lines">
  <span class="log-line">${icon('clock')}<span>${esc(ago(ev))}</span></span>
  <span class="log-line strong">${icon('map-pin')}<span>${esc(place(ev))}</span></span>
  <span class="log-line">${icon('scan-search')}<span><b class="${ev.demo ? '' : 'hl'}">${esc(title(ev))}</b> 인식됨 ${badges(ev)}</span></span></span>`;

function openRecent() {
  sheetEv = null;
  const list = events.slice(0, 20);
  openSheet(`<h2 id="sheet-title" class="sheet-title">최근 로그</h2>${list.length
    ? `<ul class="log-list">${list.map((ev) => `<li><button type="button" class="log-item" data-key="${esc(keyOf(ev))}">${logHead(ev)}</button></li>`).join('')}</ul>`
    : '<p class="empty">아직 감지 기록이 없습니다</p>'}`, '확인했어요', closeSheet);
  $('sheet-body').querySelector('.log-list')?.addEventListener('click', (e) => {
    const item = e.target.closest('[data-key]');
    if (item) openDetail(byKey(item.dataset.key), 'recent');
  });
}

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
function labelForm(ev) {
  const opts = [...new Set(events.map((e) => e.label).filter(Boolean))];
  return `<div class="pill">냄새 라벨</div>
    <p class="muted small">무슨 냄새였는지 적어 두면 2단계(냄새 종류 학습)의 데이터가 됩니다.</p>
    <form id="label-form" class="form-row">
      <label class="fr-field grow"><span class="label">라벨</span><input id="label-input" list="label-options" maxlength="40" placeholder="예: 커피, 손소독제" value="${esc(ev.label ?? '')}"></label>
      <datalist id="label-options">${opts.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>
      <button type="submit" class="btn-accent small">저장</button>
    </form>
    <p id="label-msg" class="muted small" aria-live="polite"></p>`;
}

async function openDetail(ev, from) {
  if (!ev) return;
  sheetEv = ev;
  const back = from === 'recent' ? openRecent : closeSheet;
  openSheet(`<h2 id="sheet-title" hidden>상세 로그</h2>
    <div class="detail-head">${logHead(ev)}</div>
    <div class="detail-card">
      ${ev.demo ? kv('냄새(시연)', esc(scene(ev)?.name ?? '시연')) : ''}
      ${kv('위험도', badges(ev))}
      ${ev.demo ? '' : kv('하락률', `최대 ${ev.peakDropPct.toFixed(1)}%${ev.baselineOhm ? ` <span class="muted">· 기준선 ${fmtOhm(ev.baselineOhm)}</span>` : ''}`)}
      ${kv('시각', esc(fmtTime(ev, kstFull)))}
      <div class="pill">변화 그래프</div>
      <div id="trace-box">${ev.demo ? '<p class="muted small">시연 이벤트는 측정 그래프가 없습니다</p>' : traceSvg(ev.trace)}</div>
      <div class="pill">대처 방법</div>
      <ul class="guide">${(GUIDE[ev.level] ?? []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      ${ev.demo ? '<p class="muted small">시연 화면입니다. 실제로 냄새 종류를 판별한 결과가 아닙니다.</p>' : labelForm(ev)}
    </div>`, '이전으로 돌아가기', back);

  $('label-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = $('label-input').value.trim();
    if (v) ev.label = v; else delete ev.label;
    try {
      await store.save(ev);
      $('label-msg').textContent = v ? '저장했습니다' : '라벨을 지웠습니다';
      renderLife();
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
        if (sheetEv === ev) $('trace-box').innerHTML = traceSvg(ev.trace);
      } else if (sheetEv === ev) {
        $('trace-box').innerHTML = '<p class="muted small">워치에 이 이벤트의 그래프가 남아 있지 않습니다</p>';
      }
    } catch (err) {
      if (sheetEv === ev) $('trace-box').innerHTML = `<p class="muted small">그래프를 읽지 못했습니다: ${esc(err.message)}</p>`;
    }
  }
}

// --- device ---
const WATCH_NAME_KEY = 'synapse.watchName';
function renderDevice() {
  const connected = MOCK || !!session;
  $('watch-name').textContent = localStorage.getItem(WATCH_NAME_KEY) || '사용자의 시계';
  $('device-model').textContent = MOCK ? '미리보기' : session ? session.device.name || 'Synapse' : '연결 안 됨';
  $('battery').innerHTML = battery == null ? '—' : `${battery}<small>%</small>`;
  $('btn-find').disabled = !connected;
  $('btn-find').classList.toggle('active', finding);
  $('find-label').textContent = finding ? '울리는 중 · 멈추기' : '나의 찾기';
  for (const el of document.querySelectorAll('.js-conn')) el.textContent = session ? '연결됨' : '연결 안 됨';
  for (const b of document.querySelectorAll('.js-connect')) b.textContent = session ? '연결 끊기' : '워치 연결';
}
$('btn-rename').addEventListener('click', () => {
  const v = prompt('시계 이름', $('watch-name').textContent);
  if (v === null) return;
  if (v.trim()) localStorage.setItem(WATCH_NAME_KEY, v.trim()); else localStorage.removeItem(WATCH_NAME_KEY);
  renderDevice();
});
$('btn-find').addEventListener('click', async () => {
  finding = !finding;
  try {
    await session?.findMe(finding);
  } catch (err) {
    finding = false;
    note(`나의 찾기 실패: ${err.message}`);
  }
  renderDevice();
});

$('btn-smells').addEventListener('click', () => {
  const can = MOCK || !!session;
  openSheet(`<h2 id="sheet-title" class="sheet-title">냄새 목록</h2>
    <div class="pill">실제 감지</div>
    <div class="smell"><span class="smell-icon">${icon('wind')}</span><span class="grow"><b>새로운 냄새</b><br>
      <span class="muted small">가스 저항이 평소 기준선보다 떨어지면 주의·위험으로 알립니다. 1단계에서는 냄새 종류를 판별하지 않습니다.</span></span></div>
    <div class="pill">시연 냄새</div>
    <p class="muted small">발표용 화면입니다. 워치와 앱에 «시연» 표시가 붙습니다.</p>
    <ul class="smell-list">${Object.entries(DEMO_SCENES).map(([n, s]) => `<li class="smell">
      <span class="smell-icon">${icon(s.icon)}</span>
      <span class="grow"><b>${esc(s.name)}</b> <span class="lv lv-${s.level}">${esc(STATE_LABEL[s.level])}</span></span>
      <button type="button" class="btn-accent small" data-scene="${n}" ${can ? '' : 'disabled'}>워치에 띄우기</button></li>`).join('')}</ul>
    ${can ? '' : '<p class="muted small">워치를 연결하면 시연 화면을 띄울 수 있습니다.</p>'}`, '닫기', closeSheet);
  $('sheet-body').querySelector('.smell-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-scene]');
    if (!b) return;
    const n = Number(b.dataset.scene);
    try {
      if (MOCK) await onEvent(store.addDemo(n), true);
      else await session.demo(n);
    } catch (err) {
      note(`시연 실패: ${err.message}`);
    }
  });
});

$('btn-settings').addEventListener('click', async () => {
  let cfg = null;
  let err = '';
  if (MOCK) cfg = { ...store.config };
  else if (session) {
    try { cfg = await session.readConfig(); } catch (e) { err = e.message; }
  }
  const dis = cfg ? '' : 'disabled';
  openSheet(`<h2 id="sheet-title" class="sheet-title">세팅</h2>
    ${cfg ? '' : `<p class="muted small">${esc(err ? `설정을 읽지 못했습니다: ${err}` : '워치를 연결하면 바꿀 수 있습니다.')}</p>`}
    <fieldset class="field" ${dis}>
      <legend class="label">알림 강도</legend>
      <div class="seg">${[1, 2, 3, 4].map((n) => `<label><input type="radio" name="strength" value="${n}" ${cfg?.alertStrength === n ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div>
      <span class="muted small">워치 알림음의 크기와 반복 횟수입니다. 폰 진동은 앱 화면이 열려 있을 때만 울립니다.</span>
    </fieldset>
    <label class="field">
      <span class="label">주의 임계값 (가스 저항 하락률 %)</span>
      <input id="cfg-threshold" type="number" min="0.5" step="0.5" inputmode="decimal" value="${cfg?.thresholdPct ?? ''}" ${dis}>
      <span id="cfg-danger" class="muted small"></span>
    </label>
    <p id="cfg-msg" class="muted small" aria-live="polite"></p>`, cfg ? '저장' : '닫기', cfg ? saveSettings : closeSheet);
  const showDanger = () => {
    const t = Number($('cfg-threshold').value);
    $('cfg-danger').textContent = t > 0 ? `위험 = 2배 (${(t * 2).toFixed(1)}%)` : '위험 = 주의의 2배';
  };
  $('cfg-threshold').addEventListener('input', showDanger);
  showDanger();
});
async function saveSettings() {
  const thresholdPct = Number($('cfg-threshold').value);
  const alertStrength = Number($('sheet-body').querySelector('input[name="strength"]:checked')?.value);
  if (!(thresholdPct > 0) || !alertStrength) {
    $('cfg-msg').textContent = '알림 강도와 임계값을 모두 정하세요';
    return;
  }
  try {
    if (MOCK) Object.assign(store.config, { thresholdPct, alertStrength });
    else await session.writeConfig({ thresholdPct, alertStrength });
    $('cfg-msg').textContent = '워치에 저장했습니다';
  } catch (err) {
    $('cfg-msg').textContent = `저장 실패(워치가 범위 밖 값을 거절했을 수 있음): ${err.message}`;
  }
}

// --- life: full log (global CLAUDE.md §14) ---
const SORTS = {
  time: { key: (e) => (e.timeUnsynced ? null : e.startUtc), first: 'desc' },
  level: { key: (e) => e.level, first: 'desc' },
  drop: { key: (e) => (e.demo ? null : e.peakDropPct), first: 'desc' },
  label: { key: (e) => e.label || null, first: 'asc' },
};
function lifeState() {
  const sort = SORTS[params.get('sort')] ? params.get('sort') : 'time';
  const dir = ['asc', 'desc'].includes(params.get('dir')) ? params.get('dir') : SORTS[sort].first;
  return {
    q: params.get('q') ?? '', level: params.get('level') ?? '', kind: params.get('kind') ?? '',
    sort, dir, page: Math.max(1, parseInt(params.get('page'), 10) || 1),
  };
}
function lifeRows(st) {
  const q = st.q.trim().toLowerCase();
  const rows = events.filter((e) => (!st.level || String(e.level) === st.level)
    && (!st.kind || (st.kind === 'demo') === !!e.demo)
    && (!q || [title(e), e.label, place(e), STATE_LABEL[e.level]].some((s) => (s ?? '').toLowerCase().includes(q))));
  const key = SORTS[st.sort].key;
  const sign = st.dir === 'asc' ? 1 : -1;
  // stable: ties keep the newest-first base order; empty values go last
  return rows.map((e, i) => [e, i]).sort(([a, ia], [b, ib]) => {
    const va = key(a), vb = key(b);
    if (va == null || vb == null) return va == null && vb == null ? ia - ib : va == null ? 1 : -1;
    const c = typeof va === 'string' ? va.localeCompare(vb, 'ko') : va - vb;
    return c ? c * sign : ia - ib;
  }).map(([e]) => e);
}
function renderLife() {
  const st = lifeState();
  const rows = lifeRows(st);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const page = Math.min(st.page, pages);
  const slice = rows.slice((page - 1) * PAGE, page * PAGE);
  const filtered = !!(st.q || st.level || st.kind);

  if (document.activeElement !== $('f-q')) $('f-q').value = st.q;
  $('f-level').value = st.level;
  $('f-kind').value = st.kind;
  $('f-reset').hidden = !filtered;
  $('f-default-sort').hidden = st.sort === 'time' && st.dir === 'desc';
  $('life-count').textContent = rows.length
    ? `${(page - 1) * PAGE + 1}–${(page - 1) * PAGE + slice.length} / ${rows.length}건${filtered ? ` · 전체 ${events.length}건 중` : ''}`
    : filtered ? `0 / 전체 ${events.length}건` : '0건';

  for (const th of document.querySelectorAll('#tab-life th[data-sort]')) {
    const on = th.dataset.sort === st.sort;
    th.setAttribute('aria-sort', on ? (st.dir === 'asc' ? 'ascending' : 'descending') : 'none');
    const ind = th.querySelector('.sort-ind');
    ind.textContent = on ? (st.dir === 'asc' ? '▲' : '▼') : '⇅';
    ind.classList.toggle('on', on);
  }
  $('life-rows').innerHTML = slice.length
    ? slice.map((e) => `<tr tabindex="0" data-key="${esc(keyOf(e))}">
        <td class="nowrap">${esc(fmtTime(e))}</td><td>${badges(e)}</td>
        <td class="num">${e.demo ? '<span class="muted">—</span>' : `${e.peakDropPct.toFixed(1)}%`}</td>
        <td>${e.label ? esc(e.label) : '<span class="muted">—</span>'}</td></tr>`).join('')
    : `<tr><td colspan="4" class="muted">${filtered ? '조건에 맞는 기록이 없습니다' : '아직 감지 기록이 없습니다'}</td></tr>`;
  $('pager').hidden = pages <= 1;
  $('pg-info').textContent = `${page} / ${pages}`;
  $('pg-prev').disabled = page <= 1;
  $('pg-next').disabled = page >= pages;
}
function lifeChange(changes) {
  setParams({ ...changes, page: changes.page ?? '' });
  renderLife();
  if (!('page' in changes)) return;
  const top = $('life-sticky').offsetHeight; // keep the table head in view after paging
  if ($('main').scrollTop > top) $('main').scrollTop = 0;
}
$('f-q').addEventListener('input', () => lifeChange({ q: $('f-q').value }));
$('f-level').addEventListener('change', () => lifeChange({ level: $('f-level').value }));
$('f-kind').addEventListener('change', () => lifeChange({ kind: $('f-kind').value }));
$('f-reset').addEventListener('click', (e) => { e.preventDefault(); lifeChange({ q: '', level: '', kind: '' }); });
$('f-default-sort').addEventListener('click', (e) => { e.preventDefault(); lifeChange({ sort: '', dir: '' }); });
for (const th of document.querySelectorAll('#tab-life th[data-sort]')) {
  th.querySelector('button').addEventListener('click', () => {
    const st = lifeState();
    const s = th.dataset.sort;
    const dir = s === st.sort ? (st.dir === 'asc' ? 'desc' : 'asc') : SORTS[s].first;
    lifeChange(s === 'time' && dir === 'desc' ? { sort: '', dir: '' } : { sort: s, dir });
  });
}
$('pg-prev').addEventListener('click', () => lifeChange({ page: String(lifeState().page - 1) }));
$('pg-next').addEventListener('click', () => lifeChange({ page: String(lifeState().page + 1) }));
const openRow = (e) => { const tr = e.target.closest('tr[data-key]'); if (tr) openDetail(byKey(tr.dataset.key), null); };
$('life-rows').addEventListener('click', openRow);
$('life-rows').addEventListener('keydown', (e) => { if (e.key === 'Enter') openRow(e); });
new ResizeObserver(() => {
  const h = $('life-sticky').offsetHeight;
  if (h) $('tab-life').style.setProperty('--filter-h', `${h}px`);
}).observe($('life-sticky'));

// CSV: the current filter and sort. Demo events are left out unless the "시연" filter is chosen
// (docs/ble-protocol.md §3.4). UTF-8 BOM so Excel reads Korean.
const BOM = String.fromCharCode(0xfeff);
$('btn-csv').addEventListener('click', () => {
  const st = lifeState();
  const all = lifeRows(st);
  const rows = st.kind === 'demo' ? all : all.filter((e) => !e.demo);
  const cell = (v) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ['time_kst', 'time_utc', 'level', 'peak_drop_pct', 'baseline_ohm', 'label', 'lat', 'lon', 'address', 'location_approx', 'demo', 'demo_scene', 'replay', 'time_unsynced'];
  const lines = rows.map((e) => [
    e.timeUnsynced ? '' : kstIso.format(new Date(e.startUtc * 1000)),
    e.timeUnsynced ? '' : new Date(e.startUtc * 1000).toISOString(),
    STATE_LABEL[e.level], e.demo ? '' : e.peakDropPct, e.baselineOhm ?? '', e.label ?? '',
    e.place?.lat ?? '', e.place?.lon ?? '', e.place?.addr ?? '', e.place?.approx ? 1 : 0,
    e.demo ? 1 : 0, e.demo ? scene(e)?.name ?? e.demoScene : '', e.replay ? 1 : 0, e.timeUnsynced ? 1 : 0,
  ].map(cell).join(','));
  const blob = new Blob([BOM + [head.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `synapse-log-${kstIso.format(new Date()).replace(/[-:]/g, '').replace(' ', '-').slice(0, 13)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  const skipped = all.length - rows.length;
  $('life-msg').textContent = `${rows.length}건을 내보냈습니다${skipped ? ` (시연 ${skipped}건 제외)` : ''}`;
});

// --- BLE ---
function onLive(l) {
  live = l;
  renderHome();
}
async function onEvent(ev, isNew) {
  // Vibrate once, when a live (not replayed) event first arrives. Location: step 5 (Kakao).
  const fresh = isNew && !ev.replay;
  if (fresh && navigator.vibrate) navigator.vibrate([400, 200, 400]);
  await reload();
  if (fresh) openRecent();
}
function setConnected(on) {
  if (!on) { finding = false; live = null; }
  renderDevice();
  renderHome();
}
for (const btn of document.querySelectorAll('.js-connect')) {
  btn.addEventListener('click', async () => {
    if (MOCK) { note('미리보기 모드에서는 연결하지 않습니다'); return; }
    if (session) { session.disconnect(); return; }
    if (!ble.isSupported()) { note('이 브라우저는 Web Bluetooth 를 지원하지 않습니다. Android Chrome 에서 여세요.'); return; }
    for (const b of document.querySelectorAll('.js-connect')) b.disabled = true;
    for (const el of document.querySelectorAll('.js-conn')) el.textContent = '연결 중…';
    try {
      session = await ble.connect({
        onLive, onEvent, onNote: note,
        onBattery: (pct) => { battery = pct; renderHome(); renderDevice(); },
        onDisconnect: () => { session = null; setConnected(false); },
      });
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

showTab(params.get('tab'));
renderDevice();
await reload();
setInterval(renderHome, 60_000); // keep "N분 전" fresh
