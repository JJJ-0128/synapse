# Synapse

후각 이상자를 위한 냄새·공기질 감지 웨어러블(졸업과제).
Waveshare ESP32-S3-Touch-AMOLED-2.06 워치 + BME690 센서 + Android 웹앱(PWA, Web Bluetooth).

| 폴더 | 내용 |
|---|---|
| `firmware/` | 워치 펌웨어 (PlatformIO + Arduino + LVGL) |
| `app/` | 폰 웹앱 (Android Chrome) — 작성 중 |
| `docs/` | BLE 통신 규격 등 |

기획·일정은 [PLAN.md](PLAN.md), 설계 결정은 [CLAUDE.md](CLAUDE.md).

## 센서 배선

BME690 브레이크아웃 → 보드의 I2C 패드 (터치·전원칩과 같은 버스):

| BME690 | 보드 |
|---|---|
| VCC | 3.3V |
| GND | GND |
| SDA | GPIO15 |
| SCL | GPIO14 |

## 펌웨어 굽기 (Mac)

1. VS Code 에 **PlatformIO IDE** 확장 설치.
2. 이 저장소를 받고 VS Code 로 `firmware/` 폴더를 연다(첫 빌드는 도구를 내려받느라 오래 걸린다).
3. 보드를 USB-C 로 연결 → 아래 상태 막대의 **→ (Upload)** → **플러그 (Serial Monitor)**.

터미널이라면: `cd firmware && pio run -e bringup -t upload && pio device monitor`

### 지금 있는 환경

- `bringup` — 배선 확인용. 시리얼에 I2C 장치 목록과 `ms,temp_c,hum_pct,press_hpa,gas_ohm,status` CSV 를 3초마다 출력하고, 화면에도 표시한다.

## 라이선스

`firmware/lib/bme69x/` 는 Bosch Sensortec BME690 SensorAPI(BSD-3-Clause) 원본이다.
