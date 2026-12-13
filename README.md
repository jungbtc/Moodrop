# Moodrop

Pinterest 보드에서 원하는 핀을 골라 이미지 파일이나 한 장의 무드보드로 저장하는 Chrome 확장 프로그램입니다. Chrome 사이드 패널에서 선택부터 저장까지 할 수 있습니다.

## 1분 사용 영상

[**한국어 사용 영상 다운로드**](https://github.com/jungbtc/Moodrop/raw/refs/heads/main/docs/moodrop-guide-ko.mp4) · MP4 · 1080p · 9 MB

![Chrome에 Moodrop을 설치하고 예시 보드에서 사진 한 장, 여러 장의 ZIP, 무드보드 JPG를 저장하는 과정](docs/moodrop-guide-ko.webp)

| 시작 시간 | 내용 |
| --- | --- |
| 00:05 | Chrome에 확장 프로그램 설치하기 |
| 00:16 | Pinterest 보드에서 Moodrop 열기 |
| 00:22 | 사진 한 장만 골라 저장하기 |
| 00:31 | 여러 장을 ZIP으로 저장하기 |
| 00:39 | 무드보드의 열 수, 간격, 배경색 바꾸기 |
| 00:51 | JPG로 저장하고 다운로드 확인하기 |

<details>
<summary>핀 선택과 무드보드 화면 크게 보기</summary>

<p>
  <img src="docs/pins.png" width="310" alt="핀 선택 화면에서 사진 8장을 모두 선택한 모습">
  <img src="docs/board.png" width="310" alt="사진 8장을 크림색 배경에 3열로 배치한 무드보드 미리보기">
</p>

</details>

## 설치

1. [저장소 ZIP 다운로드](https://github.com/jungbtc/Moodrop/archive/refs/heads/main.zip) 후 압축을 풀거나 이 저장소를 복제합니다.
2. Chrome 116 이상에서 `chrome://extensions`를 열고 **개발자 모드**를 켭니다.
3. **압축해제된 확장 프로그램 로드**를 누르고 `manifest.json`이 들어 있는 [Moodrop-Chrome](Moodrop-Chrome) 폴더를 선택합니다.
4. Chrome 툴바의 확장 프로그램 메뉴에서 Moodrop을 고정합니다. 사용하는 동안 설치한 폴더를 그대로 두세요.

## 저장하기

Pinterest에서 보드, 섹션 또는 핀을 열고 툴바의 **Moodrop**을 누르세요. 로그인이 필요하면 Chrome에서 Pinterest에 로그인하세요. 보드를 자동으로 스크롤하는 동안 탭과 사이드 패널을 열어 두세요. **여기까지**를 누르면 지금까지 읽은 핀으로 작업할 수 있습니다.

| 선택한 항목 | 저장 결과 |
| --- | --- |
| 핀 한 개 | 원본을 먼저 요청하고, 받을 수 없으면 페이지에서 제공하는 큰 이미지부터 시도합니다. |
| 핀 여러 개 | 이미지 파일에 순서대로 번호를 붙여 ZIP 하나로 저장합니다. |
| 무드보드 | 핀의 열과 열 안의 순서를 살려 JPG 한 장으로 저장합니다. 미리보기에서 열 수, 간격, 배경색, 너비를 바꿀 수 있습니다. |

화면에 로드된 핀만 수집합니다. 섹션별로 나뉜 보드는 각 섹션을 따로 여는 편이 좋습니다. 동영상은 대표 이미지만 저장합니다. 용량 제한과 긴 무드보드의 자동 축소 기준은 [사용 안내](Moodrop-Chrome/README.txt)를 참고하세요.

## 개인정보와 권한

Moodrop을 실행한 탭에서 핀을 읽고 `i.pinimg.com`에서 이미지를 받습니다. ZIP과 JPG는 기기에서 생성합니다. Moodrop은 별도 계정이나 외부 처리 서버를 사용하지 않습니다.

이용 권한이 있는 이미지만 저장하세요. Moodrop은 Pinterest의 공식 확장 프로그램이 아닙니다.

## 테스트

Node.js 24에서 단위 테스트를 실행합니다.

```sh
node --test extension-tests/*.test.mjs
```

브라우저 테스트에는 Playwright와 `unzip`이 필요합니다. 임시 Chrome 프로필과 가상 보드를 사용해 툴바 실행, 핀 선택, 이미지·ZIP·JPG 저장, 취소 동작을 검사합니다.

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium --no-shell
node extension-tests/chrome.cjs
```

## 라이선스

Moodrop은 [GNU General Public License 버전 3](LICENSE)으로 배포합니다. 버전 3만 적용됩니다.

`SPDX-License-Identifier: GPL-3.0-only`
