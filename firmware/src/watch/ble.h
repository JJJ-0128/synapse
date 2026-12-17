#pragma once
#include <stdint.h>
#include "sensor.h"

// GATT server for docs/ble-protocol.md v1. Call ble_poll() from loop(): NimBLE callbacks only
// queue work, and everything that touches LVGL or sends replays runs there.
struct BleHandlers {
  void (*onDemo)(uint8_t scene);  // 0 = close the demo card
  void (*onFindMe)(bool on);
};

void ble_begin(const BleHandlers &h);
void ble_poll();
bool ble_connected();
const char *ble_name();

void ble_send_live(const SensorReading &r, uint32_t baselineOhm, int16_t dropX10, uint8_t state, uint8_t flags);
void ble_set_battery(uint8_t pct);
// Stores a finished event and notifies it. Returns its seq.
uint32_t ble_add_event(uint8_t level, uint16_t peakDropX10, uint32_t baselineOhm, uint16_t durationS, uint8_t demoScene);
// Real detection (docs §2.3): open = notify with OPEN (not stored), update = notify again (same seq),
// close = store with the final values and notify without OPEN.
void ble_event_open(uint8_t level, uint16_t peakDropX10, uint32_t baselineOhm);
void ble_event_update(uint8_t level, uint16_t peakDropX10, uint16_t durationS);
void ble_event_close(uint8_t level, uint16_t peakDropX10, uint16_t durationS);
void ble_set_warming(bool on);  // INFO flag bit1
uint16_t ble_threshold_x10();
uint8_t ble_alert_strength();

// Wall clock from SET_TIME (no RTC yet). false until the app has set it once since boot.
bool clock_now_utc(uint32_t &utc);
