#pragma once
#include <stdint.h>

struct SensorReading {
  float tempC, humPct, pressHpa, gasOhm;
  uint8_t status;
  bool gasValid;
};

bool sensor_begin();  // call after Wire.begin()
bool sensor_read(SensorReading &r);  // forced mode, blocks ~150 ms
