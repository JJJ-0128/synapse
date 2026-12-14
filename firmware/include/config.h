// Synapse firmware settings. BLE constants mirror docs/ble-protocol.md (source of truth)
// and app/config.js - change all three together.
#pragma once
#include <stdint.h>

// ---- BLE (docs/ble-protocol.md §2) ----
#define SYN_UUID(x) "b02d" x "-6593-482b-9bf6-3644152c98dc"
#define BLE_UUID_SERVICE SYN_UUID("0001")
#define BLE_UUID_INFO    SYN_UUID("0002")
#define BLE_UUID_LIVE    SYN_UUID("0003")
#define BLE_UUID_EVENT   SYN_UUID("0004")
#define BLE_UUID_CONTROL SYN_UUID("0005")
#define BLE_UUID_CONFIG  SYN_UUID("0006")
#define BLE_UUID_TRACE   SYN_UUID("0007")

static const uint8_t PROTO_VERSION = 1;
static const uint8_t CONFIG_VERSION = 1;

enum : uint8_t { OP_SET_TIME = 0x01, OP_SYNC_FROM = 0x02, OP_FIND_ME = 0x03, OP_DEMO = 0x04, OP_SELECT_TRACE = 0x05 };
enum : uint8_t { ST_WARMUP = 0, ST_NORMAL = 1, ST_CAUTION = 2, ST_DANGER = 3, ST_HOLD = 4, ST_SENSOR_ERROR = 5 };

// ---- Event store ----
// RAM only for now: store_id is drawn fresh at every boot, so the app treats each boot as a new store
// (docs §3.2) instead of silently missing events. Persistent storage comes with the detection logic.
static const uint16_t EVENT_CAPACITY = 64;
static const uint8_t TRACE_POINTS = 60;

// ---- Sensor ----
static const uint32_t SAMPLE_PERIOD_MS = 3000;
static const uint16_t HEATER_TEMP_C = 300;  // Bosch forced-mode example values (same as bring-up)
static const uint16_t HEATER_DUR_MS = 100;

// ---- User settings (CONFIG characteristic) ----
// PROVISIONAL: the caution threshold is NOT measured yet. It is only stored and shown in the app;
// no detection uses it until the substance measurements (PLAN.md S2) set the real default.
static const uint16_t DEFAULT_THRESHOLD_X10 = 100;
static const uint8_t DEFAULT_ALERT_STRENGTH = 2;
static const uint16_t THRESHOLD_X10_MIN = 10, THRESHOLD_X10_MAX = 900;

static const uint32_t BATTERY_PERIOD_MS = 60000;
static const int32_t KST_OFFSET_S = 9 * 3600;
