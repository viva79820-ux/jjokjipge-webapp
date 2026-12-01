import "server-only";

// 저장소 호출 형태를 고정한다. LECTURE_VIDEO_PROVIDER=mock|railway 로 구현을 고른다.
// API 키는 이 파일에 두지 않는다.

export const lectureVideoProviders = ["mock", "railway"] as const;

export type LectureVideoProviderName = (typeof lectureVideoProviders)[number];

export const lessonVideoStatuses = [
  "created",
  "uploading",
  "processing",
  "ready",
  "failed",
] as const;

export type LessonVideoStatus = (typeof lessonVideoStatuses)[number];

export type LectureUploadAuthorization = {
  videoId: string;
  endpoint: string;
  signature: string;
  expireUnix: number;
  libraryId: string;
  metadata: {
    filetype: string;
    title: string;
  };
  // railway는 presigned-put. 없으면 모형 업로드다.
  method?: "presigned-put";
  expiresInSeconds?: number;
};

// 호출한 쪽에 그대로 보여 줄 저장소 거절. 비밀값은 메시지에 넣지 않는다.
export class LectureStorageRejected extends Error {
  readonly lectureStorageCode = "rejected" as const;
}

export type LectureVideoStatusReport = {
  status: LessonVideoStatus;
  encodeProgress: number | null;
  durationSeconds: number | null;
  storageBytes: number | null;
};

export type LecturePlayback = {
  embedUrl: string;
};

export type LectureStorageUsage = {
  usedBytes: number;
};

export interface LectureVideoStore {
  createVideo(input: {
    title: string;
    mimeType?: string;
  }): Promise<{ videoId: string }>;
  // 이어 올리기용 서명. 반환 값에 API 키를 넣지 않는다.
  issueUpload(input: {
    videoId: string;
    mimeType?: string;
    sizeBytes?: number;
  }): Promise<LectureUploadAuthorization>;
  getStatus(videoId: string): Promise<LectureVideoStatusReport>;
  // Railway는 웹훅이 없다. 브라우저가 업로드를 마쳤다고 알리면 Head로 확인한다.
  confirmUpload?(input: {
    videoId: string;
    durationSeconds: number;
  }): Promise<LectureVideoStatusReport>;
  // 저장소가 404를 주면 이미 지워진 것으로 보고 성공 처리한다.
  deleteVideo(videoId: string): Promise<void>;
  // ready일 때만 재생 주소. Railway는 서명 GET이다.
  getPlayback(videoId: string): Promise<LecturePlayback | null>;
  getStorageUsage(): Promise<LectureStorageUsage>;
}
