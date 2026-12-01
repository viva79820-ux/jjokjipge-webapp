import "server-only";

import { createBunnyLectureVideoStore } from "./bunny";
import { lectureVideoProviderName } from "./limits";
import { mockLectureVideoStore } from "./mock";
import { createRailwayLectureVideoStore } from "./railway";

// 업로드와 용량 조회에 쓰는 값이다. 웹훅 읽기 키는 이 판단에 넣지 않는다.
export const lectureBunnyRequiredEnv = [
  "BUNNY_STREAM_LIBRARY_ID",
  "BUNNY_STREAM_API_KEY",
  "BUNNY_ACCOUNT_API_KEY",
] as const;

export const lectureRailwayRequiredEnv = [
  "RAILWAY_BUCKET_ENDPOINT",
  "RAILWAY_BUCKET_NAME",
  "RAILWAY_BUCKET_REGION",
  "RAILWAY_BUCKET_ACCESS_KEY_ID",
  "RAILWAY_BUCKET_SECRET_ACCESS_KEY",
] as const;

export const lectureVideoStorageNotReady = "영상 저장소 준비 안 됨";

type LectureVideoEnv = Record<string, string | undefined>;

function envValue(env: LectureVideoEnv, name: string) {
  const value = env[name];
  return typeof value === "string" ? value.trim() : "";
}

function libraryIdReady(value: string) {
  return /^[A-Za-z0-9-]+$/.test(value);
}

function railwayConfigured(env: LectureVideoEnv) {
  return lectureRailwayRequiredEnv.every((name) => envValue(env, name) !== "");
}

// 운영에서 Bunny가 연결되지 않으면 준비 안 됨. 개발·미리보기는 모형으로 준비된 상태다.
// Railway는 설정이 모두 있을 때만 연결됨이다. 하나라도 없으면 미리보기도 연결 전이다.
export function lectureVideoStorageJudgment(
  env: LectureVideoEnv = process.env,
) {
  if (envValue(env, "LECTURE_VIDEO_PROVIDER") === "railway") {
    return railwayConfigured(env) ? null : lectureVideoStorageNotReady;
  }
  if (env.VERCEL_ENV !== "production") return null;
  if (envValue(env, "LECTURE_VIDEO_PROVIDER") !== "bunny") {
    return lectureVideoStorageNotReady;
  }
  if (
    !lectureBunnyRequiredEnv.every((name) => envValue(env, name) !== "") ||
    !libraryIdReady(envValue(env, "BUNNY_STREAM_LIBRARY_ID"))
  ) {
    return lectureVideoStorageNotReady;
  }
  return null;
}

export function getLectureVideoStore() {
  const provider = lectureVideoProviderName(process.env.LECTURE_VIDEO_PROVIDER);
  if (provider === "bunny") return createBunnyLectureVideoStore();
  if (provider === "railway") return createRailwayLectureVideoStore();
  return mockLectureVideoStore;
}
