// «저장된 냄새와 비슷해요 (추정)»: compares a real detection with the events the user labelled.
// The watch does not know the smell (CLAUDE.md Constraints 2). This only compares how far the gas
// resistance dropped (peak drop %) with the labelled records, so every result is shown as an estimate.
import { MATCH_MIN_RATIO } from './config.js';

const keyOf = (ev) => `${ev.storeId}:${ev.seq}`;

// One profile per label: closed, real (non-demo) labelled events, the event being judged left out.
export function profiles(events, exclude) {
  const m = new Map();
  for (const e of events) {
    if (e.demo || e.open || !e.label || !(e.peakDropPct > 0)) continue;
    if (exclude && keyOf(e) === keyOf(exclude)) continue;
    const p = m.get(e.label) ?? { label: e.label, n: 0, sum: 0 };
    p.n++;
    p.sum += e.peakDropPct;
    m.set(e.label, p);
  }
  return [...m.values()].map((p) => ({ label: p.label, n: p.n, peakPct: p.sum / p.n }));
}

// Closest profile by peak drop, if it is within MATCH_MIN_RATIO (smaller / larger).
export function bestMatch(peakPct, list) {
  if (!(peakPct > 0)) return null;
  let best = null;
  for (const p of list) {
    const ratio = Math.min(peakPct, p.peakPct) / Math.max(peakPct, p.peakPct);
    if (ratio >= MATCH_MIN_RATIO && (!best || ratio > best.ratio)) best = { ...p, ratio };
  }
  return best;
}

export const matchFor = (ev, events, peakPct = ev.peakDropPct) =>
  ev.demo ? null : bestMatch(peakPct, profiles(events, ev));
