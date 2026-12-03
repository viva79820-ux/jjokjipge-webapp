export type SajuInput = {
  calendar: "solar" | "lunar";
  year: number;
  month: number;
  day: number;
  isLeapMonth?: boolean;
  hour: number | null;
  minute: number | null;
};

export type Pillar = {
  stem: string;
  branch: string;
};

export type ElementName = "wood" | "fire" | "earth" | "metal" | "water";

export type ElementCounts = {
  wood: number;
  fire: number;
  earth: number;
  metal: number;
  water: number;
};

export type SajuChart = {
  year: Pillar;
  month: Pillar;
  day: Pillar;
  hour: Pillar | null;
  elements: ElementCounts;
  elementTotal: 6 | 8;
  solar: { year: number; month: number; day: number };
  standardTime: {
    year: number;
    month: number;
    day: number;
    hour: number | null;
    minute: number | null;
  } | null;
  flags: {
    dstAdjusted: boolean;
    lateNightNextDay: boolean;
    termDayUnknownTime: boolean;
  };
  version: "saju-calc-v1";
};

export type SajuError =
  | "invalid_date"
  | "invalid_time"
  | "invalid_leap_month"
  | "nonexistent_time"
  | "out_of_range";

export type SajuResult =
  { ok: true; chart: SajuChart } | { ok: false; error: SajuError };
