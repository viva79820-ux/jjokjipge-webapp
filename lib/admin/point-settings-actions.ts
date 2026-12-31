"use server";

import { revalidatePath } from "next/cache";
import { isPointsEnabled } from "@/lib/points/feature";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "./auth";
import {
  changedPointSettings,
  parsePointSettingInput,
  pointSettingFields,
  readPointSettings,
  type PointSettings,
} from "./point-settings";

export type PointSettingsActionState =
  | { status: "saved"; message: string; settings: PointSettings }
  | {
      status: "idle" | "denied" | "invalid" | "unchanged" | "reload";
      message: string;
    };

function readFormValues(form: FormData, prefix: string): PointSettings | null {
  const settings = {} as PointSettings;
  for (const { key, max } of pointSettingFields) {
    const values = form.getAll(`${prefix}${key}`);
    const value =
      values.length === 1 ? parsePointSettingInput(values[0], max) : null;
    if (value === null) return null;
    settings[key] = value;
  }
  return settings;
}

const invalidInput = {
  status: "invalid",
  message: "포인트는 0~10,000, 보너스 비율은 0~30 사이의 정수로 입력해 주세요.",
} as const;
const conflict = {
  status: "reload",
  message:
    "다른 관리자가 먼저 설정을 저장했습니다. 새로고침해서 최신 값을 확인해 주세요.",
} as const;
const readFailed = {
  status: "reload",
  message:
    "현재 포인트 설정을 확인하지 못해 저장하지 않았습니다. 새로고침해 주세요.",
} as const;
const saveUnconfirmed = {
  status: "reload",
  message:
    "저장 결과를 확인하지 못했습니다. 새로고침해서 현재 설정을 확인해 주세요.",
} as const;

export async function updatePointSettings(
  form: FormData,
): Promise<PointSettingsActionState> {
  const admin = await requireAdmin();
  if (!admin) return { status: "denied", message: "관리자 권한이 필요합니다." };
  if (!isPointsEnabled()) {
    return {
      status: "denied",
      message: "포인트 기능이 꺼져 있어 저장할 수 없습니다.",
    };
  }
  if (!(form instanceof FormData)) return invalidInput;

  const baseline = readFormValues(form, "original_");
  const settings = readFormValues(form, "");
  if (!baseline || !settings) return invalidInput;
  if (!changedPointSettings(baseline, settings).length)
    return { status: "unchanged", message: "바뀐 값이 없습니다." };

  let writing = false;
  let count: number;
  try {
    const db = createAdminClient();
    const { data: row, error: readError } = await db
      .rpc("get_point_settings")
      .single();
    const current = readError ? null : readPointSettings(row);
    if (!current) return readFailed;
    // shortcut: the current RPC has no atomic comparison; recheck here until it accepts the baseline under lock.
    if (changedPointSettings(baseline, current).length) return conflict;

    writing = true;
    const { data, error } = await db.rpc("update_point_settings", {
      p_signup_points: settings.signup_points,
      p_review_points: settings.review_points,
      p_bonus_percent_10000: settings.bonus_percent_10000,
      p_bonus_percent_30000: settings.bonus_percent_30000,
      p_bonus_percent_50000: settings.bonus_percent_50000,
      p_bonus_percent_100000: settings.bonus_percent_100000,
      p_admin_id: admin.userId,
    });
    if (error?.message === "POINT_SETTING_INVALID_INPUT") return invalidInput;
    if (
      error ||
      typeof data !== "number" ||
      !Number.isInteger(data) ||
      data < 0 ||
      data > pointSettingFields.length
    )
      return saveUnconfirmed;
    count = data;
  } catch {
    return writing ? saveUnconfirmed : readFailed;
  }

  if (count === 0) return conflict;
  revalidatePath("/admin/point-settings");
  return {
    status: "saved",
    message: `${count}개 항목을 저장했습니다.`,
    settings,
  };
}
