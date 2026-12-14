// LVGL 9.3 config for the watch UI. Only non-default values; everything else comes from lv_conf_internal.h.
#if 1
#ifndef LV_CONF_H
#define LV_CONF_H

#define LV_COLOR_DEPTH 16
#define LV_USE_STDLIB_MALLOC LV_STDLIB_CLIB  // ESP-IDF heap (PSRAM-aware)
#define LV_USE_STDLIB_STRING LV_STDLIB_CLIB
#define LV_USE_STDLIB_SPRINTF LV_STDLIB_CLIB
#define LV_DEF_REFR_PERIOD 16
#define LV_USE_LOG 0
#define LV_FONT_MONTSERRAT_14 1  // LVGL default font, fallback only

#endif
#endif
