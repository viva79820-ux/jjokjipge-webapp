import "server-only";

import { randomUUID } from "node:crypto";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { lectureVideoMaxBytes, type LectureVideoMimeType } from "./limits";
import {
  LectureStorageRejected,
  type LectureUploadAuthorization,
  type LectureVideoStatusReport,
  type LectureVideoStore,
} from "./types";

// 브라우저 PUT에 체크섬 헤더가 서명되면 업로드가 거절된다.
// WHEN_REQUIRED는 명령이 체크섬을 요구할 때만 붙인다.
const uploadTtlSeconds = 60 * 60;
const playbackTtlSeconds = 6 * 60 * 60;
const maxDurationSeconds = 24 * 60 * 60;
const s3SinglePutMaxBytes = 5 * 1024 ** 3;
const listPageLimit = 1000;
const keyPattern =
  /^lectures\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.mp4$/i;

type Env = Record<string, string | undefined>;

type ObjectCommand = {
  input?: object;
};

type ObjectClient = {
  send(command: ObjectCommand): Promise<unknown>;
};

export type RailwayLectureVideoOptions = {
  env?: Env;
  now?: () => number;
  createId?: () => string;
  client?: ObjectClient;
  sign?: (command: ObjectCommand, expiresIn: number) => Promise<string>;
};

export function railwayUploadMaxBytes() {
  return Math.min(lectureVideoMaxBytes, s3SinglePutMaxBytes);
}

function setting(env: Env, name: string) {
  const value = env[name];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`강의 영상 환경변수 ${name}이 없습니다.`);
  }
  return value.trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isMissingObject(error: unknown) {
  if (!isRecord(error)) return false;
  if (error.name === "NotFound" || error.name === "NoSuchKey") return true;
  const metadata = error.$metadata;
  return isRecord(metadata) && metadata.httpStatusCode === 404;
}

// 새 버킷 기본은 virtual-hosted. "true"일 때만 path-style.
export function railwayForcePathStyle(value: string | undefined) {
  return value?.trim() === "true";
}

export function railwayAddressStyle(env: Env) {
  return {
    endpoint: setting(env, "RAILWAY_BUCKET_ENDPOINT"),
    region: setting(env, "RAILWAY_BUCKET_REGION"),
    forcePathStyle: railwayForcePathStyle(env.RAILWAY_BUCKET_FORCE_PATH_STYLE),
  };
}

function contentTypeForMime(mimeType: string): LectureVideoMimeType {
  if (mimeType === "video/mp4") return "video/mp4";
  throw new LectureStorageRejected("영상은 mp4만 올릴 수 있어요.");
}

function contentTypeForKey(videoId: string): LectureVideoMimeType {
  if (videoId.toLowerCase().endsWith(".mp4")) return "video/mp4";
  throw new LectureStorageRejected("영상은 mp4만 올릴 수 있어요.");
}

function requireKey(videoId: string) {
  if (!keyPattern.test(videoId)) {
    throw new LectureStorageRejected("영상 주소를 확인해 주세요.");
  }
  return videoId;
}

function assertUploadSize(sizeBytes: unknown) {
  const max = railwayUploadMaxBytes();
  if (
    typeof sizeBytes !== "number" ||
    !Number.isSafeInteger(sizeBytes) ||
    sizeBytes <= 0 ||
    sizeBytes > max
  ) {
    throw new LectureStorageRejected("영상 크기는 1바이트에서 5GB까지예요.");
  }
  return sizeBytes;
}

function assertDuration(durationSeconds: unknown) {
  if (
    typeof durationSeconds !== "number" ||
    !Number.isInteger(durationSeconds) ||
    durationSeconds < 0 ||
    durationSeconds > maxDurationSeconds
  ) {
    throw new LectureStorageRejected("재생 시간은 0초에서 24시간까지예요.");
  }
  return durationSeconds;
}

function byteCount(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error("저장소 객체 크기를 읽지 못했어요.");
  }
  return value;
}

export function createRailwayLectureVideoStore(
  options: RailwayLectureVideoOptions = {},
): LectureVideoStore {
  const env = options.env ?? process.env;
  const now = options.now ?? Date.now;
  const createId = options.createId ?? randomUUID;
  let cached: S3Client | null = null;

  function bucket() {
    const name = setting(env, "RAILWAY_BUCKET_NAME");
    if (name.includes("/") || /\s/.test(name)) {
      throw new Error(
        "강의 영상 환경변수 RAILWAY_BUCKET_NAME을 확인해 주세요.",
      );
    }
    return name;
  }

  function realClient() {
    if (cached) return cached;
    const address = railwayAddressStyle(env);
    cached = new S3Client({
      region: address.region,
      endpoint: address.endpoint,
      forcePathStyle: address.forcePathStyle,
      credentials: {
        accessKeyId: setting(env, "RAILWAY_BUCKET_ACCESS_KEY_ID"),
        secretAccessKey: setting(env, "RAILWAY_BUCKET_SECRET_ACCESS_KEY"),
      },
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
    return cached;
  }

  const send = async (command: ObjectCommand) => {
    if (options.client) return options.client.send(command);
    return realClient().send(command as never);
  };

  const sign = async (command: ObjectCommand, expiresIn: number) => {
    if (options.sign) return options.sign(command, expiresIn);
    return getSignedUrl(realClient(), command as never, { expiresIn });
  };

  async function head(videoId: string) {
    const key = requireKey(videoId);
    try {
      const payload = await send(
        new HeadObjectCommand({
          Bucket: bucket(),
          Key: key,
        }),
      );
      if (!isRecord(payload)) {
        throw new Error("저장소 객체를 읽지 못했어요.");
      }
      return payload;
    } catch (error) {
      if (isMissingObject(error)) return null;
      if (error instanceof LectureStorageRejected) throw error;
      if (error instanceof Error && error.message.startsWith("강의 영상")) {
        throw error;
      }
      if (
        error instanceof Error &&
        error.message === "저장소 객체를 읽지 못했어요."
      ) {
        throw error;
      }
      throw new Error("저장소 객체를 확인하지 못했어요.");
    }
  }

  return {
    async createVideo({ title, mimeType }) {
      if (typeof title !== "string" || !title.trim()) {
        throw new Error("영상 제목이 필요해요.");
      }
      contentTypeForMime(mimeType ?? "video/mp4");
      const videoId = `lectures/${createId()}.mp4`;
      requireKey(videoId);
      return { videoId };
    },
    async issueUpload({ videoId, mimeType, sizeBytes }) {
      const key = requireKey(videoId);
      assertUploadSize(sizeBytes);
      const contentType = contentTypeForMime(
        mimeType ?? contentTypeForKey(key),
      );
      if (contentType !== contentTypeForKey(key)) {
        throw new LectureStorageRejected("영상은 mp4만 올릴 수 있어요.");
      }
      const command = new PutObjectCommand({
        Bucket: bucket(),
        Key: key,
        ContentType: contentType,
      });
      const url = await sign(command, uploadTtlSeconds);
      const upload: LectureUploadAuthorization = {
        videoId: key,
        endpoint: url,
        signature: "",
        expireUnix: Math.floor(now() / 1000) + uploadTtlSeconds,
        libraryId: bucket(),
        metadata: {
          filetype: contentType,
          title: "",
        },
        method: "presigned-put",
        expiresInSeconds: uploadTtlSeconds,
      };
      return upload;
    },
    async getStatus(videoId) {
      const payload = await head(videoId);
      if (!payload) {
        return {
          status: "created",
          encodeProgress: 0,
          durationSeconds: null,
          storageBytes: null,
        };
      }
      const storageBytes = assertUploadSize(byteCount(payload.ContentLength));
      return {
        status: "ready",
        encodeProgress: 100,
        durationSeconds: null,
        storageBytes,
      };
    },
    async confirmUpload({ videoId, durationSeconds }) {
      const duration = assertDuration(durationSeconds);
      const payload = await head(videoId);
      if (!payload) {
        throw new LectureStorageRejected("올린 영상을 찾지 못했어요.");
      }
      const storageBytes = assertUploadSize(byteCount(payload.ContentLength));
      const report: LectureVideoStatusReport = {
        status: "ready",
        encodeProgress: 100,
        durationSeconds: duration,
        storageBytes,
      };
      return report;
    },
    async deleteVideo(videoId) {
      const key = requireKey(videoId);
      try {
        await send(
          new DeleteObjectCommand({
            Bucket: bucket(),
            Key: key,
          }),
        );
      } catch (error) {
        if (isMissingObject(error)) return;
        throw new Error("영상을 지우지 못했어요.");
      }
    },
    async getPlayback(videoId) {
      const payload = await head(videoId);
      if (!payload) return null;
      assertUploadSize(byteCount(payload.ContentLength));
      const key = requireKey(videoId);
      const url = await sign(
        new GetObjectCommand({
          Bucket: bucket(),
          Key: key,
        }),
        playbackTtlSeconds,
      );
      return { embedUrl: url };
    },
    async getStorageUsage() {
      let usedBytes = 0;
      let token: string | undefined;
      const seen = new Set<string>();
      for (let page = 0; page < listPageLimit; page += 1) {
        const payload = await send(
          new ListObjectsV2Command({
            Bucket: bucket(),
            Prefix: "lectures/",
            ContinuationToken: token,
          }),
        );
        if (!isRecord(payload)) {
          throw new Error("저장소 사용량을 읽지 못했어요.");
        }
        const contents = payload.Contents;
        if (contents != null && !Array.isArray(contents)) {
          throw new Error("저장소 사용량을 읽지 못했어요.");
        }
        for (const item of contents ?? []) {
          if (!isRecord(item))
            throw new Error("저장소 사용량을 읽지 못했어요.");
          usedBytes += byteCount(item.Size ?? 0);
        }
        if (payload.IsTruncated !== true) {
          if (!Number.isSafeInteger(usedBytes)) {
            throw new Error("저장소 사용량을 읽지 못했어요.");
          }
          return { usedBytes };
        }
        if (typeof payload.NextContinuationToken !== "string") {
          throw new Error("저장소 사용량을 읽지 못했어요.");
        }
        if (seen.has(payload.NextContinuationToken)) {
          throw new Error("저장소 사용량을 읽지 못했어요.");
        }
        seen.add(payload.NextContinuationToken);
        token = payload.NextContinuationToken;
      }
      throw new Error("저장소 사용량을 읽지 못했어요.");
    },
  };
}
