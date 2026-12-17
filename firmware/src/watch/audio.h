#pragma once
#include <stdint.h>

// Alert sounds through the ES8311 codec and the speaker amp. Call everything from the loop task
// (codec settings go over the shared I2C bus); a separate task only streams the tone to I2S.
bool audio_begin();                                // false if the codec does not answer
void audio_alert(uint8_t level, uint8_t strength); // ST_CAUTION / ST_DANGER, strength 1..4
void audio_find(bool on);                          // FIND_ME: repeat until off or FIND_MAX_MS
void audio_stop();
