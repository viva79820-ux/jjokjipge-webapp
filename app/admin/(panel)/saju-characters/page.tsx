import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import {
  listSajuCharacters,
  sajuCharactersLoadError,
} from "@/lib/admin/saju-characters";
import {
  defaultSajuCharacterNames,
  sajuCharacterKeys,
} from "@/lib/ai-saju/character-names";
import { SajuCharacterEditor } from "./editor";

const title = "AI 상담사 이름";

export default function Page() {
  return (
    <Suspense fallback={<AdminPageSkeleton title={title} heading="display" />}>
      <Body />
    </Suspense>
  );
}

async function Body() {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const rows = await listSajuCharacters().catch(() => undefined);
  if (rows === null) return <AdminAccessDenied />;

  const byKey = new Map(rows?.map((row) => [row.key, row]));
  return (
    <div className="space-y-4 wrap-anywhere">
      <h1 className="text-display font-extrabold">{title}</h1>
      <p className="text-caption text-muted">
        이름은 앞뒤 공백 없이 1~30자로 입력해 주세요.
      </p>
      {rows ? (
        <ul className="grid gap-3">
          {sajuCharacterKeys.map((key) => {
            const row = byKey.get(key);
            return (
              <li
                key={key}
                className="space-y-2 rounded-card border border-border bg-surface p-3"
              >
                <h2 className="text-subtitle font-bold">
                  {row?.name ?? defaultSajuCharacterNames[key]}
                </h2>
                {row ? (
                  <SajuCharacterEditor character={row} />
                ) : (
                  <p className="text-caption text-error">
                    저장된 이름을 찾을 수 없습니다.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p role="alert" className="text-body text-error">
          {sajuCharactersLoadError} 새로고침해 주세요.
        </p>
      )}
    </div>
  );
}
