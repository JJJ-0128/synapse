#pragma once
// Watch UI colors and sizes. Gradients are sampled from the student's design image
// (email 2026-12-13, top-left / bottom-left pixel of each card) - replace with Figma values when they arrive.

#define C_WHITE 0xFFFFFF
#define C_BLACK 0x000000

// "loading" card (teal) - warm-up + detection splash
#define GRAD_TEAL_TOP 0x72C1C3
#define GRAD_TEAL_BOTTOM 0x54B5D5
// "alert 1" apple card (red-orange) - also real "danger"
#define GRAD_RED_TOP 0xEA3524
#define GRAD_RED_BOTTOM 0xEE803B
// "alert 10" diaper card (olive-orange) - also real "caution"
#define GRAD_OLIVE_TOP 0x7CA431
#define GRAD_OLIVE_BOTTOM 0xD7993D
// "alert 11" rain card (blue)
#define GRAD_BLUE_TOP 0x377CA8
#define GRAD_BLUE_BOTTOM 0x273FE5

// Layout on the 410x502 panel = design card (295x361) scaled x1.39
#define UI_RING_SIZE 340
#define UI_RING_WIDTH 12
#define UI_BTN_W 285
#define UI_BTN_H 66
#define UI_BTN_RADIUS 12
#define UI_DETECT_SPLASH_MS 1500
#define UI_FIND_BLINK_MS 500  // find screen alternates teal / blue so it catches the eye
