export const pointSettingFields = [
  {
    key: "signup_points",
    label: "회원가입 포인트",
    max: 10_000,
    charge: null,
  },
  {
    key: "review_points",
    label: "후기 작성 포인트",
    max: 10_000,
    charge: null,
  },
  {
    key: "bonus_percent_10000",
    label: "10,000원 충전 보너스",
    max: 30,
    charge: 10_000,
  },
  {
    key: "bonus_percent_30000",
    label: "30,000원 충전 보너스",
    max: 30,
    charge: 30_000,
  },
  {
    key: "bonus_percent_50000",
    label: "50,000원 충전 보너스",
    max: 30,
    charge: 50_000,
  },
  {
    key: "bonus_percent_100000",
    label: "100,000원 충전 보너스",
    max: 30,
    charge: 100_000,
  },
] as const;

export type PointSettingField = (typeof pointSettingFields)[number];
export type PointSettingKey = PointSettingField["key"];
export type PointSettings = Record<PointSettingKey, number>;

const numberFormat = new Intl.NumberFormat("ko-KR");

export function formatPointSetting(field: PointSettingField, value: number) {
  return `${numberFormat.format(value)}${field.charge === null ? "포인트" : "%"}`;
}

export function formatChargedPoints(charge: number, bonusPercent: number) {
  return `${numberFormat.format((charge * (100 + bonusPercent)) / 100)}포인트`;
}

export function parsePointSettingInput(value: unknown, max: number) {
  if (typeof value !== "string" || !value || /[^0-9]/.test(value)) return null;
  const amount = Number(value);
  return Number.isInteger(amount) && amount <= max ? amount : null;
}

export function readPointSettings(row: unknown): PointSettings | null {
  if (!row || typeof row !== "object") return null;
  const values = row as Record<string, unknown>;
  const settings = {} as PointSettings;
  for (const { key, max } of pointSettingFields) {
    const value = values[key];
    if (
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      value < 0 ||
      value > max
    )
      return null;
    settings[key] = value;
  }
  return settings;
}

export function changedPointSettings(
  previous: PointSettings,
  next: PointSettings,
) {
  return pointSettingFields.filter(({ key }) => previous[key] !== next[key]);
}
