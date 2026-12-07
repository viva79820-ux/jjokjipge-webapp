# Railway Storage Buckets 연결

강의 영상을 Railway Storage Buckets에 두고, 서명 주소로 올리고 재생하는 순서다. 2026-11-30 대표님 결정이다. 키 값은 이 문서에 적지 않는다. 값은 Vercel 환경변수와 비밀번호 저장소에만 둔다.

Railway Buckets는 비공개 S3 호환 저장소다. 공개 버킷은 없고, 파일은 서명 주소로만 열고 올린다. 지역은 싱가포르(`sin`)다. 변환 없이 mp4(`video/mp4`)만 올린다. 아이폰 설정 → 카메라 → 포맷의 '높은 호환성'은 H.264 녹화 설정이다. MOV 파일은 MP4로 내보낸 뒤 올린다. 저장 요금은 GB당 월 $0.015이고 버킷 전송과 S3 API 호출은 무료다. 올린 mp4를 그대로 `<video>`로 재생한다. `BUNNY_*` 환경변수와 웹훅은 쓰지 않는다.

출처:

- [Storage Buckets](https://docs.railway.com/storage-buckets)
- [Uploading & Serving Files](https://docs.railway.com/storage-buckets/uploading-serving)
- [railway bucket](https://docs.railway.com/cli/bucket)

## 1. 버킷 만들기

프로젝트 캔버스에서 Create를 누르고 Bucket을 고른다. 이름을 적고 지역을 고른 뒤 배포한다. 지역은 만든 뒤에 바꿀 수 없다.

CLI로 만들 수도 있다.

```text
railway bucket create <이름> --region sin
```

지역 코드는 아래 네 가지다. 출처: [railway bucket](https://docs.railway.com/cli/bucket)의 Create a bucket.

| 코드  | 위치                    |
| ----- | ----------------------- |
| `sjc` | 미국 서부, 캘리포니아   |
| `iad` | 미국 동부, 버지니아     |
| `ams` | 유럽 서부, 암스테르담   |
| `sin` | 아시아 태평양, 싱가포르 |

한국에서 재생할 버킷은 `sin`을 고른다. 문서에 나온 지역 가운데 가장 가깝다.

화면 이름은 2026-12-01에 연 공식 문서를 기준으로 적었다. 캔버스의 Create, Bucket은 [Storage Buckets](https://docs.railway.com/storage-buckets)의 Getting started와 같다.

배포가 끝나면 버킷의 Credentials 탭에 S3 접속 값이 나온다. 표시 이름과 S3 API에 쓰는 버킷 이름은 다르다. API에는 `BUCKET` 값을 쓴다. `RAILWAY_BUCKET_NAME`이라는 Railway 변수는 표시 이름이라 API 이름으로 쓰지 않는다.

## 2. 주소 방식

Railway 문서의 새 버킷은 버킷 이름이 서브도메인인 virtual-hosted 주소가 기본이다. 이 서버도 기본은 virtual-hosted로 서명 주소를 만든다. 엔드포인트는 환경변수로 받는다.

`RAILWAY_BUCKET_FORCE_PATH_STYLE`의 앞뒤 공백을 뺀 값이 `true`일 때만 path-style로 서명한다. 변수가 없거나 다른 값이면 virtual-hosted다.

그 변경 전에 만든 버킷은 경로 방식이 필요할 수 있다. Credentials 탭의 URL style이 path이면 Vercel에 이 변수를 `true`로 둔다. virtual이면 변수를 두지 않는다.

출처: [Storage Buckets](https://docs.railway.com/storage-buckets)의 URL style. CLI 출력의 `AWS_S3_URL_STYLE`은 [railway bucket](https://docs.railway.com/cli/bucket)의 credentials다.

## 3. Vercel 환경변수

값을 문서, 채팅, 깃에 붙이지 않는다. Credentials 탭의 복사 버튼으로 Vercel에만 넣는다.

| 환경변수                           | 넣는 값          | 찾는 곳                                                                                   |
| ---------------------------------- | ---------------- | ----------------------------------------------------------------------------------------- |
| `LECTURE_VIDEO_PROVIDER`           | `railway`        | 키 아님. 이 글자 그대로                                                                   |
| `RAILWAY_BUCKET_ENDPOINT`          | S3 엔드포인트    | Credentials의 `ENDPOINT`. 문서 예시는 `https://t3.storageapi.dev`                         |
| `RAILWAY_BUCKET_NAME`              | S3 API 버킷 이름 | Credentials의 `BUCKET`. 표시 이름이 아니다                                                |
| `RAILWAY_BUCKET_REGION`            | S3 서명 지역     | Credentials의 `REGION`. 문서 예시는 `auto`이며, 위에서 고른 `sin` 같은 위치 코드가 아니다 |
| `RAILWAY_BUCKET_ACCESS_KEY_ID`     | 액세스 키        | Credentials의 `ACCESS_KEY_ID`                                                             |
| `RAILWAY_BUCKET_SECRET_ACCESS_KEY` | 시크릿 키        | Credentials의 `SECRET_ACCESS_KEY`                                                         |
| `RAILWAY_BUCKET_FORCE_PATH_STYLE`  | `true` 또는 비움 | path-style일 때만 `true`. 없거나 다른 값이면 virtual-hosted. 연결 여부에는 쓰지 않는다    |

`LECTURE_STORAGE_LIMIT_BYTES`는 관리자 영상 저장소 카드의 용량 한도다. 비우면 카드는 한도 미설정이다. `CRON_SECRET`은 매일 한국 시간 03:00 용량 점검 호출에 쓴다.

위의 여섯 값(`LECTURE_VIDEO_PROVIDER`부터 `RAILWAY_BUCKET_SECRET_ACCESS_KEY`)이 모두 있어야 업로드가 연결됨이다. 하나라도 없으면 연결 전이라 차시를 올리지 못한다. `RAILWAY_BUCKET_FORCE_PATH_STYLE`은 그 여섯에 들어가지 않는다. 운영 값은 `LECTURE_VIDEO_PROVIDER=railway`다.

운영과 미리보기는 같은 Supabase를 쓴다. 환경변수는 Production과 Preview를 둘 다 켠다. 저장만으로는 이미 배포된 서버가 새 값을 읽지 않는다. Deployments에서 각각 Redeploy한다.

## 4. 브라우저 업로드 CORS

브라우저가 서명 PUT으로 직접 올리려면 버킷 CORS가 필요하다. 운영 버킷 CORS는 아래 값으로 설정이 끝나 있다. 허용 주소는 `https://angelsaju.com`만이고, 메서드는 PUT, GET, HEAD다.

키는 이 문서에 적지 않는다. 자기 터미널에서만 넣는다. 명령 앞에 액세스 키와 시크릿 키 환경변수를 그 터미널에 직접 설정한다. 변수 이름은 `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`다.

CORS 본문 파일 `cors.json`:

```json
{
  "CORSRules": [
    {
      "AllowedOrigins": ["https://angelsaju.com"],
      "AllowedMethods": ["PUT", "GET", "HEAD"],
      "AllowedHeaders": ["*"],
      "MaxAgeSeconds": 3000
    }
  ]
}
```

`AllowedHeaders`를 `*`로 둔 이유는 서명 PUT이 `Content-Type`과 서명 헤더를 미리 요청하기 때문이다. 출처의 예시와 같다. 메서드와 허용 주소만 이 프로젝트에 맞게 바꿨다.

```text
aws s3api put-bucket-cors --bucket <S3 API 버킷 이름> --endpoint-url <엔드포인트> --cors-configuration file://cors.json
```

`<S3 API 버킷 이름>`과 `<엔드포인트>`는 Credentials 탭의 `BUCKET`, `ENDPOINT`다. 키 값은 명령에 붙이지 않는다.

출처: [Uploading & Serving Files](https://docs.railway.com/storage-buckets/uploading-serving)의 Configuring CORS to upload files from a browser.

미리보기 주소는 배포마다 바뀐다. 위 규칙에는 넣지 않는다. 미리보기 도메인에서 브라우저로 직접 올리면 CORS가 막는다.

## 5. 서버와 화면

받는 파일은 mp4(`video/mp4`)뿐이다. 변환은 없다. 아이폰 설정 → 카메라 → 포맷의 '높은 호환성'은 H.264 녹화 설정이다. MOV 파일은 MP4로 내보낸 뒤 올린다. 올리기가 끝나면 상태가 바로 `ready`이고, 화면 문구는 '공개 가능'이다. 변환 대기는 없다.

1. 객체 키는 `lectures/<무작위 uuid>.mp4`이고, 이 키가 `provider_video_id`다.
2. 올리기 주소는 그 키의 서명 PUT이다. 유효 시간은 1시간이고 `Content-Type`은 `video/mp4`로 고정한다. 반환의 `method`는 `presigned-put`이다.
3. 한 번에 올리는 크기는 기존 파일 상한(5GB, 십진)과 S3 단일 PUT 상한(5GiB) 중 작은 값이다. 지금 작은 값은 기존 5GB다. 넘으면 서버가 서명 주소를 만들지 않는다.
4. 브라우저가 업로드를 마쳤다고 알리면 서버가 Head로 객체와 실제 크기를 확인한다. 웹훅은 없다. 상태가 바로 `ready`(공개 가능)가 되고 `storage_bytes`는 Head의 크기다. 변환 대기는 없다. 재생 시간은 브라우저 값을 0초에서 24시간까지 검사해 저장한다.
5. 재생 주소는 서명 GET이고 유효 시간은 6시간이다. 숨김, 준비 전, 권한이 없는 차시는 기존과 같이 주소를 만들지 않는다.
6. 삭제는 그 객체만 지운다. 용량 점검은 `lectures/` 아래 객체 크기를 더하고, 관리자 영상 저장소 카드의 사용량은 매일 한국 시간 03:00 점검 뒤에 갱신된다. 한도는 `LECTURE_STORAGE_LIMIT_BYTES`다.
7. 화면은 `presigned-put`이면 서명 주소에 PUT으로 파일을 올린다. `Content-Type`은 반환의 `metadata.filetype`이다. 올리기 전에 브라우저가 영상 길이를 읽고, 못 읽으면 올리지 않는다. PUT이 끝나면 서버에 완료를 알린다. 실패하거나 서명이 만료되면 이어서 올리기로 서명을 다시 받아 시도한다.
8. 재생은 `<video>`로 서명 GET을 연다. 포스터는 강의 썸네일이고, 이어 보기 위치는 기존 저장 주기와 같다. 주소를 못 열면 새로고침 안내를 보여 준다.
