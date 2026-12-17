// Web Bluetooth client for the Synapse watch. Packet layouts: docs/ble-protocol.md.
import { BLE, OP, SYNC_TIMEOUT_MS, SYNC_RETRIES } from './config.js';
import * as db from './db.js';

const LE = true;

export function parseInfo(v) {
  return {
    protoVersion: v.getUint8(0),
    timeSynced: !!(v.getUint8(1) & 1),
    warmingUp: !!(v.getUint8(1) & 2),
    storeId: v.getUint32(2, LE),
    oldestSeq: v.getUint32(6, LE),
    newestSeq: v.getUint32(10, LE),
    capacity: v.getUint16(14, LE),
  };
}

export function parseLive(v) {
  const flags = v.getUint8(17);
  return {
    gasOhm: v.getUint32(0, LE),
    baselineOhm: v.getUint32(4, LE),
    tempC: v.getInt16(8, LE) / 100,
    humPct: v.getUint16(10, LE) / 100,
    pressHpa: v.getUint16(12, LE) / 10,
    dropPct: v.getInt16(14, LE) / 10,
    state: v.getUint8(16),
    baselineFrozen: !!(flags & 1),
    demoActive: !!(flags & 2),
    receivedAt: Date.now(),
  };
}

export function parseEvent(v) {
  const flags = v.getUint8(9);
  return {
    seq: v.getUint32(0, LE),
    startUtc: v.getUint32(4, LE), // end marker (seq 0): number of events sent
    level: v.getUint8(8),
    open: !!(flags & 1),
    replay: !!(flags & 2),
    demo: !!(flags & 4),
    timeUnsynced: !!(flags & 8),
    peakDropPct: v.getUint16(10, LE) / 10,
    baselineOhm: v.getUint32(12, LE),
    durationS: v.getUint16(16, LE),
    demoScene: v.getUint8(18),
  };
}

export function parseTrace(v) {
  const n = v.getUint8(5);
  const drops = [];
  for (let i = 0; i < n; i++) drops.push(v.getInt16(6 + 2 * i, LE) / 10);
  return { seq: v.getUint32(0, LE), intervalS: v.getUint8(4), dropsPct: drops };
}

function packConfig({ thresholdPct, alertStrength }) {
  const v = new DataView(new ArrayBuffer(4));
  v.setUint8(0, 1);
  v.setUint16(1, Math.round(thresholdPct * 10), LE);
  v.setUint8(3, alertStrength);
  return v.buffer;
}

function op(code, arg, argBytes) {
  const v = new DataView(new ArrayBuffer(1 + argBytes));
  v.setUint8(0, code);
  if (argBytes === 1) v.setUint8(1, arg);
  if (argBytes === 4) v.setUint32(1, arg, LE);
  return v.buffer;
}

export const isSupported = () => 'bluetooth' in navigator;

// handlers: onLive(live), onEvent(event, isNew), onBattery(pct), onDisconnect(), onNote(text)
// Opens the chooser (needs a user gesture), then attaches like open().
export async function connect(handlers) {
  const device = await navigator.bluetooth.requestDevice({
    filters: [{ services: [BLE.SERVICE] }],
    optionalServices: ['battery_service'],
  });
  return open(device, handlers);
}

// Connects to a device picked earlier in this page (no gesture needed), so the app can reconnect
// by itself after a drop. Handlers are set with on… properties, not addEventListener, so a
// reconnect replaces them instead of stacking a second copy on the same object.
export async function open(device, handlers) {
  device.ongattserverdisconnected = () => handlers.onDisconnect?.();
  try {
    return await attach(device, handlers);
  } catch (e) {
    if (device.gatt.connected) device.gatt.disconnect(); // half-set-up link: drop it, let the caller retry
    throw e;
  }
}

async function attach(device, handlers) {
  const server = await device.gatt.connect();
  const svc = await server.getPrimaryService(BLE.SERVICE);
  const ch = {};
  for (const k of ['INFO', 'LIVE', 'EVENT', 'CONTROL', 'CONFIG', 'TRACE']) {
    ch[k] = await svc.getCharacteristic(BLE[k]);
  }

  const info = parseInfo(await ch.INFO.readValue());
  if (info.protoVersion !== BLE.PROTO_VERSION) {
    device.gatt.disconnect();
    throw new Error(`펌웨어/앱 프로토콜 버전 불일치 (워치 ${info.protoVersion}, 앱 ${BLE.PROTO_VERSION})`);
  }

  const control = (code, arg, argBytes = 0) => ch.CONTROL.writeValueWithResponse(op(code, arg, argBytes));
  await control(OP.SET_TIME, Math.floor(Date.now() / 1000), 4);

  // lastSeq only advances over confirmed events with no gap (docs §3.2)
  const dev = (await db.get('devices', info.storeId)) ?? { storeId: info.storeId, lastSeq: 0 };
  const confirmed = new Set();
  let endMarker = null;

  async function advance() {
    let moved = false;
    while (confirmed.has(dev.lastSeq + 1)) { dev.lastSeq++; moved = true; }
    if (moved) await db.put('devices', dev);
  }

  // Handle packets strictly in arrival order: the end marker must not overtake events whose
  // IndexedDB writes are still pending, or a complete sync looks incomplete.
  let queue = Promise.resolve();
  async function handleEvent(ev) {
    if (ev.seq === 0) { endMarker?.(ev.startUtc); return; }
    const key = [info.storeId, ev.seq];
    const prev = await db.get('events', key);
    await db.put('events', { ...prev, ...ev, storeId: info.storeId, receivedAt: prev?.receivedAt ?? Date.now() });
    if (!ev.open) { confirmed.add(ev.seq); await advance(); }
    handlers.onEvent?.(ev, !prev);
  }
  ch.EVENT.oncharacteristicvaluechanged = (e) => {
    const ev = parseEvent(e.target.value); // parse now: the DataView may be reused by the next packet
    queue = queue.then(() => handleEvent(ev)).catch((err) => handlers.onNote?.(`이벤트 저장 실패: ${err.message}`));
  };
  ch.LIVE.oncharacteristicvaluechanged = (e) => handlers.onLive?.(parseLive(e.target.value));
  await ch.EVENT.startNotifications();
  await ch.LIVE.startNotifications();

  try {
    const bat = await (await server.getPrimaryService('battery_service')).getCharacteristic('battery_level');
    handlers.onBattery?.((await bat.readValue()).getUint8(0));
    bat.oncharacteristicvaluechanged = (e) => handlers.onBattery?.(e.target.value.getUint8(0));
    await bat.startNotifications();
  } catch {
    handlers.onNote?.('배터리 정보를 읽지 못했습니다');
  }

  // Sync stored events (docs §3.2)
  async function sync() {
    const now = parseInfo(await ch.INFO.readValue());
    if (now.oldestSeq > 0 && dev.lastSeq < now.oldestSeq - 1) {
      const lost = now.oldestSeq - 1 - dev.lastSeq;
      const text = `워치 저장 용량을 넘어 이벤트 ${lost}건(#${dev.lastSeq + 1}–#${now.oldestSeq - 1})이 지워져 받지 못함`;
      await db.add('notes', { at: Date.now(), text });
      handlers.onNote?.(text);
      dev.lastSeq = now.oldestSeq - 1;
      await db.put('devices', dev);
    }
    for (let attempt = 0; attempt < SYNC_RETRIES && dev.lastSeq < now.newestSeq; attempt++) {
      const done = new Promise((resolve) => {
        endMarker = resolve;
        setTimeout(() => resolve(null), SYNC_TIMEOUT_MS);
      });
      await control(OP.SYNC_FROM, dev.lastSeq, 4);
      await done;
      endMarker = null;
      await advance();
    }
    if (dev.lastSeq < now.newestSeq) {
      handlers.onNote?.(`동기화 미완료: #${dev.lastSeq + 1}–#${now.newestSeq} 를 받지 못함`);
    }
  }
  await sync();

  return {
    device,
    info,
    sync,
    findMe: (on) => control(OP.FIND_ME, on ? 1 : 0, 1),
    demo: (scene) => control(OP.DEMO, scene, 1),
    readConfig: async () => {
      const v = await ch.CONFIG.readValue();
      return { thresholdPct: v.getUint16(1, LE) / 10, alertStrength: v.getUint8(3) };
    },
    writeConfig: (cfg) => ch.CONFIG.writeValueWithResponse(packConfig(cfg)),
    readTrace: async (seq) => {
      await control(OP.SELECT_TRACE, seq, 4);
      return parseTrace(await ch.TRACE.readValue());
    },
    disconnect: () => device.gatt.disconnect(),
  };
}
