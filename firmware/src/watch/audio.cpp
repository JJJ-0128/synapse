// Alert sounds: ES8311 codec + speaker amp on the Waveshare ESP32-S3-Touch-AMOLED-2.06.
// Pins, clocking and codec setup follow Waveshare's examples/arduino/examples/08_ES8311; es8311.c/.h and
// es8311_reg.h are copied unchanged from it (Espressif, Apache-2.0).
#include "audio.h"
#include <Arduino.h>
#include <ESP_I2S.h>
#include <math.h>
#include "config.h"
#include "pin_config.h"
#include "es8311.h"

namespace {

struct Pattern {
  uint16_t freqHz, onMs, offMs;
  uint8_t beeps;
  uint16_t pauseMs;  // after each group of beeps
};
const Pattern P_CAUTION = {ALERT_CAUTION_HZ, 150, 120, 2, 700};
const Pattern P_DANGER = {ALERT_DANGER_HZ, 100, 80, 3, 400};
const Pattern P_FIND = {FIND_HZ, 200, 150, 2, 800};

I2SClass i2s;
es8311_handle_t codec = nullptr;
TaskHandle_t task = nullptr;
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;

const Pattern *pat = nullptr;  // guarded by mux
uint16_t reps = 0;             // 0 = until stopped / deadline
uint32_t deadline = 0;
uint32_t gen = 0;              // bumped on every start/stop so the task drops what it is playing

const uint16_t CHUNK = 256;  // stereo frames per write
int16_t buf[CHUNK * 2];

uint32_t curGen() {
  portENTER_CRITICAL(&mux);
  uint32_t g = gen;
  portEXIT_CRITICAL(&mux);
  return g;
}

// Writes ms of a tone (freq > 0) or silence; false as soon as a newer start/stop comes in.
bool play(uint16_t freq, uint16_t ms, uint32_t myGen) {
  uint32_t frames = (uint32_t)AUDIO_SAMPLE_RATE * ms / 1000;
  static float phase = 0;
  const float step = 2 * PI * freq / AUDIO_SAMPLE_RATE;
  const float amp = AUDIO_AMPLITUDE * 32767;
  while (frames) {
    if (curGen() != myGen) return false;
    uint16_t n = frames > CHUNK ? CHUNK : frames;
    for (uint16_t i = 0; i < n; i++) {
      int16_t s = 0;
      if (freq) {
        s = (int16_t)(amp * sinf(phase));
        phase += step;
        if (phase > 2 * PI) phase -= 2 * PI;
      }
      buf[2 * i] = buf[2 * i + 1] = s;
    }
    i2s.write((uint8_t *)buf, n * 4);
    frames -= n;
  }
  return true;
}

void run(void *) {
  for (;;) {
    ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
    for (;;) {
      portENTER_CRITICAL(&mux);
      const Pattern *p = pat;
      uint16_t n = reps;
      uint32_t g = gen, until = deadline;
      portEXIT_CRITICAL(&mux);
      if (!p) break;
      digitalWrite(PA_EN, HIGH);
      bool ok = true;
      for (uint16_t r = 0; ok && (n == 0 || r < n); r++) {
        for (uint8_t b = 0; ok && b < p->beeps; b++) ok = play(p->freqHz, p->onMs, g) && play(0, p->offMs, g);
        ok = ok && play(0, p->pauseMs, g);
        if (n == 0 && (int32_t)(millis() - until) >= 0) break;
      }
      play(0, 20, g);  // leave zeros in the DMA buffers so nothing repeats once the amp is back on
      digitalWrite(PA_EN, LOW);
      portENTER_CRITICAL(&mux);
      if (gen == g) pat = nullptr;  // finished (or stopped); a newer start keeps its pattern
      portEXIT_CRITICAL(&mux);
    }
  }
}

void start(const Pattern *p, uint16_t n, uint32_t until) {
  if (!task) return;
  portENTER_CRITICAL(&mux);
  pat = p;
  reps = n;
  deadline = until;
  gen++;
  portEXIT_CRITICAL(&mux);
  xTaskNotifyGive(task);
}

void setVolume(uint8_t v) {
  if (codec) es8311_voice_volume_set(codec, v, NULL);
}

}  // namespace

bool audio_begin() {
  pinMode(PA_EN, OUTPUT);
  digitalWrite(PA_EN, LOW);
  i2s.setPins(I2S_BCLK, I2S_WS, I2S_DOUT, I2S_DIN, I2S_MCLK);
  if (!i2s.begin(I2S_MODE_STD, AUDIO_SAMPLE_RATE, I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_STEREO, I2S_STD_SLOT_BOTH))
    return false;
  codec = es8311_create(0, ES8311_ADDRESS_0);  // I2C port 0 = Wire (already started)
  if (!codec) return false;
  const es8311_clock_config_t clk = {
      .mclk_inverted = false,
      .sclk_inverted = false,
      .mclk_from_mclk_pin = true,
      .mclk_frequency = AUDIO_SAMPLE_RATE * 256,
      .sample_frequency = AUDIO_SAMPLE_RATE,
  };
  if (es8311_init(codec, &clk, ES8311_RESOLUTION_16, ES8311_RESOLUTION_16) != ESP_OK ||
      es8311_sample_frequency_config(codec, clk.mclk_frequency, clk.sample_frequency) != ESP_OK) {
    codec = nullptr;
    return false;
  }
  setVolume(ALERT_VOLUME[DEFAULT_ALERT_STRENGTH - 1]);
  return xTaskCreatePinnedToCore(run, "audio", 4096, nullptr, 2, &task, 1) == pdPASS;
}

void audio_alert(uint8_t level, uint8_t strength) {
  if (strength < 1) strength = 1;
  if (strength > 4) strength = 4;
  setVolume(ALERT_VOLUME[strength - 1]);
  start(level == ST_DANGER ? &P_DANGER : &P_CAUTION, ALERT_REPEATS[strength - 1], 0);
}

void audio_find(bool on) {
  if (!on) {
    audio_stop();
    return;
  }
  setVolume(FIND_VOLUME);
  start(&P_FIND, 0, millis() + FIND_MAX_MS);
}

void audio_stop() { start(nullptr, 0, 0); }
