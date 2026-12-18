# CLAUDE.md — Synapse (후각 보조 웨어러블 · 막내 졸업과제)

> 이어서 작업할 때는 이 파일과 `PLAN.md` 를 먼저 읽는다. 전역 규칙은 `~/.claude/CLAUDE.md`.
> 출처: 2026-12-13 메일 「두근두근 막내의 졸업과제 도와주기」(정시언) · 요구 정리는 2026-12-14 grill 세션.

## 개요

후각 이상자(후각 장애·감퇴)를 위한 감각 보조 서비스 **Synapse**.
손목 워치(ESP32-S3 + BME690)가 공기 중 휘발성 물질 변화를 상시 측정하고, 이상이 있으면 **워치 화면**, 연결된 **폰 진동**으로 즉시 알린다(워치 알림음은 스피커 미장착으로 쓰지 않음, 결정 4). 폰 웹앱은 감지 로그를 기록·조회한다.

- **1단계(이번 1주, 시연 대상):** 규칙 기반 판정. 실제 감지는 «새로운 냄새 인식됨 + 위험도(일상/주의/위험) + 가스 저항 하락률(%)» 로만 표시한다.
- **2단계(향후 계획, 발표 자료에만):** 상세 정보 화면에서 모은 라벨 데이터로 냄새 종류 학습 판별.

## 기술 스택

| 영역 | 선택 |
|---|---|
| 보드 | Waveshare ESP32-S3-Touch-AMOLED-2.06 (410×502 AMOLED CO5300 · 터치 FT3168 · PMU AXP2101 · RTC PCF85063 · 코덱 ES8311 + 앰프(스피커는 **별도 부품**, 2핀 커넥터 비어 있음) · PSRAM 8MB · PWR/BOOT 버튼 · **진동 모터 없음**) |
| 센서 | 7Semi BME690 브레이크아웃 (I2C, 보드의 I2C 패드에 연결) |
| 펌웨어 | **PlatformIO + Arduino 프레임워크**(arduino-esp32 ≥ 3.2.0) + **LVGL 9.3** · Waveshare Arduino 예제를 바탕으로 |
| 앱 | **PWA**(HTML/CSS/JS, 빌드 도구 없음) · **Android Chrome Web Bluetooth** · 저장 IndexedDB · 위치 Geolocation + **카카오 로컬 API**(좌표→주소) |
| 배포 | **공개** GitHub 저장소 1개(펌웨어 `firmware/` + 앱 `app/`) · 앱은 GitHub Pages(HTTPS) |
| 디자인 | 학생 디자인이 기준 → 프로젝트 전용 `DESIGN.md`(전역 DESIGN.md 보다 우선, 다크 토글 없음) |

## 확정된 설계 결정 (grill 2026-12-14)

1. **판정은 워치가 혼자** 한다. 폰이 없어도 워치가 경고한다.
2. **판정 로직:** 예열 후 이동 기준선(가스 저항) → 하락률이 임계값 이상이면 «주의», 2배 이상이면 «위험». 감지 중 기준선 동결, 습도 급변 시 판정 보류, 알림 후 재알림 억제. **수치(예열 시간·기본 임계값)는 실측으로 정한다** — 추정값을 코드에 박지 않는다.
3. **표시의 정직성:** 실제 감지 화면에 가스 이름·ppm 을 쓰지 않는다. 가스 이름이 붙은 화면(사과·기저귀·LPG·염소 등)은 **시연 모드**에서만, «시연» 표시와 함께 띄운다. 예외(2026-12-19 학생 요청): 앱은 사용자가 직접 붙인 라벨 기록과 최대 하락률이 비슷하면 «‘라벨’ 냄새일 수 있어요» 를 **«추정»** 표시와 함께 띄운다(`app/match.js`, 워치 화면은 그대로 «새로운 냄새»).
4. **알림:** 워치 = 화면 전환만. 보드에는 ES8311 코덱·앰프만 있고 스피커는 별도 부품이라(2026-12-17 실기기 확인, Waveshare `08_ES8311` 예제도 «Speaker» 를 따로 요구) **스피커를 달지 않기로 학생이 결정(2026-12-17)**. 알림음 펌웨어(`audio.cpp`)는 남겨 두어 커넥터에 스피커만 꽂으면 울린다(발표에서 «향후 계획»). 디자인의 «진동설정 1~4» 는 **알림 강도 = 폰 진동 패턴(길이·횟수)** 으로 재정의(`app/config.js` `VIBRATE_PATTERNS`). 값은 지금처럼 워치 CONFIG 에 저장한다. 나의 찾기도 워치에서는 «여기 있어요!» 깜빡임 화면만 띄운다(터치·BOOT·60초에 멈춤, 2026-12-19 학생 결정).
5. **오프라인:** 워치가 사건을 내부에 저장하고 앱 재연결 시 동기화. 그때의 위치는 «동기화 시점 위치(추정)» 로 표시. 워치 시각은 연결 시 폰 시각으로 맞춘다(RTC).
6. **앱 구조(2026-12-15 Figma «졸작» 반영, 라이프 탭 폐지):** 하단 탭 없이 홈 한 화면(기기 탭은 2026-12-15 사용자 결정으로 폐지). 홈의 빠른 메뉴(알림 설정·냄새 목록·빠른 설정·나의 찾기)와 최근 로그 카드에서 전체 화면 페이지(최근 로그 = 전체 로그 + CSV · 상세 정보 = 라벨 수집 · 냄새 목록 = 냄새별 위험 등급 지정·저장(폰에만, 기록용) · 알림 설정 = 민감도 5단계 + 알림 강도 1~4)로 들어간다. 빠른 설정 = 시계 이름·연결/끊기·배터리·시연 띄우기(Figma 에 화면 없음, 옛 기기 탭 내용). 나의 찾기는 팝업. 홈의 연결 칩은 연결 중이면 «연결 끊기».
7. **시연 물질:** 손소독제(위험 단계) · 커피·사과(주의 단계). 실측 후 확정. 실제 위험 가스는 쓰지 않는다.

## 코딩 규칙

- 설정값(카카오 JS 키, BLE UUID, 임계값 기본값)은 한곳(`app/config.js`, `firmware/include/config.h`)에. 카카오 JS 키는 브라우저 노출용 키라 공개 저장소에 둬도 되나 **카카오 콘솔에서 GitHub Pages 도메인만 허용**. 그 밖의 비밀값은 커밋 금지.
- 사용자 노출 시각은 KST(전역 §5). 워치 RTC·로그 저장은 UTC epoch, 표시할 때 변환.
- 펌웨어 라이브러리 버전은 `platformio.ini` 에 고정(학생 Mac ↔ 이 PC 동일 결과).
- 앱은 외부 프레임워크 없이 시작. 라이브러리(차트 등)를 추가하면 사전 고지(전역 §5).
- 파비콘·탭 제목(전역 §22): Lucide **`wind`**(lucide 1.52.0 패키지에서 경로 확인) · `app/index.html` 에 base64 data URI 로 인라인(Pages 하위 경로 배포) · 탭 제목 «홈/빠른 설정/최근 로그/상세 정보/냄새 목록/알림 설정 — Synapse».
- BLE 상수(UUID·opcode·패킷 형식)의 원본은 `docs/ble-protocol.md`. 바꾸면 `app/config.js`·`firmware/include/config.h` 를 함께 고친다.
- 앱 스타일의 기준은 프로젝트 `DESIGN.md`(학생 Figma «졸작» 노드 457:462·457:953·457:1064·458:1301·458:1400·458:1634). 글꼴 Paperlogy 는 `app/fonts/`(OFL)에 포함. 토큰은 `app/style.css` `:root` 에만, 컴포넌트는 변수만 쓴다. 앱 화면 미리보기는 `?mock=1`(모의 데이터, DB 에 쓰지 않음).
- 목록 화면: 최근 로그는 Figma 카드 목록이라 15줄 페이지·건수(분모)만, 검색·정렬은 없다. 냄새 목록은 검색·위험 등급 필터(URL `?sq=&slv=`). 페이지 상태는 `?page=&ev=&rp=` 이고 페이지 열기는 history push(안드로이드 뒤로 = 나가기).

## Constraints

1. **Web Bluetooth 는 HTTPS + Android Chrome + 화면이 열려 있을 때만** 신뢰한다. iPhone Safari 는 미지원. 백그라운드 알림을 약속하지 않는다.
2. **BME690 은 학습 없이 가스 종류·ppm 을 모른다.** 1단계 UI·발표에서 측정값처럼 보이는 가스명/ppm 을 쓰지 않는다(심사 리스크).
3. **I2C:** SDA=GPIO15, SCL=GPIO14 (Waveshare `pin_config.h`, 공유 버스). **실기기 스캔(2026-12-14):** 0x18 ES8311 · 0x34 AXP2101 · 0x51 PCF85063 · 0x6B QMI8658 · **0x76 BME690**(chip_id 0x61, variant 0x2) · 0x40·0x7E 미상. FT3168 터치(0x38 예상)는 응답 없음 — 터치 리셋을 풀지 않은 bringup 상태라 그런지 미확인, 터치 작업 때 확인.
4. **저장소 위치(2026-12-17부터 학생 Mac이 주 개발 환경):** `~/workspace/synapse`(ASCII 경로, 공백 없음. `Desktop/무제 폴더` 에서 옮김) · GitHub `JJJ-0128/synapse` 공개 · 앱 https://jjj-0128.github.io/synapse/ . 예전 Windows PC 의 경로는 `OneDrive\workspace\synapse`.
5. **이 Mac(Apple Silicon, macOS 26) 의 PlatformIO 빌드(2026-12-17 실측):**
   - PlatformIO CLI 는 **Python 3.13 venv `~/.pio-cli`** 에 두고 `~/.local/bin/pio` 로 링크한다. `brew install platformio` 는 Python 3.15 위에서 돌아 pioarduino 55.03.311 이 `Python version must be 3.10 … 3.14` 로 거부한다(제거함).
   - 빌드: `cd firmware && pio run -e watch` (첫 빌드 약 4분 20초, RAM 12.2 % · Flash 35.5 % — Windows 결과와 같음). 업로드: `pio run -e watch -t upload` · 시리얼: `pio device monitor`. 포트는 보드를 꽂으면 `/dev/cu.usbmodem*` 로 잡힌다(자동 선택).
   - VS Code 에는 PlatformIO IDE 확장(`platformio.platformio-ide`)을 설치했다. 확장이 따로 받는 `~/.platformio/penv` 와 CLI venv 는 서로 독립적이다.
   - Windows 쪽 우회(`C:\pio`, `PLATFORMIO_BUILD_DIR`, `-j 1`, PowerShell 전용)는 Mac 에서는 쓰지 않는다. Windows PC 에서 다시 빌드할 때의 기록은 git 기록 `36a7fd0` 판 CLAUDE.md Constraints 6 에 있다.
6. 문서에 나오는 «전역 §N» 은 예전 PC 의 `~/.claude/CLAUDE.md` 를 가리킨다. **이 Mac 에는 그 파일이 없다.** 필요한 규칙(KST 표기, ASCII 경로, 라이브러리 추가 사전 고지, 파비콘 Lucide)은 이 파일 본문에 이미 옮겨 적혀 있다.
7. **GFX 라이브러리는 1.6.9 고정.** 1.6.0(Waveshare 표기)은 Arduino 코어 3.3.x 의 SPI API 와 컴파일 오류(Waveshare 번들은 수정판).
