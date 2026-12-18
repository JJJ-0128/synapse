#pragma once
// Every user-visible non-ASCII string of the watch UI lives here.
// tools/gen-fonts.mjs builds the Korean fonts from the characters in this file - rerun it after edits.
// Keep comments in this file ASCII so they don't add glyphs.

// Warm-up
#define T_WARM_TITLE "센서 준비 중"
#define T_WARM_LEFT_FMT "약 %u분 남음"

// Detection splash (student design "loading" screen)
#define T_DETECT "새로운 향이\n인식되었어요!"

// Real detection card: no gas names, only level + gas resistance drop (CLAUDE.md decision 3)
#define T_NEW_SMELL "새로운 냄새"
#define T_SUFFIX "가 나요"
#define T_LEVEL_CAUTION "주의"
#define T_LEVEL_DANGER "위험"
#define T_DROP_FMT "%s · 가스 저항 %d%% 하락"
#define T_ACK "확인"

// Demo mode cards (names from the student design)
#define T_DEMO "시연"
#define T_DEMO_APPLE "사과냄새"
#define T_DEMO_DIAPER "아기 기저귀 냄새"
#define T_DEMO_RAIN "비 냄새"

// Find my watch (app «나의 찾기»): no speaker fitted, so the screen is the signal
#define T_FIND_TITLE "여기 있어요!"
#define T_FIND_SUB "화면을 누르면 멈춰요"

// Idle
#define T_IDLE_OK "공기 상태 정상"
#define T_GAS_FMT "가스 저항 %.1f kΩ"
