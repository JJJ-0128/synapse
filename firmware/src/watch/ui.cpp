// Watch screens (LVGL 9.3). Layout follows the student's design image; colors/sizes in ui_theme.h,
// strings in ui_text.h. Detection logic and BLE are not here - they call the ui_* functions.
#include "ui.h"
#include <lvgl.h>
#include <stdio.h>
#include "ui_icons.h"
#include "ui_text.h"
#include "ui_theme.h"
#include "config.h"

LV_FONT_DECLARE(font_kr_22);
LV_FONT_DECLARE(font_kr_30);
LV_FONT_DECLARE(font_kr_36);
LV_FONT_DECLARE(font_num_96);
LV_FONT_DECLARE(font_icon_28);
LV_FONT_DECLARE(font_icon_140);

struct DemoCard {
  const char *icon;
  const char *name;
  uint32_t top, bottom;
};
static const DemoCard DEMOS[] = {
    {ICON_APPLE, T_DEMO_APPLE, GRAD_RED_TOP, GRAD_RED_BOTTOM},
    {ICON_BABY, T_DEMO_DIAPER, GRAD_OLIVE_TOP, GRAD_OLIVE_BOTTOM},
    {ICON_CLOUD_RAIN, T_DEMO_RAIN, GRAD_BLUE_TOP, GRAD_BLUE_BOTTOM},
};

static lv_obj_t *scrWarm, *warmArc, *warmLeft;
static lv_obj_t *scrIdle, *idleBt, *idleBatt, *idleClock, *idleGas;
static lv_obj_t *scrDetect;
static lv_obj_t *scrCard, *cardBadge, *cardIcon, *cardName, *cardSub;
static lv_timer_t *detectTimer;
static lv_obj_t *scrFind;
static lv_timer_t *findTimer;
static uint32_t findStart;
static bool findAlt;
static void (*findStopCb)();
static ui_level pendingLevel;
static int pendingDrop;
static void (*ackCb)();
static int demoIdx = -1;  // demo card on screen, -1 = none
static void gestureEvent(lv_event_t *);

static void load(lv_obj_t *s) {
  if (lv_screen_active() != s) lv_screen_load(s);
}

static void setGradient(lv_obj_t *o, uint32_t top, uint32_t bottom) {
  lv_obj_set_style_bg_color(o, lv_color_hex(top), 0);
  lv_obj_set_style_bg_grad_color(o, lv_color_hex(bottom), 0);
  lv_obj_set_style_bg_grad_dir(o, LV_GRAD_DIR_VER, 0);
  lv_obj_set_style_bg_opa(o, LV_OPA_COVER, 0);
}

static lv_obj_t *makeScreen() {
  lv_obj_t *s = lv_obj_create(NULL);
  lv_obj_remove_flag(s, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_set_style_text_color(s, lv_color_hex(C_WHITE), 0);
  return s;
}

static lv_obj_t *makeLabel(lv_obj_t *parent, const lv_font_t *font, const char *text) {
  lv_obj_t *l = lv_label_create(parent);
  lv_obj_set_style_text_font(l, font, 0);
  lv_obj_set_style_text_align(l, LV_TEXT_ALIGN_CENTER, 0);
  lv_label_set_text(l, text);
  return l;
}

static void styleRing(lv_obj_t *arc, lv_opa_t trackOpa) {
  lv_obj_set_size(arc, UI_RING_SIZE, UI_RING_SIZE);
  lv_obj_center(arc);
  lv_obj_remove_style(arc, NULL, LV_PART_KNOB);
  lv_obj_remove_flag(arc, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_set_style_arc_width(arc, UI_RING_WIDTH, LV_PART_MAIN);
  lv_obj_set_style_arc_width(arc, UI_RING_WIDTH, LV_PART_INDICATOR);
  lv_obj_set_style_arc_color(arc, lv_color_hex(C_WHITE), LV_PART_MAIN);
  lv_obj_set_style_arc_opa(arc, trackOpa, LV_PART_MAIN);
  lv_obj_set_style_arc_color(arc, lv_color_hex(C_WHITE), LV_PART_INDICATOR);
  lv_obj_set_style_arc_rounded(arc, true, LV_PART_INDICATOR);
}

static void buildWarm() {
  scrWarm = makeScreen();
  setGradient(scrWarm, GRAD_TEAL_TOP, GRAD_TEAL_BOTTOM);
  warmArc = lv_arc_create(scrWarm);
  styleRing(warmArc, LV_OPA_30);
  lv_arc_set_bg_angles(warmArc, 0, 360);
  lv_arc_set_rotation(warmArc, 270);
  lv_arc_set_range(warmArc, 0, 100);
  lv_obj_t *t = makeLabel(scrWarm, &font_kr_36, T_WARM_TITLE);
  lv_obj_align(t, LV_ALIGN_CENTER, 0, -22);
  warmLeft = makeLabel(scrWarm, &font_kr_22, "");
  lv_obj_align(warmLeft, LV_ALIGN_CENTER, 0, 30);
}

static void buildIdle() {
  scrIdle = makeScreen();
  lv_obj_set_style_bg_color(scrIdle, lv_color_hex(C_BLACK), 0);  // AMOLED: black = pixels off
  lv_obj_set_style_bg_opa(scrIdle, LV_OPA_COVER, 0);
  idleBt = makeLabel(scrIdle, &font_icon_28, ICON_BT_OFF);
  lv_obj_align(idleBt, LV_ALIGN_TOP_MID, -28, 36);
  idleBatt = makeLabel(scrIdle, &font_icon_28, ICON_BATT_MID);
  lv_obj_align(idleBatt, LV_ALIGN_TOP_MID, 28, 36);
  idleClock = makeLabel(scrIdle, &font_num_96, "--:--");
  lv_obj_align(idleClock, LV_ALIGN_CENTER, 0, -50);
  lv_obj_t *ok = makeLabel(scrIdle, &font_kr_30, T_IDLE_OK);
  lv_obj_align(ok, LV_ALIGN_CENTER, 0, 70);
  lv_obj_add_event_cb(scrIdle, gestureEvent, LV_EVENT_GESTURE, NULL);
  idleGas = makeLabel(scrIdle, &font_kr_22, "");
  lv_obj_set_style_text_opa(idleGas, LV_OPA_60, 0);
  lv_obj_align(idleGas, LV_ALIGN_CENTER, 0, 115);
}

static void buildDetect() {
  scrDetect = makeScreen();
  setGradient(scrDetect, GRAD_TEAL_TOP, GRAD_TEAL_BOTTOM);
  lv_obj_t *sp = lv_spinner_create(scrDetect);
  lv_spinner_set_anim_params(sp, 1000, 270);
  styleRing(sp, LV_OPA_TRANSP);
  lv_obj_t *t = makeLabel(scrDetect, &font_kr_36, T_DETECT);
  lv_obj_center(t);
}

static void ackEvent(lv_event_t *) { ui_ack(); }

// Idle / demo card: swipe left = next demo card, right = previous (wraps). Real detection cards ignore swipes.
static void stepDemo(int dir) {
  int n = ui_demo_count();
  ui_show_demo(demoIdx < 0 ? (dir > 0 ? 0 : n - 1) : (demoIdx + dir + n) % n);
}

static void gestureEvent(lv_event_t *) {
  if (lv_screen_active() == scrCard && demoIdx < 0) return;
  lv_dir_t d = lv_indev_get_gesture_dir(lv_indev_active());
  if (d == LV_DIR_LEFT) stepDemo(1);
  else if (d == LV_DIR_RIGHT) stepDemo(-1);
}

static void buildCard() {
  scrCard = makeScreen();
  lv_obj_add_event_cb(scrCard, gestureEvent, LV_EVENT_GESTURE, NULL);
  cardBadge = makeLabel(scrCard, &font_kr_22, T_DEMO);
  lv_obj_set_style_bg_color(cardBadge, lv_color_hex(C_WHITE), 0);
  lv_obj_set_style_bg_opa(cardBadge, LV_OPA_30, 0);
  lv_obj_set_style_radius(cardBadge, LV_RADIUS_CIRCLE, 0);
  lv_obj_set_style_pad_hor(cardBadge, 18, 0);
  lv_obj_set_style_pad_ver(cardBadge, 4, 0);
  lv_obj_align(cardBadge, LV_ALIGN_TOP_MID, 0, 34);

  cardIcon = makeLabel(scrCard, &font_icon_140, "");
  lv_obj_align(cardIcon, LV_ALIGN_TOP_MID, 0, 100);

  // "<underlined name> 가 나요", wraps if the name is long
  lv_obj_t *row = lv_obj_create(scrCard);
  lv_obj_remove_style_all(row);
  lv_obj_set_size(row, 380, LV_SIZE_CONTENT);
  lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW_WRAP);
  lv_obj_set_flex_align(row, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_END, LV_FLEX_ALIGN_CENTER);
  lv_obj_set_style_pad_column(row, 8, 0);
  lv_obj_align(row, LV_ALIGN_TOP_MID, 0, 280);
  cardName = makeLabel(row, &font_kr_30, "");
  lv_obj_set_style_text_decor(cardName, LV_TEXT_DECOR_UNDERLINE, 0);
  makeLabel(row, &font_kr_30, T_SUFFIX);

  cardSub = makeLabel(scrCard, &font_kr_22, "");
  lv_obj_align(cardSub, LV_ALIGN_TOP_MID, 0, 338);

  lv_obj_t *btn = lv_button_create(scrCard);
  lv_obj_set_size(btn, UI_BTN_W, UI_BTN_H);
  lv_obj_align(btn, LV_ALIGN_TOP_MID, 0, 390);
  lv_obj_set_style_bg_color(btn, lv_color_hex(C_WHITE), 0);
  lv_obj_set_style_radius(btn, UI_BTN_RADIUS, 0);
  lv_obj_set_style_shadow_width(btn, 0, 0);
  lv_obj_add_event_cb(btn, ackEvent, LV_EVENT_CLICKED, NULL);
  lv_obj_t *bl = makeLabel(btn, &font_kr_22, T_ACK);
  lv_obj_set_style_text_color(bl, lv_color_hex(C_BLACK), 0);
  lv_obj_center(bl);
}

static void showCard(const char *icon, const char *name, const char *sub, bool demo, uint32_t top, uint32_t bottom) {
  setGradient(scrCard, top, bottom);
  lv_label_set_text(cardIcon, icon);
  lv_label_set_text(cardName, name);
  lv_label_set_text(cardSub, sub ? sub : "");
  if (demo) lv_obj_remove_flag(cardBadge, LV_OBJ_FLAG_HIDDEN);
  else lv_obj_add_flag(cardBadge, LV_OBJ_FLAG_HIDDEN);
  if (sub) lv_obj_remove_flag(cardSub, LV_OBJ_FLAG_HIDDEN);
  else lv_obj_add_flag(cardSub, LV_OBJ_FLAG_HIDDEN);
  load(scrCard);
}

static void cancelFind() {
  if (findTimer) lv_timer_delete(findTimer);
  findTimer = nullptr;
}

static void cancelDetect() {
  if (detectTimer) lv_timer_delete(detectTimer);
  detectTimer = nullptr;
  cancelFind();  // every screen change away from «여기 있어요!» ends its blinking
}

static void findStop() {
  if (findStopCb) findStopCb();
  else ui_show_find(false);
}
static void findTouched(lv_event_t *) { findStop(); }

static void findBlink(lv_timer_t *) {
  if (lv_tick_elaps(findStart) >= FIND_MAX_MS) { findStop(); return; }  // same limit as the find sound
  findAlt = !findAlt;
  if (findAlt) setGradient(scrFind, GRAD_BLUE_TOP, GRAD_BLUE_BOTTOM);
  else setGradient(scrFind, GRAD_TEAL_TOP, GRAD_TEAL_BOTTOM);
}

static void buildFind() {
  scrFind = makeScreen();
  setGradient(scrFind, GRAD_TEAL_TOP, GRAD_TEAL_BOTTOM);
  lv_obj_add_flag(scrFind, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_add_event_cb(scrFind, findTouched, LV_EVENT_CLICKED, NULL);
  lv_obj_t *ic = makeLabel(scrFind, &font_icon_140, ICON_WATCH);
  lv_obj_align(ic, LV_ALIGN_CENTER, 0, -70);
  lv_obj_t *t = makeLabel(scrFind, &font_kr_36, T_FIND_TITLE);
  lv_obj_align(t, LV_ALIGN_CENTER, 0, 70);
  lv_obj_t *s = makeLabel(scrFind, &font_kr_22, T_FIND_SUB);
  lv_obj_set_style_text_opa(s, LV_OPA_80, 0);
  lv_obj_align(s, LV_ALIGN_CENTER, 0, 125);
}

static void detectDone(lv_timer_t *) {
  detectTimer = nullptr;  // repeat count 1: LVGL deletes it after this call
  bool danger = pendingLevel == UI_DANGER;
  char sub[64];
  snprintf(sub, sizeof sub, T_DROP_FMT, danger ? T_LEVEL_DANGER : T_LEVEL_CAUTION, pendingDrop);
  showCard(danger ? ICON_ALERT : ICON_WIND, T_NEW_SMELL, sub, false, danger ? GRAD_RED_TOP : GRAD_OLIVE_TOP,
           danger ? GRAD_RED_BOTTOM : GRAD_OLIVE_BOTTOM);
}

void ui_init() {
  buildWarm();
  buildIdle();
  buildDetect();
  buildCard();
  buildFind();
}

void ui_show_warmup(uint8_t pct, uint16_t minLeft) {
  lv_arc_set_value(warmArc, pct);
  char b[48];
  snprintf(b, sizeof b, T_WARM_LEFT_FMT, minLeft);
  lv_label_set_text(warmLeft, b);
  load(scrWarm);
}

void ui_show_idle() {
  cancelDetect();
  demoIdx = -1;
  load(scrIdle);
}

void ui_update_idle(const char *hhmm, float gasKohm, bool bleConnected, int battPct) {
  lv_label_set_text(idleClock, hhmm ? hhmm : "--:--");
  lv_label_set_text(idleBt, bleConnected ? ICON_BT : ICON_BT_OFF);
  lv_obj_set_style_text_opa(idleBt, bleConnected ? LV_OPA_COVER : LV_OPA_60, 0);
  if (battPct < 0) {
    lv_obj_add_flag(idleBatt, LV_OBJ_FLAG_HIDDEN);
  } else {
    lv_obj_remove_flag(idleBatt, LV_OBJ_FLAG_HIDDEN);
    lv_label_set_text(idleBatt, battPct < 20 ? ICON_BATT_LOW : battPct < 80 ? ICON_BATT_MID : ICON_BATT_FULL);
  }
  if (gasKohm < 0) {
    lv_obj_add_flag(idleGas, LV_OBJ_FLAG_HIDDEN);
  } else {
    char b[48];
    snprintf(b, sizeof b, T_GAS_FMT, gasKohm);
    lv_label_set_text(idleGas, b);
    lv_obj_remove_flag(idleGas, LV_OBJ_FLAG_HIDDEN);
  }
}

void ui_show_detect(ui_level level, int dropPct) {
  demoIdx = -1;
  pendingLevel = level;
  pendingDrop = dropPct;
  cancelDetect();
  load(scrDetect);
  detectTimer = lv_timer_create(detectDone, UI_DETECT_SPLASH_MS, NULL);
  lv_timer_set_repeat_count(detectTimer, 1);
}

uint8_t ui_demo_count() { return sizeof(DEMOS) / sizeof(DEMOS[0]); }

void ui_show_demo(uint8_t idx) {
  if (idx >= ui_demo_count()) return;
  cancelDetect();
  demoIdx = idx;
  const DemoCard &d = DEMOS[idx];
  showCard(d.icon, d.name, nullptr, true, d.top, d.bottom);
}

void ui_ack() {
  if (ackCb) ackCb();
  ui_show_idle();
}

void ui_button() {
  lv_obj_t *s = lv_screen_active();
  if (s == scrFind) findStop();
  else if (s == scrIdle || (s == scrCard && demoIdx >= 0)) stepDemo(1);
  else if (s == scrCard) ui_ack();
}

void ui_set_ack_cb(void (*cb)()) { ackCb = cb; }

void ui_show_find(bool on) {
  if (!on) {
    cancelFind();
    if (lv_screen_active() == scrFind) ui_show_idle();
    return;
  }
  cancelDetect();
  demoIdx = -1;
  findAlt = false;
  setGradient(scrFind, GRAD_TEAL_TOP, GRAD_TEAL_BOTTOM);
  findStart = lv_tick_get();
  findTimer = lv_timer_create(findBlink, UI_FIND_BLINK_MS, NULL);
  load(scrFind);
}

void ui_set_find_stop_cb(void (*cb)()) { findStopCb = cb; }

bool ui_on_rest_screen() {
  lv_obj_t *s = lv_screen_active();
  return s == scrWarm || s == scrIdle;
}
