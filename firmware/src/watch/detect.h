#pragma once
#include <stdint.h>

// Rule-based detection (CLAUDE.md decision 2). Pure logic: no Arduino, no I/O.
// Same rules as the JS replay recorded in PLAN.md (2026-12-15); parameters in config.h.
enum DetectChange : uint8_t { DC_NONE, DC_WARM_DONE, DC_OPEN, DC_ESCALATE, DC_CLOSE };

struct DetectOut {
  uint8_t state;         // ST_* (config.h)
  uint32_t baselineOhm;  // 0 while warming up
  int16_t dropX10;       // drop vs baseline x10 (%), positive = resistance went down; 0 while warming up
  bool frozen;           // baseline not updated this sample
  uint8_t warmPct;       // warm-up ring progress (estimate)
  DetectChange change;
  uint8_t level;         // event level (ST_CAUTION / ST_DANGER) while open, and on DC_CLOSE
  uint16_t peakDropX10, durationS;
};

void detect_begin(uint32_t nowMs);
DetectOut detect_step(float gasOhm, float humPct, uint32_t nowMs, uint16_t thresholdX10);
