// Synapse watch firmware (env:watch). GUI + BME690 sampling + rule-based detection (detect.cpp)
// + BLE GATT server (docs/ble-protocol.md) + alert sound (audio.cpp, ES8311).
// Serial prints the same CSV as env:bringup (ms,temp_c,hum_pct,press_hpa,gas_ohm,status).
// Serial commands (115200, one character):
//   w = warm-up screen demo (20 s)   i = idle   c = caution card (25%)   d = danger card (55%) - c/d also beep
//   1..3 = demo cards          a = ack (same as the card button)   f = find-my-watch screen
// On the watch: swipe left/right on idle = demo cards; BOOT = next demo card on idle/demo, ack on a detection card.
// The percentages above are fake test values, not measurements.
#include <Arduino.h>
#include <Wire.h>
#include <Arduino_GFX_Library.h>
#include <esp_heap_caps.h>
#include <lvgl.h>
#include "pin_config.h"
#include "ui.h"
#include "config.h"
#include "sensor.h"
#include "ble.h"
#include "detect.h"
#include "audio.h"

static Arduino_DataBus *bus = new Arduino_ESP32QSPI(LCD_CS, LCD_SCLK, LCD_SDIO0, LCD_SDIO1, LCD_SDIO2, LCD_SDIO3);
static Arduino_GFX *gfx = new Arduino_CO5300(bus, LCD_RESET, 0, LCD_WIDTH, LCD_HEIGHT, LCD_COL_OFFSET, 0, 0, 0);

static const int BUF_LINES = 50;
static const uint8_t TOUCH_ADDR = 0x38;  // FT3168 (Waveshare docs) - not seen in the 2026-12-14 bring-up scan
static const uint32_t WARM_DEMO_MS = 20000;
static const uint16_t WARM_DEMO_MIN = 25;  // demo only: one measured warm-up on 2026-12-14 took ~25 min

static bool touchOk = false;
static volatile uint32_t touchIntMs = 0;
static bool touchPressed = false;
static const uint32_t TOUCH_INT_WINDOW_MS = 100;
static uint32_t warmDemoStart = 0;
static bool warmDemo = false;
static bool sensorOk = false;
static float lastGasKohm = -1;
static DetectOut det = {ST_WARMUP};
static int battPct = -1;

static const uint8_t AXP2101_ADDR = 0x34;
static const uint8_t AXP2101_REG_BATT_PCT = 0xA4;  // fuel gauge %, accuracy not checked (docs §5)

static int readBattery() {
  Wire.beginTransmission(AXP2101_ADDR);
  Wire.write(AXP2101_REG_BATT_PCT);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(AXP2101_ADDR, (uint8_t)1) != 1) return -1;
  int v = Wire.read();
  return v <= 100 ? v : -1;
}

static void refreshIdle() {
  char hhmm[6];
  uint32_t utc;
  bool haveTime = clock_now_utc(utc);
  if (haveTime) {
    uint32_t t = (utc + KST_OFFSET_S) % 86400;
    snprintf(hhmm, sizeof hhmm, "%02lu:%02lu", (unsigned long)(t / 3600), (unsigned long)(t / 60 % 60));
  }
  ui_update_idle(haveTime ? hhmm : nullptr, lastGasKohm, ble_connected(), battPct);
}

static void onBleDemo(uint8_t scene) {
  warmDemo = false;
  if (scene == 0) {
    ui_show_idle();
  } else {
    ui_show_demo(scene - 1);
    audio_alert(ST_CAUTION, ble_alert_strength());  // demo events are stored as caution (ble_poll)
  }
}

static void onBleFindMe(bool on) {
  audio_find(on);  // silent until a speaker is fitted (config.h)
  ui_show_find(on);
  Serial.printf("# FIND_ME %s\n", on ? "on" : "off");
}

static void stopFindOnWatch() {  // touch / BOOT / FIND_MAX_MS on the «여기 있어요!» screen
  audio_find(false);
  ui_show_find(false);
  Serial.println("# FIND_ME stopped on watch");
}

static ui_level uiLevel(uint8_t st) { return st == ST_DANGER ? UI_DANGER : UI_CAUTION; }

static void handleDetect() {
  switch (det.change) {
    case DC_WARM_DONE:
      ble_set_warming(false);
      if (ui_on_rest_screen() && !warmDemo) ui_show_idle();
      Serial.printf("# warm-up done, baseline %lu\n", (unsigned long)det.baselineOhm);
      break;
    case DC_OPEN:
      ble_event_open(det.level, det.peakDropX10, det.baselineOhm);
      ui_show_detect(uiLevel(det.level), det.peakDropX10 / 10);
      audio_alert(det.level, ble_alert_strength());
      break;
    case DC_ESCALATE:
      ble_event_update(det.level, det.peakDropX10, det.durationS);
      ui_show_detect(UI_DANGER, det.peakDropX10 / 10);
      audio_alert(ST_DANGER, ble_alert_strength());
      break;
    case DC_CLOSE:
      ble_event_close(det.level, det.peakDropX10, det.durationS);
      break;
    default:
      break;
  }
  if (det.state == ST_WARMUP && ui_on_rest_screen() && !warmDemo)
    ui_show_warmup(det.warmPct, (uint16_t)((100 - det.warmPct) * (WARMUP_TYPICAL_MS / 60000) / 100));
}

static void sampleSensor() {
  static uint32_t next = 0;
  if (!sensorOk || (int32_t)(millis() - next) < 0) return;
  next = millis() + SAMPLE_PERIOD_MS;
  SensorReading r;
  if (!sensor_read(r)) {
    Serial.println("# read failed");
    return;
  }
  Serial.printf("%lu,%.2f,%.2f,%.2f,%.0f,0x%02X\n", (unsigned long)millis(), r.tempC, r.humPct, r.pressHpa, r.gasOhm, r.status);
  lastGasKohm = r.gasOhm / 1000.0f;
  if (r.gasValid) {  // first samples after boot can come before the heater is stable (status 0xA0)
    det = detect_step(r.gasOhm, r.humPct, millis(), ble_threshold_x10());
    handleDetect();
    det.change = DC_NONE;
  }
  ble_send_live(r, det.baselineOhm, det.dropX10, det.state, det.frozen ? 1 : 0);
  refreshIdle();
}

static void updateBattery() {
  static uint32_t next = 0;
  if ((int32_t)(millis() - next) < 0) return;
  next = millis() + BATTERY_PERIOD_MS;
  battPct = readBattery();
  if (battPct >= 0) ble_set_battery(battPct);
}

// CO5300 needs even start coordinates and even widths/heights
static void roundArea(lv_event_t *e) {
  lv_area_t *a = (lv_area_t *)lv_event_get_param(e);
  a->x1 &= ~1;
  a->y1 &= ~1;
  a->x2 |= 1;
  a->y2 |= 1;
}

static void flush(lv_display_t *d, const lv_area_t *area, uint8_t *px) {
  gfx->draw16bitRGBBitmap(area->x1, area->y1, (uint16_t *)px, lv_area_get_width(area), lv_area_get_height(area));
  lv_display_flush_ready(d);
}

static bool touchProbe() {
  pinMode(TP_RESET, OUTPUT);
  digitalWrite(TP_RESET, LOW);
  delay(20);
  digitalWrite(TP_RESET, HIGH);
  delay(300);
  Wire.beginTransmission(TOUCH_ADDR);
  return Wire.endTransmission() == 0;
}

static void IRAM_ATTR touchIsr() { touchIntMs = millis(); }

// FocalTech register map: 0x02 touch count, 0x03..0x06 X/Y of the first point.
// Read only while touched or right after an INT edge: polling the idle chip gave an I2C error every ~13.6 s.
static void touchRead(lv_indev_t *, lv_indev_data_t *data) {
  static int16_t x = 0, y = 0;
  data->point.x = x;
  data->point.y = y;
  if (!touchPressed && millis() - touchIntMs > TOUCH_INT_WINDOW_MS) {
    data->state = LV_INDEV_STATE_RELEASED;
    return;
  }
  uint8_t b[5];
  Wire.beginTransmission(TOUCH_ADDR);
  Wire.write(0x02);
  bool ok = Wire.endTransmission(false) == 0 && Wire.requestFrom(TOUCH_ADDR, (uint8_t)5) == 5;
  if (ok) for (int i = 0; i < 5; i++) b[i] = Wire.read();
  if (ok && (b[0] & 0x0F) > 0) {
    x = ((b[1] & 0x0F) << 8) | b[2];
    y = ((b[3] & 0x0F) << 8) | b[4];
    data->state = LV_INDEV_STATE_PRESSED;
  } else {
    data->state = LV_INDEV_STATE_RELEASED;
  }
  touchPressed = data->state == LV_INDEV_STATE_PRESSED;
  data->point.x = x;
  data->point.y = y;
}

static uint32_t tick() { return millis(); }

static void startWarmDemo() {
  warmDemo = true;
  warmDemoStart = millis();
}

static void handleSerial() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') continue;
    warmDemo = false;  // any command ends the warm-up demo ('w' restarts it)
    if (c == 'w') startWarmDemo();
    else if (c == 'i') ui_show_idle();
    else if (c == 'c') { ui_show_detect(UI_CAUTION, 25); audio_alert(ST_CAUTION, ble_alert_strength()); }
    else if (c == 'd') { ui_show_detect(UI_DANGER, 55); audio_alert(ST_DANGER, ble_alert_strength()); }
    else if (c == 'a') ui_ack();
    else if (c == 'f') onBleFindMe(true);
    else if (c >= '1' && c < '1' + ui_demo_count()) ui_show_demo(c - '1');
    else {
      Serial.printf("# unknown cmd %c\n", c);
      continue;
    }
    Serial.printf("# cmd %c\n", c);
  }
}

static void handleBootButton() {
  static bool last = HIGH;
  static uint32_t changed = 0;
  bool now = digitalRead(BOOT_PIN);
  if (now != last && millis() - changed > 50) {
    changed = millis();
    last = now;
    if (now == LOW) ui_button();
  }
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  Serial.println("# Synapse watch UI");
  pinMode(BOOT_PIN, INPUT_PULLUP);

  if (!gfx->begin()) Serial.println("# gfx->begin() failed");
  gfx->fillScreen(RGB565_BLACK);
  Wire.begin(IIC_SDA, IIC_SCL);
  touchOk = touchProbe();
  Serial.printf("# touch FT3168 0x%02X after reset: %s\n", TOUCH_ADDR, touchOk ? "found" : "NOT found");

  lv_init();
  lv_tick_set_cb(tick);
  lv_display_t *disp = lv_display_create(LCD_WIDTH, LCD_HEIGHT);
  size_t bufBytes = LCD_WIDTH * BUF_LINES * 2;
  void *buf = heap_caps_malloc(bufBytes, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  lv_display_set_buffers(disp, buf, NULL, bufBytes, LV_DISPLAY_RENDER_MODE_PARTIAL);
  lv_display_set_flush_cb(disp, flush);
  lv_display_add_event_cb(disp, roundArea, LV_EVENT_INVALIDATE_AREA, NULL);
  if (touchOk) {
    pinMode(TP_INT, INPUT_PULLUP);
    attachInterrupt(digitalPinToInterrupt(TP_INT), touchIsr, FALLING);
    lv_indev_t *indev = lv_indev_create();
    lv_indev_set_type(indev, LV_INDEV_TYPE_POINTER);
    lv_indev_set_read_cb(indev, touchRead);
  }

  ui_init();
  ui_set_ack_cb(audio_stop);
  ui_set_find_stop_cb(stopFindOnWatch);  // the card's confirm button / BOOT silences the alert
  Serial.printf("# audio ES8311: %s\n", audio_begin() ? "ok" : "FAILED");
  sensorOk = sensor_begin();
  ble_begin({onBleDemo, onBleFindMe});
  detect_begin(millis());
  refreshIdle();
  if (sensorOk) ui_show_warmup(0, WARMUP_TYPICAL_MS / 60000);
  else ui_show_idle();
}

void loop() {
  handleSerial();
  handleBootButton();
  ble_poll();
  updateBattery();
  sampleSensor();
  if (warmDemo) {
    uint32_t el = millis() - warmDemoStart;
    if (el >= WARM_DEMO_MS) {
      warmDemo = false;
      ui_show_idle();
    } else {
      uint8_t pct = el * 100 / WARM_DEMO_MS;
      ui_show_warmup(pct, (uint16_t)((100 - pct) * WARM_DEMO_MIN / 100));
    }
  }
  lv_timer_handler();
  delay(5);
}
