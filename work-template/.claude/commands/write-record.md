---
description: requests 폴더의 요청 파일로 문안을 쓰고 results 폴더에 저장한다
---

아래 순서대로 한다. 중간에 멈췄다가 다시 실행해도 끝난 학생은 다시 쓰지 않는다.

1. `node tools/check.js`를 실행해 남은 꾸러미와 학생을 확인한다. 남은 것이 없으면 알려 주고 끝낸다.
2. 꾸러미를 하나씩 처리한다. `requests/꾸러미ID.json`을 읽고 `instructions`, `rules`, `style`을 지킨다.
   `kind`가 `factcheck`이면 문안을 쓰지 않는다. `instructions`의 형식대로 학생마다 `issues`만 적어 저장하고 4번에서 형식만 확인한다.
   `kind`가 `transcribe`이면 `images` 폴더에서 `students`의 `image` 파일을 하나씩 읽고, `instructions`의 형식대로 학생마다 `text`와 `unclear`만 적어 저장한다. 이미지가 없으면 그 학생은 쓰지 말고 마지막에 알린다.
3. 학생을 **한 명씩** 쓴다. 그 학생의 `evidence`만 보고 쓰고, 한 명을 끝낼 때마다 `results/꾸러미ID.json`에 저장한다. 앞서 저장한 학생의 결과는 지우지 않는다.

```json
{
  "packageId": "요청 파일의 값",
  "results": [
    { "code": "S01", "sentences": [{ "text": "문장", "evidence": ["O1"] }], "missing": [], "excluded": [] }
  ]
}
```

4. `node tools/check.js 꾸러미ID`로 검사한다. 걸린 학생만 안내된 만큼 고치고 다시 검사한다. 한 학생을 **최대 2번**까지 고친다.
   - 글자 수를 맞추려고 근거에 없는 사실을 더하지 않는다.
   - 근거가 부족해 짧으면 늘리지 말고 `missing`에 필요한 관찰을 적는다.
   - 2번 고쳐도 걸리면 그대로 두고 마지막에 알린다.
5. 같은 꾸러미 학생끼리 첫 문장 구조나 표현이 겹치면 사실은 그대로 두고 표현을 바꾼 뒤 다시 검사한다.
6. 마지막에 완료, 근거 부족, 실패 인원을 알려 주고, 웹앱의 「결과 파일 올리기」에서 `results` 폴더의 파일을 고르라고 안내한다.
