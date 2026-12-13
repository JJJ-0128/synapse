import { STATE_LABEL } from './config.js';
import * as ble from './ble.js';
import * as db from './db.js';

const $ = (id) => document.getElementById(id);
const TABS = ['home', 'device', 'life'];
let session = null;

// --- tabs: current tab lives in ?tab= (global CLAUDE.md §14 ⑤) ---
function showTab(name) {
  if (!TABS.includes(name)) name = 'home';
  for (const t of TABS) $(`tab-${t}`).hidden = t !== name;
  for (const a of document.querySelectorAll('nav a')) {
    if (a.dataset.tab === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.title = `${$(`tab-${name}`).dataset.title} — Synapse`;
}
for (const a of document.querySelectorAll('nav a')) {
  a.addEventListener('click', (e) => {
    e.preventDefault();
    history.replaceState(null, '', `?tab=${a.dataset.tab}`);
    showTab(a.dataset.tab);
  });
}
showTab(new URLSearchParams(location.search).get('tab'));

// --- display helpers (times shown in KST, global CLAUDE.md §5) ---
const kst = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});
const fmtTime = (ev) => (ev.timeUnsynced ? '시각 미확인' : kst.format(new Date(ev.startUtc * 1000)));
const fmtOhm = (o) => (o >= 1000 ? `${(o / 1000).toFixed(1)} kΩ` : `${o} Ω`);

function note(text) {
  const p = document.createElement('p');
  p.textContent = text;
  $('notes').prepend(p);
}

async function renderEvents() {
  const all = (await db.getAll('events')).sort((a, b) => b.startUtc - a.startUtc).slice(0, 5);
  $('recent-events').replaceChildren(...all.map((ev) => {
    const li = document.createElement('li');
    const tags = [ev.open ? '진행 중' : '', ev.demo ? '시연' : '', ev.replay ? '동기화' : ''].filter(Boolean).join(' · ');
    li.textContent = `${fmtTime(ev)} · ${STATE_LABEL[ev.level]} · 최대 ${ev.peakDropPct.toFixed(1)}%${tags ? ` (${tags})` : ''}`;
    return li;
  }));
}

function onLive(l) {
  const badge = $('live-state');
  badge.textContent = STATE_LABEL[l.state] ?? `? (${l.state})`;
  badge.className = `badge state-${l.state}`;
  $('live-drop').textContent = l.state === 0 ? '예열 중' : `${l.dropPct.toFixed(1)}%`;
  $('live-gas').textContent = fmtOhm(l.gasOhm);
  $('live-base').textContent = l.baselineOhm ? fmtOhm(l.baselineOhm) : '—';
  $('live-temp').textContent = `${l.tempC.toFixed(1)} °C`;
  $('live-hum').textContent = `${l.humPct.toFixed(1)} %`;
}

function onEvent(ev, isNew) {
  // Vibrate once, when a live (not replayed) event first arrives. Location: step 5 (Kakao).
  if (isNew && !ev.replay && navigator.vibrate) navigator.vibrate([400, 200, 400]);
  renderEvents();
}

function setConnected(on) {
  $('conn-status').textContent = on ? '연결됨' : '연결 안 됨';
  $('btn-connect').textContent = on ? '연결 끊기' : '워치 연결';
  $('btn-find').disabled = !on;
  if (!on) { finding = false; $('btn-find').textContent = '나의 찾기 (워치 소리 울리기)'; }
}

$('btn-connect').addEventListener('click', async () => {
  if (session) { session.disconnect(); return; }
  if (!ble.isSupported()) { note('이 브라우저는 Web Bluetooth 를 지원하지 않습니다. Android Chrome 에서 여세요.'); return; }
  $('btn-connect').disabled = true;
  $('conn-status').textContent = '연결 중…';
  try {
    session = await ble.connect({
      onLive, onEvent, onNote: note,
      onBattery: (pct) => { $('battery').textContent = `${pct}%`; },
      onDisconnect: () => { session = null; setConnected(false); },
    });
    const i = session.info;
    $('store-info').textContent = `#${i.oldestSeq}–#${i.newestSeq} / 최대 ${i.capacity}건`;
    setConnected(true);
  } catch (e) {
    session = null;
    setConnected(false);
    if (e.name !== 'NotFoundError') note(`연결 실패: ${e.message}`); // NotFoundError = user closed the chooser
  } finally {
    $('btn-connect').disabled = false;
  }
});

let finding = false;
$('btn-find').addEventListener('click', async () => {
  finding = !finding;
  await session?.findMe(finding);
  $('btn-find').textContent = finding ? '소리 멈추기' : '나의 찾기 (워치 소리 울리기)';
});

renderEvents();
