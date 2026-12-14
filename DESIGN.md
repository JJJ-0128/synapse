---
name: Synapse App UI
description: 학생 디자인(docs/design/app-v1.png, 2026-12-13 메일)에서 추출한 모바일 앱 토큰. 전역 DESIGN.md 보다 우선.
colors:
  grad-tl: "#72C1C3"      # 홈 배경 그라데이션 왼쪽 위
  grad-tr: "#8AC6A9"      # 오른쪽 위
  grad-br: "#87C8C8"      # 오른쪽 아래
  grad-bl: "#54B5D6"      # 왼쪽 아래
  accent: "#66DDD4"       # 타일·큰 버튼·알약 라벨·로그 막대·닫기 버튼
  on-accent: "#000000"    # accent 위 글자 (디자인의 «확인했어요»)
  surface: "#FFFFFF"      # 카드·기기/라이프 배경·상세 카드
  sheet: "#E6ECE6"        # 팝업 패널
  scrim: "rgba(40, 92, 108, 0.72)"  # 팝업 뒤 (디자인 #386161 ~ #285C6C, 흐림)
  text: "#000000"
  on-grad: "#FFFFFF"      # 그라데이션 위 글자·아이콘
  muted: "#5F6B7A"        # 전역 DESIGN.md 값 (디자인 이미지의 보조 글자 회색 대용)
  border: "#D8DEE8"       # 전역 DESIGN.md 값
  caution: "#D7993D"      # 워치 «주의» 카드 (ui_theme.h GRAD_OLIVE_BOTTOM)
  on-caution: "#000000"
  danger: "#EA3524"       # 워치 «위험» 카드 (ui_theme.h GRAD_RED_TOP)
  on-danger: "#FFFFFF"
typography:
  family: Pretendard, "Noto Sans KR", system-ui, sans-serif
  logo: 1.5rem / 700
  title: 1.25rem / 700
  body: 1rem / 400 / 1.55
  label: 0.875rem / 600 / 1.4
  caption: 0.75rem / 600 / 1.4    # 위험도 배지
rounded:
  sm: 8px      # 로그 카드·타일·입력
  md: 12px     # 요약 카드·큰 버튼
  lg: 20px     # 팝업 패널
  pill: 999px  # 알약 라벨·배지
spacing: 4px 기준 — xs 4 · sm 8 · md 16 · lg 24 · xl 32 (전역과 같음)
elevation: 전역 DESIGN.md raised / overlay 그대로
---

## 원칙

- **기준은 학생 디자인 이미지** `docs/design/app-v1.png`(홈·기기·최근 로그·상세 로그). 색은 이미지 픽셀에서 뽑았다.
  Figma 나 새 캡처가 오면 이 파일의 값을 바꾸고 `app/style.css` `:root` 를 맞춘다(컴포넌트는 변수만 쓴다).
- **다크 토글 없음**(프로젝트 CLAUDE.md). 홈은 그라데이션, 기기·라이프는 흰 배경.
- 아이콘은 Lucide(`app/icons.js`).

## 디자인에서 바꾼 것 (이유)

| 디자인 | 구현 | 이유 |
|---|---|---|
| 로그·상세에 가스 이름(LPG·락스·염소가스) | «새로운 냄새» + 위험도 배지 | 1단계는 가스 종류를 모른다(CLAUDE.md Constraints 2). 가스 이름은 시연 이벤트에만, «시연» 배지와 함께 |
| 감지 농도 «1.8 ppm», ppm 그래프 | 가스 저항 최대 하락률(%) · 하락률 변화 그래프 | 같은 이유 |
| 기기 타일 글자 흰색 | 검정(on-accent) | accent 위 흰 글자는 대비 약 1.6:1 로 읽기 어렵다. 큰 버튼과 같은 글자색으로 맞춤 |
| 기기 «커스터마이징» 타일 | «냄새 목록»(실제 감지 설명 + 시연 냄새 띄우기) | 프로젝트 CLAUDE.md 탭 구성 결정 |
| 워치 사진 | Lucide `watch` 아이콘 | 사진 원본 없음 |
| «새로운 냄새» 강조(청록 글자) | 청록 밑줄 | 밝은 패널 위 청록 글자는 대비가 낮다. 워치 카드의 밑줄 표현을 따름 |

## 컴포넌트

- **팝업(최근 로그·상세·세팅·냄새 목록):** scrim + 흐림 위에 `sheet` 패널, 고정 크기 `min(380px, 92vw) × min(680px, 86vh)`,
  머리(닫기 X) / 본문(스크롤) / 아래 accent 큰 버튼 3단(전역 §24).
- **알약 라벨:** accent 바탕, on-accent 글자, pill 모서리 — 상세 카드의 항목 이름.
- **위험도 배지:** 주의 = caution, 위험 = danger, 시연 = text 바탕 흰 글자.
- **목록(라이프):** 전역 §14 — 검색·위험도·구분 필터(Form row), 열 정렬(⇅ / ▲▼), 15줄 페이지, 건수는 분모와 함께, 상태는 URL.
