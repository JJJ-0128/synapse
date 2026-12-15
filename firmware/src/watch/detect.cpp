// Rule-based detection: warm-up -> moving baseline -> drop % minus a humidity allowance -> caution / danger.
// See config.h for the parameters and where each value comes from.
#include "detect.h"
#include <math.h>
#include "config.h"

namespace {

struct Sample {
  float gas, hum;
};

const uint16_t WARM_N = WARMUP_WINDOW * 2;
Sample warmBuf[WARM_N];
uint16_t warmCount = 0, warmHead = 0;
bool warming = true;
uint32_t startMs = 0;

float base = 0, humBase = 0;
float humRise[HUM_WINDOW];
uint8_t humCount = 0, humHead = 0;

bool evOpen = false;
uint32_t evStartMs = 0;
uint8_t evLevel = 0;
float evPeak = 0;
uint8_t confirmN = 0, closeN = 0;

const Sample &warmAt(uint16_t i) { return warmBuf[(warmHead + WARM_N - warmCount + i) % WARM_N]; }

// true once the two halves of the buffer agree; sets the baselines from the newer half
bool warmStep(float gas, float hum, uint32_t nowMs) {
  warmBuf[warmHead] = {gas, hum};
  warmHead = (warmHead + 1) % WARM_N;
  if (warmCount < WARM_N) warmCount++;
  if (nowMs - startMs < WARMUP_MIN_MS || warmCount < WARM_N) return false;
  float older = 0, newer = 0, hum2 = 0;
  for (uint16_t i = 0; i < WARMUP_WINDOW; i++) {
    older += warmAt(i).gas;
    newer += warmAt(WARMUP_WINDOW + i).gas;
    hum2 += warmAt(WARMUP_WINDOW + i).hum;
  }
  older /= WARMUP_WINDOW;
  newer /= WARMUP_WINDOW;
  if (older <= 0 || fabsf(newer - older) / older >= WARMUP_STABLE_FRAC) return false;
  base = newer;
  humBase = hum2 / WARMUP_WINDOW;
  return true;
}

void fillEvent(DetectOut &o, uint32_t nowMs) {
  o.level = evLevel;
  o.peakDropX10 = evPeak <= 0 ? 0 : (uint16_t)lroundf(fminf(evPeak, 100.0f) * 10);
  o.durationS = (uint16_t)((nowMs - evStartMs) / 1000);
}

}  // namespace

void detect_begin(uint32_t nowMs) {
  startMs = nowMs;
  warming = true;
  warmCount = warmHead = 0;
  humCount = humHead = 0;
  evOpen = false;
  confirmN = closeN = 0;
}

DetectOut detect_step(float gas, float hum, uint32_t nowMs, uint16_t thresholdX10) {
  DetectOut o = {};
  if (warming) {
    if (!warmStep(gas, hum, nowMs)) {
      uint32_t el = nowMs - startMs;
      o.state = ST_WARMUP;
      o.warmPct = el >= WARMUP_TYPICAL_MS ? 99 : (uint8_t)(el * 100 / WARMUP_TYPICAL_MS);
      return o;
    }
    warming = false;
    o.state = ST_NORMAL;
    o.baselineOhm = (uint32_t)base;
    o.change = DC_WARM_DONE;
    return o;
  }

  float thr = thresholdX10 / 10.0f;
  humRise[humHead] = fmaxf(0, hum - humBase);
  humHead = (humHead + 1) % HUM_WINDOW;
  if (humCount < HUM_WINDOW) humCount++;
  float rise = 0;
  for (uint8_t i = 0; i < humCount; i++) rise = fmaxf(rise, humRise[i]);

  float drop = (base - gas) / base * 100;
  float excess = drop - HUM_DROP_PER_PCT * rise;  // drop not explained by humidity
  o.dropX10 = (int16_t)lroundf(fmaxf(-3000, fminf(3000, drop * 10)));

  if (evOpen) {
    o.frozen = true;
    if (drop > evPeak) evPeak = drop;
    if (excess >= 2 * thr && evLevel < ST_DANGER) {
      evLevel = ST_DANGER;
      o.change = DC_ESCALATE;
    }
    closeN = excess < thr / 2 ? closeN + 1 : 0;
    bool tooLong = nowMs - evStartMs >= EVENT_MAX_MS;
    fillEvent(o, nowMs);
    if (closeN >= CLOSE_SAMPLES || tooLong) {
      if (tooLong) {  // the air itself changed: start over from here
        base = gas;
        humBase = hum;
      }
      evOpen = false;
      closeN = 0;
      o.change = DC_CLOSE;
      o.state = ST_NORMAL;
    } else {
      o.state = evLevel;
    }
  } else {
    confirmN = excess >= thr ? confirmN + 1 : 0;
    if (confirmN >= CONFIRM_SAMPLES) {
      evOpen = true;
      evStartMs = nowMs;
      evLevel = excess >= 2 * thr ? ST_DANGER : ST_CAUTION;
      evPeak = drop;
      confirmN = 0;
      o.frozen = true;
      o.change = DC_OPEN;
      o.state = evLevel;
      fillEvent(o, nowMs);
    } else {
      bool hold = drop >= thr;  // over the threshold, but humidity explains it (or not confirmed yet)
      o.state = hold && excess < thr ? ST_HOLD : ST_NORMAL;
      o.frozen = hold || fabsf(hum - humBase) >= HUM_FREEZE_PCT;
      if (!o.frozen) base += BASELINE_ALPHA * (gas - base);
      humBase += BASELINE_ALPHA * (hum - humBase);
    }
  }
  o.baselineOhm = (uint32_t)base;
  return o;
}
