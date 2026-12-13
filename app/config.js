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

// Sync: wait this long for the end marker, retry this many times (docs/ble-protocol.md §3.2)
export const SYNC_TIMEOUT_MS = 5000;
export const SYNC_RETRIES = 3;
