import "server-only";

import { requireAdmin } from "@/lib/admin/auth";
import {
  pointSettingFields,
  readPointSettings,
  type PointSettingField,
  type PointSettings,
} from "@/lib/admin/point-settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type ChangeRow = {
  id: string;
  key: string;
  old_value: number;
  new_value: number;
  changed_by: string;
  changed_at: string;
};

type PointSettingChange = {
  id: string;
  field: PointSettingField;
  previous: number;
  next: number;
  changedAt: string;
  adminName: string;
};

type LoadResult =
  | { status: "ready"; settings: PointSettings; changes: PointSettingChange[] }
  | { status: "denied" | "unavailable" };

export async function loadPointSettings(): Promise<LoadResult> {
  if (!(await requireAdmin())) return { status: "denied" };

  try {
    const db = createAdminClient();
    const [current, history] = await Promise.all([
      db.rpc("get_point_settings").single(),
      db
        .from("point_setting_changes")
        .select("id,key,old_value,new_value,changed_by,changed_at")
        .order("changed_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(20),
    ]);

    const settings = current.error ? null : readPointSettings(current.data);
    if (!settings || history.error || !history.data)
      return { status: "unavailable" };

    const rows: ChangeRow[] = history.data;
    const names = new Map<string, string>();
    if (rows.length) {
      const ids = [...new Set(rows.map((row) => row.changed_by))];
      const session = await createClient();
      const { data: profiles, error } = await session
        .from("profiles")
        .select("id,name")
        .in("id", ids);
      if (error || !profiles) return { status: "unavailable" };
      for (const profile of profiles) {
        if (typeof profile.name === "string" && profile.name.trim()) {
          names.set(profile.id, profile.name.trim());
        }
      }
    }

    const changes: PointSettingChange[] = [];
    for (const row of rows) {
      const field = pointSettingFields.find(({ key }) => key === row.key);
      if (!field) return { status: "unavailable" };
      changes.push({
        id: row.id,
        field,
        previous: row.old_value,
        next: row.new_value,
        changedAt: row.changed_at,
        adminName: names.get(row.changed_by) ?? "알 수 없음",
      });
    }
    return { status: "ready", settings, changes };
  } catch {
    return { status: "unavailable" };
  }
}
