#pragma once
#include <stdint.h>

enum ui_level { UI_CAUTION, UI_DANGER };

void ui_init();
void ui_show_warmup(uint8_t pct, uint16_t minLeft);
void ui_show_idle();
// hhmm: "HH:MM" or nullptr for "--:--" / gasKohm < 0 hides the gas line / battPct < 0 hides battery
void ui_update_idle(const char *hhmm, float gasKohm, bool bleConnected, int battPct);
// Detection splash, then the real card (level + drop %)
void ui_show_detect(ui_level level, int dropPct);
// Demo-mode card with a smell name, marked "demo"
void ui_show_demo(uint8_t idx);
uint8_t ui_demo_count();
// Same as pressing the card's button: calls the ack callback, back to idle
void ui_ack();
// BOOT button: next demo card on idle / demo card, ack on a real detection card
void ui_button();
void ui_set_ack_cb(void (*cb)());
// true on the warm-up or idle screen (nothing the user opened or must acknowledge)
bool ui_on_rest_screen();
// FIND_ME: blinking «여기 있어요!» screen. Touch, BOOT or FIND_MAX_MS call the stop callback;
// ui_show_find(false) leaves the screen (back to idle) if it is still showing.
void ui_show_find(bool on);
void ui_set_find_stop_cb(void (*cb)());
