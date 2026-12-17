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
// Caution threshold = drop % not explained by humidity; danger = 2x. Default 10 % from the 2026-12-15 replay
// of docs/measurements/*.csv (PLAN.md): room air 35 min + the apple/coffee/ethanol session 41 min -> no alert
// outside ethanol, apple/coffee 6 runs -> 0, ethanol -> danger 3 s after the response began. Every app stop (5-20 %) gave the same apple/coffee/room-air result.
static const uint16_t DEFAULT_THRESHOLD_X10 = 100;
static const uint8_t DEFAULT_ALERT_STRENGTH = 2;
static const uint16_t THRESHOLD_X10_MIN = 10, THRESHOLD_X10_MAX = 900;

// ---- Detection (detect.cpp) ----
// Warm-up ends when two back-to-back 2.5 min windows of gas resistance differ by < 3 %, but not before 5 min.
// One cold start (2026-12-14) took ~25 min to flatten; that figure only drives the progress ring.
// The stability rule was replayed on already-warm data only - a cold start is not verified yet.
static const uint8_t WARMUP_WINDOW = 50;  // samples per window (50 x 3 s)
static const uint32_t WARMUP_MIN_MS = 5 * 60000UL;
static const float WARMUP_STABLE_FRAC = 0.03f;
static const uint32_t WARMUP_TYPICAL_MS = 25 * 60000UL;
// Moving baseline (EMA, ~10 min at 3 s) of gas resistance and humidity. The gas baseline is frozen during an
// event, while the drop is at/over the threshold, and while humidity is >= HUM_FREEZE_PCT off its baseline.
static const float BASELINE_ALPHA = 0.005f;
static const float HUM_FREEZE_PCT = 3.0f;
// Humidity correction: drop explained by humidity = HUM_DROP_PER_PCT x (highest humidity rise in the last
// HUM_WINDOW samples). Measured 2026-12-15: apple/coffee <= 1.4 % drop per %p, ethanol ~6 %/%p.
// The window covers gas recovering slower than humidity after an apple was removed (~40 s).
static const float HUM_DROP_PER_PCT = 2.0f;
static const uint8_t HUM_WINDOW = 20;
// Event rules (design values, checked only by the replay): open after 2 samples over the threshold,
// close after 10 samples (30 s) under half of it, force-close and re-baseline after 15 min
// (ethanol was still -6.5 % 9 min after removal). No new event while one is open (re-alert suppression).
static const uint8_t CONFIRM_SAMPLES = 2;
static const uint8_t CLOSE_SAMPLES = 10;
static const uint32_t EVENT_MAX_MS = 15 * 60000UL;

// ---- Alert sound (audio.cpp) ----
// The board has the ES8311 codec + amp but no speaker fitted (2-pin connector empty, 2026-12-17); the
// student chose not to add one, so these play into nothing until a speaker is plugged in. Codec init is
// checked on the device (# audio ES8311: ok), the sound itself never was.
// Alert strength 1..4 (app «알림 강도»; the watch has no vibration motor) = codec volume + how many times
// the beep group repeats. Design values, to be tuned by ear on the watch. Waveshare's example plays at 85.
static const uint8_t ALERT_VOLUME[4] = {65, 72, 79, 85};  // es8311_voice_volume_set, 0..100
static const uint8_t ALERT_REPEATS[4] = {1, 2, 3, 5};
static const uint16_t ALERT_CAUTION_HZ = 1500;  // 2 beeps per group
static const uint16_t ALERT_DANGER_HZ = 2400;   // 3 faster beeps per group
static const uint16_t FIND_HZ = 2000;
static const uint8_t FIND_VOLUME = 85;
static const uint32_t FIND_MAX_MS = 60000;      // FIND_ME stops by itself if the app never sends "off"
static const uint32_t AUDIO_SAMPLE_RATE = 16000;
static const float AUDIO_AMPLITUDE = 0.25f;     // of full scale, leaves headroom for the codec gain

static const uint32_t BATTERY_PERIOD_MS = 60000;
static const int32_t KST_OFFSET_S = 9 * 3600;
