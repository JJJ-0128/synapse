// Synapse BLE GATT server (NimBLE-Arduino 2.x). Packet layouts: docs/ble-protocol.md v1.
// Not done yet (see PLAN.md): ATT error 0x80 on bad writes (they are logged and ignored),
// persistent event store, TRACE data (always n = 0), RTC.
#include "ble.h"
#include <Arduino.h>
#include <NimBLEDevice.h>
#include <Preferences.h>
#include <esp_mac.h>
#include <esp_random.h>
#include "config.h"

namespace {

struct EventRec {
  uint32_t seq, startUtc, baselineOhm;
  uint16_t peakDropX10, durationS;
  uint8_t level, flags, demoScene;
};
enum : uint8_t { EV_OPEN = 1, EV_REPLAY = 2, EV_DEMO = 4, EV_TIME_UNSYNCED = 8 };

NimBLECharacteristic *chInfo, *chLive, *chEvent, *chControl, *chConfig, *chTrace, *chBatt;
BleHandlers handlers;
Preferences prefs;
char name[16];
volatile bool connected = false;

uint32_t storeId;
EventRec events[EVENT_CAPACITY];
uint16_t evCount = 0, evHead = 0;  // ring: oldest at (evHead - evCount)
uint32_t nextSeq = 1;

uint16_t thresholdX10 = DEFAULT_THRESHOLD_X10;
uint8_t alertStrength = DEFAULT_ALERT_STRENGTH;

bool timeSynced = false;
bool warmingUp = true;
EventRec openEv;
bool evIsOpen = false;
uint32_t utcAtSet = 0, msAtSet = 0;

// Work queued by callbacks (NimBLE host task) for ble_poll() (loop task)
volatile bool syncPending = false;
volatile uint32_t syncFrom = 0;
volatile int demoPending = -1;
volatile int findMePending = -1;

template <typename T> void put(uint8_t *b, size_t off, T v) { memcpy(b + off, &v, sizeof v); }

const EventRec &evAt(uint16_t i) { return events[(evHead + EVENT_CAPACITY - evCount + i) % EVENT_CAPACITY]; }

void updateInfo() {
  uint8_t b[16] = {};
  b[0] = PROTO_VERSION;
  b[1] = (timeSynced ? 1 : 0) | (warmingUp ? 2 : 0);
  put(b, 2, storeId);
  put(b, 6, evCount ? evAt(0).seq : (uint32_t)0);
  put(b, 10, evCount ? evAt(evCount - 1).seq : (uint32_t)0);
  put(b, 14, EVENT_CAPACITY);
  chInfo->setValue(b, sizeof b);
}

void updateConfig() {
  uint8_t b[4];
  b[0] = CONFIG_VERSION;
  put(b, 1, thresholdX10);
  b[3] = alertStrength;
  chConfig->setValue(b, sizeof b);
}

void notifyEvent(const EventRec &e, uint8_t extraFlags) {
  uint8_t b[20] = {};
  put(b, 0, e.seq);
  put(b, 4, e.startUtc);
  b[8] = e.level;
  b[9] = e.flags | extraFlags;
  put(b, 10, e.peakDropX10);
  put(b, 12, e.baselineOhm);
  put(b, 16, e.durationS);
  b[18] = e.demoScene;
  chEvent->setValue(b, sizeof b);
  chEvent->notify();
}

void notifyEndMarker(uint32_t count) {
  uint8_t b[20] = {};
  put(b, 4, count);
  chEvent->setValue(b, sizeof b);
  chEvent->notify();
}

class ServerCb : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer *, NimBLEConnInfo &info) override {
    connected = true;
    Serial.printf("# BLE connected %s\n", info.getAddress().toString().c_str());
  }
  void onDisconnect(NimBLEServer *, NimBLEConnInfo &, int reason) override {
    connected = false;
    Serial.printf("# BLE disconnected (reason %d), advertising again\n", reason);
    NimBLEDevice::startAdvertising();
  }
};

class ControlCb : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic *c, NimBLEConnInfo &) override {
    NimBLEAttValue v = c->getValue();
    const uint8_t *d = v.data();
    size_t n = v.size();
    uint32_t u32 = 0;
    if (n == 5) memcpy(&u32, d + 1, 4);
    if (n == 5 && d[0] == OP_SET_TIME) {
      utcAtSet = u32;
      msAtSet = millis();
      timeSynced = true;
      updateInfo();
      Serial.printf("# BLE SET_TIME %lu\n", (unsigned long)u32);
    } else if (n == 5 && d[0] == OP_SYNC_FROM) {
      syncFrom = u32;
      syncPending = true;
    } else if (n == 2 && d[0] == OP_FIND_ME) {
      findMePending = d[1] ? 1 : 0;
    } else if (n == 2 && d[0] == OP_DEMO) {
      demoPending = d[1];
    } else if (n == 5 && d[0] == OP_SELECT_TRACE) {
      uint8_t b[6] = {};  // no traces stored yet: seq 0, n 0 (docs §2.6)
      b[4] = SAMPLE_PERIOD_MS / 1000;
      chTrace->setValue(b, sizeof b);
    } else {
      Serial.printf("# BLE CONTROL rejected: op 0x%02X len %u\n", n ? d[0] : 0, (unsigned)n);
    }
  }
};

class ConfigCb : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic *c, NimBLEConnInfo &) override {
    NimBLEAttValue v = c->getValue();
    const uint8_t *d = v.data();
    uint16_t th = 0;
    if (v.size() == 4) memcpy(&th, d + 1, 2);
    if (v.size() != 4 || d[0] != CONFIG_VERSION || th < THRESHOLD_X10_MIN || th > THRESHOLD_X10_MAX || d[3] < 1 || d[3] > 4) {
      Serial.printf("# BLE CONFIG rejected (len %u)\n", (unsigned)v.size());
      updateConfig();  // put the stored value back
      return;
    }
    thresholdX10 = th;
    alertStrength = d[3];
    prefs.putUShort("th", thresholdX10);
    prefs.putUChar("as", alertStrength);
    updateConfig();
    Serial.printf("# BLE CONFIG threshold %.1f%% strength %u\n", thresholdX10 / 10.0f, alertStrength);
  }
};

}  // namespace

void ble_begin(const BleHandlers &h) {
  handlers = h;
  prefs.begin("synapse", false);
  thresholdX10 = prefs.getUShort("th", DEFAULT_THRESHOLD_X10);
  alertStrength = prefs.getUChar("as", DEFAULT_ALERT_STRENGTH);
  storeId = esp_random() | 1;  // RAM store: new id every boot (config.h)

  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_BT);
  snprintf(name, sizeof name, "Synapse-%02X%02X", mac[4], mac[5]);

  NimBLEDevice::init(name);
  NimBLEServer *srv = NimBLEDevice::createServer();
  srv->setCallbacks(new ServerCb());

  NimBLEService *svc = srv->createService(BLE_UUID_SERVICE);
  chInfo = svc->createCharacteristic(BLE_UUID_INFO, NIMBLE_PROPERTY::READ);
  chLive = svc->createCharacteristic(BLE_UUID_LIVE, NIMBLE_PROPERTY::NOTIFY);
  chEvent = svc->createCharacteristic(BLE_UUID_EVENT, NIMBLE_PROPERTY::NOTIFY);
  chControl = svc->createCharacteristic(BLE_UUID_CONTROL, NIMBLE_PROPERTY::WRITE);
  chConfig = svc->createCharacteristic(BLE_UUID_CONFIG, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::WRITE);
  chTrace = svc->createCharacteristic(BLE_UUID_TRACE, NIMBLE_PROPERTY::READ);
  chControl->setCallbacks(new ControlCb());
  chConfig->setCallbacks(new ConfigCb());
  uint8_t emptyTrace[6] = {};
  emptyTrace[4] = SAMPLE_PERIOD_MS / 1000;
  chTrace->setValue(emptyTrace, sizeof emptyTrace);
  updateInfo();
  updateConfig();
  svc->start();

  NimBLEService *bat = srv->createService(NimBLEUUID((uint16_t)0x180F));
  chBatt = bat->createCharacteristic(NimBLEUUID((uint16_t)0x2A19), NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY);
  uint8_t unknown = 0;
  chBatt->setValue(&unknown, 1);
  bat->start();

  // 128-bit service UUID in the advertisement, name in the scan response (docs §1)
  NimBLEAdvertising *adv = NimBLEDevice::getAdvertising();
  NimBLEAdvertisementData ad, sr;
  ad.setFlags(BLE_HS_ADV_F_DISC_GEN | BLE_HS_ADV_F_BREDR_UNSUP);
  ad.addServiceUUID(NimBLEUUID(BLE_UUID_SERVICE));
  sr.setName(name);
  adv->setAdvertisementData(ad);
  adv->setScanResponseData(sr);
  adv->enableScanResponse(true);
  bool ok = adv->start();
  Serial.printf("# BLE %s advertising: %s, store_id 0x%08lX\n", name, ok ? "ok" : "FAILED", (unsigned long)storeId);
}

void ble_poll() {
  if (demoPending >= 0) {
    uint8_t scene = demoPending;
    demoPending = -1;
    if (handlers.onDemo) handlers.onDemo(scene);
    if (scene) ble_add_event(ST_CAUTION, 0, 0, 0, scene);
  }
  if (findMePending >= 0) {
    bool on = findMePending;
    findMePending = -1;
    if (handlers.onFindMe) handlers.onFindMe(on);
  }
  if (syncPending) {
    syncPending = false;
    uint32_t from = syncFrom, sent = 0;
    for (uint16_t i = 0; i < evCount; i++) {
      const EventRec &e = evAt(i);
      if (e.seq > from) {
        notifyEvent(e, EV_REPLAY);
        sent++;
        delay(10);  // let the controller drain notifications
      }
    }
    notifyEndMarker(sent);
    Serial.printf("# BLE SYNC_FROM %lu: sent %lu\n", (unsigned long)from, (unsigned long)sent);
  }
}

bool ble_connected() { return connected; }
const char *ble_name() { return name; }

void ble_send_live(const SensorReading &r, uint32_t baselineOhm, int16_t dropX10, uint8_t state, uint8_t flags) {
  if (!connected) return;
  uint8_t b[18];
  put(b, 0, (uint32_t)r.gasOhm);
  put(b, 4, baselineOhm);
  put(b, 8, (int16_t)lroundf(r.tempC * 100));
  put(b, 10, (uint16_t)lroundf(r.humPct * 100));
  put(b, 12, (uint16_t)lroundf(r.pressHpa * 10));
  put(b, 14, dropX10);
  b[16] = state;
  b[17] = flags;
  chLive->setValue(b, sizeof b);
  chLive->notify();
}

void ble_set_battery(uint8_t pct) {
  chBatt->setValue(&pct, 1);
  if (connected) chBatt->notify();
}

static EventRec newEvent(uint8_t level, uint16_t peakDropX10, uint32_t baselineOhm) {
  EventRec e = {};
  e.seq = nextSeq++;
  uint32_t utc;
  if (clock_now_utc(utc)) {
    e.startUtc = utc;
  } else {
    e.startUtc = millis() / 1000;
    e.flags |= EV_TIME_UNSYNCED;
  }
  e.level = level;
  e.peakDropX10 = peakDropX10;
  e.baselineOhm = baselineOhm;
  return e;
}

static void storeEvent(const EventRec &e) {
  events[evHead] = e;
  evHead = (evHead + 1) % EVENT_CAPACITY;
  if (evCount < EVENT_CAPACITY) evCount++;
  updateInfo();
  if (connected) notifyEvent(e, 0);
}

uint32_t ble_add_event(uint8_t level, uint16_t peakDropX10, uint32_t baselineOhm, uint16_t durationS, uint8_t demoScene) {
  EventRec e = newEvent(level, peakDropX10, baselineOhm);
  e.durationS = durationS;
  e.demoScene = demoScene;
  if (demoScene) e.flags |= EV_DEMO;
  storeEvent(e);
  Serial.printf("# event #%lu level %u demo %u\n", (unsigned long)e.seq, level, demoScene);
  return e.seq;
}

void ble_event_open(uint8_t level, uint16_t peakDropX10, uint32_t baselineOhm) {
  openEv = newEvent(level, peakDropX10, baselineOhm);
  evIsOpen = true;
  if (connected) notifyEvent(openEv, EV_OPEN);
  Serial.printf("# event #%lu OPEN level %u drop %.1f%%\n", (unsigned long)openEv.seq, level, peakDropX10 / 10.0f);
}

void ble_event_update(uint8_t level, uint16_t peakDropX10, uint16_t durationS) {
  if (!evIsOpen) return;
  openEv.level = level;
  openEv.peakDropX10 = peakDropX10;
  openEv.durationS = durationS;
  if (connected) notifyEvent(openEv, EV_OPEN);
  Serial.printf("# event #%lu level %u drop %.1f%%\n", (unsigned long)openEv.seq, level, peakDropX10 / 10.0f);
}

void ble_event_close(uint8_t level, uint16_t peakDropX10, uint16_t durationS) {
  if (!evIsOpen) return;
  evIsOpen = false;
  openEv.level = level;
  openEv.peakDropX10 = peakDropX10;
  openEv.durationS = durationS;
  storeEvent(openEv);
  Serial.printf("# event #%lu closed level %u peak %.1f%% %us\n", (unsigned long)openEv.seq, level, peakDropX10 / 10.0f, durationS);
}

void ble_set_warming(bool on) {
  warmingUp = on;
  updateInfo();
}

uint16_t ble_threshold_x10() { return thresholdX10; }
uint8_t ble_alert_strength() { return alertStrength; }

bool clock_now_utc(uint32_t &utc) {
  if (!timeSynced) return false;
  utc = utcAtSet + (millis() - msAtSet) / 1000;
  return true;
}
