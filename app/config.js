// Single place for app settings. BLE constants mirror docs/ble-protocol.md (source of truth)
// and firmware/include/config.h — change all three together.

// Kakao JavaScript key (browser-exposed by design). Restrict it to the GitHub Pages domain
// in the Kakao developer console. Empty = show coordinates instead of an address.
export const KAKAO_JS_KEY = '';

const uuid = (x) => `b02d${x}-6593-482b-9bf6-3644152c98dc`;

export const BLE = {
  SERVICE: uuid('0001'),
  INFO: uuid('0002'),
  LIVE: uuid('0003'),
  EVENT: uuid('0004'),
  CONTROL: uuid('0005'),
  CONFIG: uuid('0006'),
  TRACE: uuid('0007'),
  PROTO_VERSION: 1,
};

export const OP = { SET_TIME: 0x01, SYNC_FROM: 0x02, FIND_ME: 0x03, DEMO: 0x04, SELECT_TRACE: 0x05 };

// state codes (LIVE.state, EVENT.level)
export const STATE_LABEL = ['예열', '일상', '주의', '위험', '보류', '센서 오류'];
// Home "센서 상태" text per LIVE.state
export const SENSOR_TEXT = ['예열 중', '정상 작동 중', '주의 감지 중', '위험 감지 중', '판정 보류(습도 급변)', '센서 오류'];

// Demo scenes (docs/ble-protocol.md §3.4). Only the scenes the watch firmware can show are listed;
// add 4 LPG / 5 염소 when the watch gets those cards.
export const DEMO_SCENES = {
  1: { name: '사과냄새', icon: 'apple', level: 2 },
  2: { name: '아기 기저귀 냄새', icon: 'baby', level: 2 },
  3: { name: '비 냄새', icon: 'cloud-rain', level: 2 },
};

// 알림 설정 «알람 임계값»: 5 stops, 0% … 100% = least … most sensitive. Each stop is the caution threshold
// (gas-resistance drop %) written to the watch; the watch uses 2x for danger.
// The middle stop is the firmware default (DEFAULT_THRESHOLD_X10 = 100 → 10%). Replay of docs/measurements
// (PLAN.md 2026-12-15 12:40): every stop gave 0 alerts on room air / apple / coffee and danger on ethanol.
export const SENSITIVITY_PCT = [20, 15, 10, 7.5, 5];

// 알림 강도 1~4 = phone vibration pattern (ms on/off). The watch has no motor and no speaker fitted
// (2026-12-17 student decision), so the strength the watch stores in CONFIG only drives the phone.
// The app remembers the last value it read or saved, so a new event does not wait on a GATT read.
export const VIBRATE_PATTERNS = [[300], [400, 200, 400], [500, 150, 500, 150, 500], [700, 150, 700, 150, 700, 150, 700]];
export const ALERT_STRENGTH_KEY = 'synapse.alertStrength';
export const DEFAULT_ALERT_STRENGTH = 2;

// 냄새 목록: the risk level the user gives each smell name (this phone only, localStorage).
export const SMELL_LEVELS_KEY = 'synapse.smellLevels';

// 냄새 알림 (추정, match.js): a real event "looks like" a labelled smell when the smaller of the two
// peak drops is at least this fraction of the larger (0.6 → 90% matches 54–150%). Not a measured
// identification: only the drop size is compared, so it is always shown with «추정».
export const MATCH_MIN_RATIO = 0.6;
// The popup waits until the live drop falls to this fraction of its peak (past the peak), or the event closes.
export const MATCH_PAST_PEAK = 0.9;

// Detail page "대처 방법". Stage 1 does not know the gas, so the advice depends only on the level.
export const GUIDE = {
  2: [
    '주변에 냄새가 날 만한 것(음식·세제·향수 등)이 있는지 확인하세요.',
    '원인을 모르겠으면 창문을 열어 환기하세요.',
  ],
  3: [
    '창문과 출입문을 열어 바로 환기하세요.',
    '가스레인지·난방기 등 불을 쓰는 기구가 켜져 있는지 확인하세요.',
    '어지럽거나 숨쉬기 불편하면 그 공간에서 바로 벗어나세요.',
  ],
};

// Sync: wait this long for the end marker, retry this many times (docs/ble-protocol.md §3.2)
export const SYNC_TIMEOUT_MS = 5000;
export const SYNC_RETRIES = 3;
