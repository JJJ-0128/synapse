// Preview data for ?mock=1 - lets the screens be checked in a desktop browser without a watch.
// Every value here is made up. Nothing is written to IndexedDB.

const STORE_ID = 0x4d4f434b; // "MOCK"

// Drop-rate trace: rises to the peak over ~25 s, then recovers.
function curve(peak) {
  const pts = [0, 0.2];
  for (let i = 1; i <= 8; i++) pts.push(peak * i / 8);
  for (let i = 1; i <= 30; i++) pts.push(peak * Math.exp(-i / 8));
  return { intervalS: 3, dropsPct: pts.map((v) => Math.round(v * 10) / 10) };
}

export function createStore() {
  const now = Math.floor(Date.now() / 1000);
  let seq = 0;
  const ev = (minAgo, level, peak, extra = {}) => ({
    storeId: STORE_ID, seq: ++seq, startUtc: now - minAgo * 60, level, peakDropPct: peak,
    baselineOhm: 58000, open: false, replay: false, demo: false, demoScene: 0, timeUnsynced: false,
    place: { addr: '경기도 시흥시 (예시 주소)' }, trace: curve(peak), ...extra,
  });
  const list = [
    ev(2, 3, 24.5), // levels follow a made-up 10% / 20% threshold
    ev(32, 2, 11.2, { label: '커피' }),
    ev(80, 2, 9.8, { place: { addr: '경기도 화성시 (예시 주소)' } }),
    ev(120, 2, 0, { demo: true, demoScene: 1, trace: undefined }),
    ev(150, 3, 31.0, { replay: true, label: '손소독제', place: { addr: '경기도 시흥시 (예시 주소)', approx: true } }),
  ];
  // Labels follow the drop size so the «냄새 알림 (추정)» comparison has something to find.
  const labelOf = (peak) => (peak >= 20 ? '손소독제' : peak >= 15 ? '사과' : '커피');
  for (let i = 0; i < 30; i++) {
    const peak = 10 + ((i * 7) % 20);
    list.push(ev(200 + i * 173, peak >= 20 ? 3 : 2, peak, { label: i % 5 === 2 || i % 5 === 4 ? undefined : labelOf(peak) }));
  }

  return {
    all: async () => list.map((e) => ({ ...e })),
    save: async (e) => {
      const i = list.findIndex((x) => x.seq === e.seq);
      if (i >= 0) list[i] = { ...e };
    },
    // ?sim= : a real detection that opens now (open: true), for the 냄새 알림 preview
    addReal: (peak) => {
      const e = ev(0, peak >= 20 ? 3 : 2, peak, { open: true, trace: undefined, place: undefined });
      list.unshift(e);
      return { ...e };
    },
    addDemo: (scene) => {
      const e = ev(0, 2, 0, { demo: true, demoScene: scene, trace: undefined });
      list.unshift(e);
      return e;
    },
    live: { state: 1, dropPct: 1.2, gasOhm: 57300, baselineOhm: 58000, tempC: 24.7, humPct: 43.0 },
    battery: 75,
    config: { thresholdPct: 10, alertStrength: 2 },
  };
}
