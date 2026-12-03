const SEOUL = "Asia/Seoul";
const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: SEOUL,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZoneName: "longOffset",
});

export type WallClock = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

export type ResolvedInstant = {
  utcMs: number;
  offsetMs: number;
};

type SeoulReading = WallClock & {
  second: number;
  offsetMs: number;
};

function parseOffset(label: string) {
  if (label === "GMT") return 0;
  const matched = /^GMT([+-])(\d{1,2})(?::(\d{2})(?::(\d{2}))?)?$/.exec(label);
  if (!matched) {
    throw new Error("Unexpected Asia/Seoul offset");
  }
  const sign = matched[1] === "-" ? -1 : 1;
  const hours = Number(matched[2]);
  const minutes = matched[3] ? Number(matched[3]) : 0;
  const seconds = matched[4] ? Number(matched[4]) : 0;
  return sign * ((hours * 60 + minutes) * 60 + seconds) * 1000;
}

function readSeoul(utcMs: number): SeoulReading {
  const map: Record<string, string> = {};
  for (const part of formatter.formatToParts(new Date(utcMs))) {
    map[part.type] = part.value;
  }
  let year = Number(map.year);
  let month = Number(map.month);
  let day = Number(map.day);
  let hour = Number(map.hour);
  if (hour === 24) {
    hour = 0;
    const next = new Date(Date.UTC(year, month - 1, day + 1));
    year = next.getUTCFullYear();
    month = next.getUTCMonth() + 1;
    day = next.getUTCDate();
  }
  return {
    year,
    month,
    day,
    hour,
    minute: Number(map.minute),
    second: Number(map.second),
    offsetMs: parseOffset(map.timeZoneName),
  };
}

// 같은 벽시계가 두 번이면 더 이른 UTC를 고른다. 없는 시각이면 null.
export function resolveSeoulWall(wall: WallClock): ResolvedInstant | null {
  const localAsUtc = Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    0,
  );
  const offsets = new Set<number>();
  const start = localAsUtc - 48 * HOUR_MS;
  const end = localAsUtc + 48 * HOUR_MS;
  for (let cursor = start; cursor <= end; cursor += HOUR_MS) {
    offsets.add(readSeoul(cursor).offsetMs);
  }

  const matches: ResolvedInstant[] = [];
  for (const offsetMs of offsets) {
    const utcMs = localAsUtc - offsetMs;
    const back = readSeoul(utcMs);
    if (
      back.year === wall.year &&
      back.month === wall.month &&
      back.day === wall.day &&
      back.hour === wall.hour &&
      back.minute === wall.minute &&
      back.second === 0 &&
      back.offsetMs === offsetMs
    ) {
      matches.push({ utcMs, offsetMs });
    }
  }
  matches.sort((left, right) => left.utcMs - right.utcMs);
  if (matches.length === 0) return null;
  return matches[0];
}

// 서머타임만 뺀 표준 오프셋. +10:00→+09:00, +09:30→+08:30.
export function toStandardOffset(offsetMs: number) {
  if (offsetMs === 10 * HOUR_MS) return 9 * HOUR_MS;
  if (offsetMs === 9 * HOUR_MS + 30 * MINUTE_MS) {
    return 8 * HOUR_MS + 30 * MINUTE_MS;
  }
  return offsetMs;
}

export function standardClock(utcMs: number, standardOffsetMs: number) {
  const shifted = new Date(utcMs + standardOffsetMs);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}
