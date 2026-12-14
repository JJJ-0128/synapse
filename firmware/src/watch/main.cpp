// Synapse watch firmware (env:watch). For now GUI only: screens are driven from the serial port
// so they can be checked on the real panel before detection logic and BLE are written.
// Serial commands (115200, one character):
//   w = warm-up demo (20 s)   i = idle   c = caution card (25%)   d = danger card (55%)
//   1..3 = demo cards          a = ack (same as the card button)
// On the watch: swipe left/right on idle = demo cards; BOOT = next demo card on idle/demo, ack on a detection card.
// The percentages above are fake test values, not measurements.
#include <Arduino.h>
#include <Wire.h>
#include <Arduino_GFX_Library.h>
#include <esp_heap_caps.h>
#include <lvgl.h>
#include "pin_config.h"
#include "ui.h"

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
    else if (c == 'c') ui_show_detect(UI_CAUTION, 25);
    else if (c == 'd') ui_show_detect(UI_DANGER, 55);
    else if (c == 'a') ui_ack();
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
  ui_update_idle(nullptr, -1, false, -1);  // no RTC / sensor / PMU / BLE yet
  startWarmDemo();
}

void loop() {
  handleSerial();
  handleBootButton();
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
