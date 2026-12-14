// BME690 over the shared I2C bus (Bosch BME69x API). Same settings as env:bringup.
#include "sensor.h"
#include <Arduino.h>
#include <Wire.h>
#include "bme69x.h"
#include "config.h"

static struct bme69x_dev bme;
static struct bme69x_conf conf;
static struct bme69x_heatr_conf heatr;
static uint8_t addr = 0;

static BME69X_INTF_RET_TYPE i2cRead(uint8_t reg, uint8_t *data, uint32_t len, void *intf) {
  uint8_t a = *(uint8_t *)intf;
  Wire.beginTransmission(a);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return -1;
  if (Wire.requestFrom(a, (uint8_t)len) != len) return -1;
  for (uint32_t i = 0; i < len; i++) data[i] = Wire.read();
  return 0;
}

static BME69X_INTF_RET_TYPE i2cWrite(uint8_t reg, const uint8_t *data, uint32_t len, void *intf) {
  uint8_t a = *(uint8_t *)intf;
  Wire.beginTransmission(a);
  Wire.write(reg);
  for (uint32_t i = 0; i < len; i++) Wire.write(data[i]);
  return Wire.endTransmission() == 0 ? 0 : -1;
}

static void delayUs(uint32_t us, void *) { delayMicroseconds(us); }

static bool init(uint8_t a) {
  addr = a;
  bme.intf = BME69X_I2C_INTF;
  bme.intf_ptr = &addr;
  bme.read = i2cRead;
  bme.write = i2cWrite;
  bme.delay_us = delayUs;
  bme.amb_temp = 25;
  if (bme69x_init(&bme) != BME69X_OK) return false;
  conf.filter = BME69X_FILTER_OFF;
  conf.odr = BME69X_ODR_NONE;
  conf.os_hum = BME69X_OS_16X;
  conf.os_pres = BME69X_OS_1X;
  conf.os_temp = BME69X_OS_2X;
  if (bme69x_set_conf(&conf, &bme) != BME69X_OK) return false;
  heatr.enable = BME69X_ENABLE;
  heatr.heatr_temp = HEATER_TEMP_C;
  heatr.heatr_dur = HEATER_DUR_MS;
  return bme69x_set_heatr_conf(BME69X_FORCED_MODE, &heatr, &bme) == BME69X_OK;
}

bool sensor_begin() {
  bool ok = init(BME69X_I2C_ADDR_LOW) || init(BME69X_I2C_ADDR_HIGH);
  if (ok) Serial.printf("# BME690 ok at 0x%02X\n", addr);
  else Serial.println("# BME690 NOT FOUND");
  return ok;
}

bool sensor_read(SensorReading &r) {
  bme69x_set_op_mode(BME69X_FORCED_MODE, &bme);
  delayMicroseconds(bme69x_get_meas_dur(BME69X_FORCED_MODE, &conf, &bme) + HEATER_DUR_MS * 1000UL);
  struct bme69x_data d;
  uint8_t n = 0;
  if (bme69x_get_data(BME69X_FORCED_MODE, &d, &n, &bme) != BME69X_OK || n == 0) return false;
  r.tempC = d.temperature;
  r.humPct = d.humidity;
  r.pressHpa = d.pressure / 100.0f;
  r.gasOhm = d.gas_resistance;
  r.status = d.status;
  r.gasValid = (d.status & BME69X_GASM_VALID_MSK) && (d.status & BME69X_HEAT_STAB_MSK);
  return true;
}
