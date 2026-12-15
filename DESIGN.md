---
name: Synapse App UI
description: 학생 Figma «졸작»(2026-12-15, 노드 457:462·457:953·457:1064·458:1301·458:1400·458:1634)의 모바일 앱 토큰. 전역 DESIGN.md 보다 우선.
colors:
  accent: "#00E0D5"        # 로고(흰 배경)·큰 버튼·알약 라벨·타일·상세 막대
  on-accent: "#141A19"     # accent 위 글자
  accent-soft: "rgba(0, 224, 213, 0.2)"   # 최근 로그 카드 (#00e0d533)
  accent-half: "rgba(0, 224, 213, 0.5)"   # 냄새 목록 행
  accent-pick: "#6FE9E9"   # 고른 선택지(알림 강도)·일상 배지
  surface: "#FFFFFF"       # 페이지·카드·팝업
  ghost: "rgba(255, 255, 255, 0.4)"       # 홈 최근 로그 두 번째 이후 카드
  ghost-text: "rgba(0, 0, 0, 0.55)"       # 그 카드의 글자 (#0000008c)
  chart: "#EFEFEF"         # 변화 그래프 바탕
  text: "#141A19"
  on-grad: "#FFFFFF"       # 홈 배경 위 글자·아이콘·배터리 호
  muted: "#7A7A7A"         # 보조 글자 (Figma 상세 정보)
  border: "#D8DEE8"        # 전역 DESIGN.md 값 (그래프 격자·태그)
  ring-disc: "rgba(255, 255, 255, 0.22)"  # 배터리 원판
  ring-knob: "#6CC7B3"     # 배터리 호 끝 점
  scrim: "rgba(40, 92, 108, 0.72)"        # 팝업 뒤 (흐림 6px)
  caution: "#D7993D"       # 워치 «주의» 카드 (ui_theme.h)
  on-caution: "#000000"
  danger: "#EA3524"        # 워치 «위험» 카드 (ui_theme.h)
  on-danger: "#FFFFFF"
background:
  home: app/assets/home-bg.png   # Figma 홈 배경 이미지(256×502) 그대로, cover
typography:
  family: Paperlogy (app/fonts, SIL OFL 1.1), Pretendard, "Noto Sans KR", system-ui, sans-serif
  logo: 24px / 900 (Black)
  page-title: 24px / 700
  big-button: 18px / 700
  section: 16px / 700 (홈 «최근 로그») · 카드 제목 16px / 600
  body: 14px / 500–600 (항목 값·선택지)
  small: 12px / 400–500 (부제·로그 줄·빠른 메뉴)
  tick: 8px / 400 (임계값 눈금)
rounded:
  sm: 8px      # 홈 최근 로그 카드
  md: 12px     # 큰 버튼·냄새 행·타일
  lg: 16px     # 빠른 메뉴·로그 카드·선택지
  xl: 18px     # 알약 라벨·검색창·팝업
  pill: 999px  # 배지
shadow:
  card: 0 0 8px rgba(0,0,0,.25) · menu: 0 0 7.3px · option: 0 0 4px · button: 0 0 1.8px (모두 rgba(0,0,0,.25))
spacing: 4px 기준 — xs 4 · sm 8 · md 16 · lg 24 · xl 32 (전역과 같음). 화면 좌우 여백 32px.
---

## 원칙

- **기준은 학생 Figma «졸작»**(위 6개 노드, 402×874 프레임). 예전 기준 `docs/design/app-v1.png` 는 이력용.
  디자인이 바뀌면 이 파일 값을 바꾸고 `app/style.css` `:root` 를 맞춘다(컴포넌트는 변수만 쓴다).
- **다크 토글 없음**(프로젝트 CLAUDE.md). 홈은 배경 이미지, 나머지 페이지는 흰 바탕.
- **아이콘은 Lucide**(`app/icons.js`, lucide-static 1.52.0) — Figma 의 PNG 아이콘(Icons8 계열)은 쓰지 않는다(전역 §7).

## 디자인에서 바꾼 것 (이유)

| 디자인 | 구현 | 이유 |
|---|---|---|
| 로그·카드·상세에 가스 이름(LPG·락스·탄 냄새·염소가스) | 실제 감지는 «새로운 냄새» + 위험도 배지, 가스 이름은 시연 이벤트에만(«시연» 배지) | 1단계는 가스 종류를 모른다(CLAUDE.md Constraints 2) |
| 상세 «가스 종류» · «감지 농도 1.8 ppm» · ppm 그래프 | «냄새 종류»(라벨이 있으면 «직접 붙인 라벨») · «하락률» · 하락률 그래프 | 같은 이유 |
| «새로운 냄새» 청록 글자 | 청록 밑줄 | 연한 청록 카드 위 청록 글자는 대비가 낮다 |
| 최근 로그 «24시간이 지난 로그는 사라집니다» | 전체 기록 + 15줄 페이지 · CSV 내보내기 | 라이프 탭을 없애며 전체 로그를 여기로 옮김(사용자 결정 2026-12-15), 라벨 데이터를 지우지 않는다 |
| 알림 설정 «진동설정 1~4» | «알림 강도 1~4» | 워치에 진동 모터가 없다(CLAUDE.md 결정 4) |
| 알람 임계값 0~100% | 민감도 5단계 → 하락률 임계값(`config.js` `SENSITIVITY_PCT`, 임시값) | 사용자 결정 2026-12-15. 단계 값은 측정 후 확정 |
| 냄새 목록 행의 등급(고정 글자) | 행마다 등급 선택 + «저장»(폰 localStorage) | 사용자 결정: 냄새별 등급 지정·저장. 1단계 알림에는 쓰이지 않는 기록용 |
| 홈 «빠른 설정»(연결 화면 없음) | 빠른 설정 페이지(시계 이름·연결/끊기·배터리·시연 띄우기) | Figma 에 목적지 화면이 없다. 기기 탭은 사용자 결정(2026-12-15)으로 없애고 내용을 여기로 옮김 |
| 하단 탭 홈 / 기기 | 하단 탭 없음(홈 한 화면) | 같은 사용자 결정 |
| 홈 최근 로그 카드에 배지 없음 | 위험도 배지 추가 | 위험도를 홈에서 바로 보이게(이전 구현 유지) |
| 홈 상단 연결 문구만 | «워치 연결» / 연결 중엔 «연결 끊기» 칩 · 센서 상태 문구 덧붙임 | 연결 수단이 필요하다 |
| 나의 찾기 «종 + 사선» 그림 | Lucide `bell-ring` | 울리는 중을 나타내는 아이콘 |

## 컴포넌트

- **페이지(최근 로그·상세 정보·냄새 목록·알림 설정·빠른 설정):** 로고(accent) / 제목 24px / 부제 12px / 본문 / 아래 고정 큰 버튼(1개 269px, 2개 146px씩). 하단 탭은 숨긴다.
- **팝업(나의 찾기):** scrim + 흐림 위 흰 카드 `min(322px, 92vw) × min(715px, 86vh)`, radius 18.
- **알약 라벨:** accent 바탕, on-accent 글자, radius 18, 최소 폭 95px — 상세 정보 항목 이름.
- **위험도 배지:** 일상 = accent-pick, 주의 = caution, 위험 = danger, 시연 = text 바탕 흰 글자.
- **냄새 목록:** 검색창(1px text 테두리, radius 18, 높이 46) + «위험 등급 전체 ▼» 필터 + accent-half 행. 상태는 URL `?sq=&slv=`.
