# CLAUDE.md — Synapse (후각 보조 웨어러블 · 막내 졸업과제)

> 이어서 작업할 때는 이 파일과 `PLAN.md` 를 먼저 읽는다. 전역 규칙은 `~/.claude/CLAUDE.md`.
> 출처: 2026-12-13 메일 「두근두근 막내의 졸업과제 도와주기」(정시언) · 요구 정리는 2026-12-14 grill 세션.

## 개요

후각 이상자(후각 장애·감퇴)를 위한 감각 보조 서비스 **Synapse**.
손목 워치(ESP32-S3 + BME690)가 공기 중 휘발성 물질 변화를 상시 측정하고, 이상이 있으면 **워치 화면 + 알림음**, 연결된 **폰 진동**으로 즉시 알린다. 폰 웹앱은 감지 로그를 기록·조회한다.

- **1단계(이번 1주, 시연 대상):** 규칙 기반 판정. 실제 감지는 «새로운 냄새 인식됨 + 위험도(일상/주의/위험) + 가스 저항 하락률(%)» 로만 표시한다.
- **2단계(향후 계획, 발표 자료에만):** 상세 정보 화면에서 모은 라벨 데이터로 냄새 종류 학습 판별.

## 기술 스택

| 영역 | 선택 |
|---|---|
| 보드 | Waveshare ESP32-S3-Touch-AMOLED-2.06 (410×502 AMOLED CO5300 · 터치 FT3168 · PMU AXP2101 · RTC PCF85063 · 코덱 ES8311 + 스피커 · PSRAM 8MB · PWR/BOOT 버튼 · **진동 모터 없음**) |
| 센서 | 7Semi BME690 브레이크아웃 (I2C, 보드의 I2C 패드에 연결) |
| 펌웨어 | **PlatformIO + Arduino 프레임워크**(arduino-esp32 ≥ 3.2.0) + **LVGL 9.3** · Waveshare Arduino 예제를 바탕으로 |
| 앱 | **PWA**(HTML/CSS/JS, 빌드 도구 없음) · **Android Chrome Web Bluetooth** · 저장 IndexedDB · 위치 Geolocation + **카카오 로컬 API**(좌표→주소) |
| 배포 | **공개** GitHub 저장소 1개(펌웨어 `firmware/` + 앱 `app/`) · 앱은 GitHub Pages(HTTPS) |
| 디자인 | 학생 디자인이 기준 → 프로젝트 전용 `DESIGN.md`(전역 DESIGN.md 보다 우선, 다크 토글 없음) |

## 확정된 설계 결정 (grill 2026-12-14)

1. **판정은 워치가 혼자** 한다. 폰이 없어도 워치가 경고한다.
2. **판정 로직:** 예열 후 이동 기준선(가스 저항) → 하락률이 임계값 이상이면 «주의», 2배 이상이면 «위험». 감지 중 기준선 동결, 습도 급변 시 판정 보류, 알림 후 재알림 억제. **수치(예열 시간·기본 임계값)는 실측으로 정한다** — 추정값을 코드에 박지 않는다.
3. **표시의 정직성:** 실제 감지 화면에 가스 이름·ppm 을 쓰지 않는다. 가스 이름이 붙은 화면(사과·기저귀·LPG·염소 등)은 **시연 모드**에서만, «시연» 표시와 함께 띄운다.
4. **알림:** 워치 = 화면 전환 + 스피커. 디자인의 «진동설정 1~4» 는 **알림 강도(음량·반복)** 로 재정의. 촉각은 폰 `navigator.vibrate`.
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
4. **저장소 위치:** `OneDrive\workspace\synapse`(ASCII 경로, 전역 §10) · GitHub `JJJ-0128/synapse` 공개(2026-12-15 SK-Jeong-0513 에서 이전) · 앱 https://jjj-0128.github.io/synapse/ . `OneDrive\막내과제` 에는 안내 파일만.
5. 전역 §25 도구 함정 적용(파일은 Edit/Write 로, PowerShell 로 한글 파일 재저장 금지, 콘솔 cp949).
6. **이 PC 의 PlatformIO 빌드(2026-12-14 실측, 4회 실패 끝에 확정):**
   - **PowerShell 도구에서** `$env:PLATFORMIO_CORE_DIR="C:\pio"; & "$env:USERPROFILE\.pio-cli\Scripts\python.exe" -m platformio run -e <env>`.
   - Git Bash 에서 돌리면 ESP 툴체인 설치기가 `MSys/Mingw is not supported` 로 거부한다. PowerShell 에서 `pio.exe` 를 직접 부르면 `No such command "<pio.exe 경로>"` 가 난다 → `python -m platformio` 로.
   - PlatformIO CLI 는 `~\.pio-cli` venv 에 둔다. `~\.platformio\penv` 는 pioarduino 가 직접 관리하므로 거기서 pio 를 돌리면 `WinError 5` 로 깨진다.
   - 코어 경로 `C:\pio` 는 Windows 260자 경로 제한 회피용(LongPaths 꺼져 있음). 학생 Mac 은 기본값 그대로.
   - **병렬 빌드가 `cc1.exe: CreateProcess: No such file or directory` 로 실패하면(2026-12-15, 2회 연속 다른 파일에서, 여유 메모리 약 1 GB) `-j 1` 을 붙인다** — 단일 작업으로는 통과. 원인(메모리 추정)은 미확인.
   - **빌드 폴더도 짧게:** NimBLE 추가 후 `.pio\build` 안 경로가 길어져 `cc1.exe: CreateProcess: No such file or directory` 로 실패(2026-12-14). → `$env:PLATFORMIO_BUILD_DIR="C:\pio\b"` 를 함께 준다(업로드도 같은 값). `platformio.ini` 에는 넣지 않는다(학생 Mac 용).
7. **GFX 라이브러리는 1.6.9 고정.** 1.6.0(Waveshare 표기)은 Arduino 코어 3.3.x 의 SPI API 와 컴파일 오류(Waveshare 번들은 수정판).
