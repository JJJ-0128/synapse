// Synapse bring-up: verify wiring and measure BME690 response before writing detection logic.
// Serial output (115200):
//   "# I2C 0x.. <name>" lines from the bus scan, then
//   CSV: ms,temp_c,hum_pct,press_hpa,gas_ohm,status   (one line per forced-mode measurement)
// Copy the CSV into PLAN.md's measurement table / a spreadsheet to pick warm-up time and thresholds.

#include <Arduino.h>
#include <Wire.h>
#include <Arduino_GFX_Library.h>
#include "pin_config.h"
#include "bme69x.h"

static Arduino_DataBus *bus = new Arduino_ESP32QSPI(LCD_CS, LCD_SCLK, LCD_SDIO0, LCD_SDIO1, LCD_SDIO2, LCD_SDIO3);
static Arduino_GFX *gfx = new Arduino_CO5300(bus, LCD_RESET, 0, LCD_WIDTH, LCD_HEIGHT, LCD_COL_OFFSET, 0, 0, 0);

static const uint32_t SAMPLE_PERIOD_MS = 3000;
static const uint16_t HEATER_TEMP_C = 300;   // Bosch forced-mode example values
static const uint16_t HEATER_DUR_MS = 100;

static struct bme69x_dev bme;
static struct bme69x_conf bmeConf;
static struct bme69x_heatr_conf heatrConf;
static uint8_t bmeAddr = 0;
static bool bmeOk = false;

static const char *knownDevice(uint8_t a) {
  switch (a) {
    case 0x18: return "ES8311 codec";
    case 0x34: return "AXP2101 PMU";
    case 0x38: return "FT3168 touch";
    case 0x51: return "PCF85063 RTC";
    case 0x6A: case 0x6B: return "QMI8658 IMU";
    case 0x76: case 0x77: return "BME690?";
    default: return "?";
  }
}

// --- Bosch API glue (I2C on the shared Wire bus) ---
static BME69X_INTF_RET_TYPE i2cRead(uint8_t reg, uint8_t *data, uint32_t len, void *intf) {
  uint8_t addr = *(uint8_t *)intf;
  Wire.beginTransmission(addr);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return -1;
  if (Wire.requestFrom(addr, (uint8_t)len) != len) return -1;
  for (uint32_t i = 0; i < len; i++) data[i] = Wire.read();
  return 0;
}

static BME69X_INTF_RET_TYPE i2cWrite(uint8_t reg, const uint8_t *data, uint32_t len, void *intf) {
  uint8_t addr = *(uint8_t *)intf;
  Wire.beginTransmission(addr);
  Wire.write(reg);
  for (uint32_t i = 0; i < len; i++) Wire.write(data[i]);
  return Wire.endTransmission() == 0 ? 0 : -1;
}

static void delayUs(uint32_t us, void *) { delayMicroseconds(us); }

static bool bmeInit(uint8_t addr) {
  bmeAddr = addr;
  bme.intf = BME69X_I2C_INTF;
  bme.intf_ptr = &bmeAddr;
  bme.read = i2cRead;
  bme.write = i2cWrite;
  bme.delay_us = delayUs;
  bme.amb_temp = 25;
  int8_t r = bme69x_init(&bme);
  if (r != BME69X_OK) {
    Serial.printf("# bme69x_init(0x%02X) failed: %d\n", addr, r);
    return false;
  }
  bmeConf.filter = BME69X_FILTER_OFF;
  bmeConf.odr = BME69X_ODR_NONE;
  bmeConf.os_hum = BME69X_OS_16X;
  bmeConf.os_pres = BME69X_OS_1X;
  bmeConf.os_temp = BME69X_OS_2X;
  if (bme69x_set_conf(&bmeConf, &bme) != BME69X_OK) return false;
  heatrConf.enable = BME69X_ENABLE;
  heatrConf.heatr_temp = HEATER_TEMP_C;
  heatrConf.heatr_dur = HEATER_DUR_MS;
  if (bme69x_set_heatr_conf(BME69X_FORCED_MODE, &heatrConf, &bme) != BME69X_OK) return false;
  Serial.printf("# BME690 ok at 0x%02X, chip_id=0x%02X variant=0x%lX\n", addr, bme.chip_id,
                (unsigned long)bme.variant_id);
  return true;
}

static void showLines(const String &l1, const String &l2, const String &l3, const String &l4) {
  gfx->fillScreen(RGB565_BLACK);
  gfx->setTextColor(RGB565_WHITE);
  gfx->setTextSize(3);
  gfx->setCursor(20, 60);  gfx->println("Synapse bring-up");
  gfx->setTextSize(4);
  gfx->setCursor(20, 160); gfx->println(l1);
  gfx->setCursor(20, 230); gfx->println(l2);
  gfx->setCursor(20, 300); gfx->println(l3);
  gfx->setCursor(20, 370); gfx->println(l4);
}

void setup() {
  Serial.begin(115200);
  delay(1500);  // give the host time to open the USB CDC port
  Serial.println("# Synapse bring-up");

  if (!gfx->begin()) Serial.println("# gfx->begin() failed");
  gfx->fillScreen(RGB565_BLACK);

  Wire.begin(IIC_SDA, IIC_SCL);
  String found;
  int count = 0;
  for (uint8_t a = 1; a < 127; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) {
      Serial.printf("# I2C 0x%02X %s\n", a, knownDevice(a));
      found += String(a, HEX) + " ";
      count++;
    }
  }
  Serial.printf("# I2C devices: %d\n", count);

  bmeOk = bmeInit(BME69X_I2C_ADDR_LOW) || bmeInit(BME69X_I2C_ADDR_HIGH);
  if (!bmeOk) {
    Serial.println("# BME690 NOT FOUND - check wiring (VCC, GND, SDA=GPIO15, SCL=GPIO14)");
    showLines("BME690 NOT FOUND", "I2C: " + found, "SDA=15 SCL=14", "");
    return;
  }
  Serial.println("ms,temp_c,hum_pct,press_hpa,gas_ohm,status");
}

void loop() {
  if (!bmeOk) { delay(1000); return; }
  static uint32_t next = 0;
  if ((int32_t)(millis() - next) < 0) { delay(10); return; }
  next = millis() + SAMPLE_PERIOD_MS;

  bme69x_set_op_mode(BME69X_FORCED_MODE, &bme);
  uint32_t waitUs = bme69x_get_meas_dur(BME69X_FORCED_MODE, &bmeConf, &bme) + HEATER_DUR_MS * 1000UL;
  delayMicroseconds(waitUs);

  struct bme69x_data d;
  uint8_t n = 0;
  int8_t r = bme69x_get_data(BME69X_FORCED_MODE, &d, &n, &bme);
  if (r != BME69X_OK || n == 0) {
    Serial.printf("# read failed: %d\n", r);
    return;
  }
  bool gasValid = (d.status & BME69X_GASM_VALID_MSK) && (d.status & BME69X_HEAT_STAB_MSK);
  Serial.printf("%lu,%.2f,%.2f,%.2f,%.0f,0x%02X\n", (unsigned long)millis(), d.temperature, d.humidity,
                d.pressure / 100.0f, d.gas_resistance, d.status);

  showLines(String(d.temperature, 1) + " C  " + String(d.humidity, 0) + " %",
            String(d.pressure / 100.0f, 0) + " hPa",
            "Gas " + String(d.gas_resistance / 1000.0f, 1) + " kOhm",
            gasValid ? "gas valid" : "gas NOT valid");
}
