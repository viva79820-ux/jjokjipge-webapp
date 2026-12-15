import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );

const tableShell =
  "hidden w-full min-w-0 max-[1279px]:overflow-x-auto rounded-card border border-border bg-surface desk:block";
const tableWidth =
  "w-full min-w-[880px] border-collapse text-left min-[1280px]:min-w-0 min-[1280px]:table-fixed";
const filterBar =
  "desk:rounded-card desk:border desk:border-border desk:bg-surface desk:px-5 desk:py-4";

const lists = [
  {
    file: "components/admin/counselors/pages.tsx",
    start: "export async function CounselorAdminListPage",
    end: "export async function CounselorEditorPage",
    columns: ["사진", "이름", "분야", "소속", "상태", "상품"],
    href: "/admin/counselors/${counselor.id}?returnTo=",
    keep: ["상품 관리", "편집", "desk:hidden"],
    filter: true,
  },
  {
    file: "components/admin/stores/pages.tsx",
    start: "export async function StoreAdminListPage",
    end: "export async function StoreEditorPage",
    columns: ["이름", "주소", "공개", "정렬"],
    href: "/admin/stores/${store.id}?returnTo=",
    keep: ["편집", "desk:hidden"],
    filter: true,
  },
  {
    file: "components/classes/pages.tsx",
    start: "export async function ClassListPage",
    end: "function LectureCard",
    columns: ["제목", "분야", "진행", "공개", "순서", "소개"],
    href: "classEditUrl(row.id, filters.page, filters.status)",
    keep: ["desk:hidden"],
    filter: false,
  },
  {
    file: "components/classes/admin-filter.tsx",
    start: "export function ClassAdminFilter",
    end: "",
    columns: [],
    href: "",
    keep: ["필터 적용", "초기화"],
    filter: true,
    table: false,
  },
  {
    file: "components/contents/pages.tsx",
    start: "export async function AdminContentListPage",
    end: "",
    columns: ["제목", "채널", "공개", "순서"],
    href: "adminEditUrl(row.id, back)",
    keep: ["desk:hidden", "채널 확인 필요"],
    filter: false,
  },
  {
    file: "components/contents/admin-filter.tsx",
    start: "export function AdminContentFilter",
    end: "",
    columns: [],
    href: "",
    keep: ["필터 적용", "초기화"],
    filter: true,
    table: false,
  },
  {
    file: "components/products/pages.tsx",
    start: "export async function ProductListPage",
    end: "export async function ProductDetailPage",
    columns: ["이름", "가격", "판매", "한정", "공개", "정렬"],
    href: "productEditUrl(row.id, filters.page, filters.status)",
    keep: [
      '? "grid gap-3"',
      "grid grid-cols-2 gap-3 desk:grid-cols-3 desk:gap-6 desk:min-[1280px]:grid-cols-4",
    ],
    filter: false,
    hide: "card",
  },
  {
    file: "components/products/admin-filter.tsx",
    start: "export function ProductAdminFilter",
    end: "",
    columns: [],
    href: "",
    keep: ["필터 적용", "초기화"],
    filter: true,
    table: false,
  },
  {
    file: "components/notices/pages.tsx",
    start: "export async function NoticeListPage",
    end: "export async function NoticeBackLink",
    columns: ["제목", "고정", "팝업", "공개", "공개 시각"],
    href: "/admin/notices/${n.id}?returnTo=",
    keep: [
      "space-y-2 rounded-card border border-border bg-surface p-4",
      "desk:hidden",
    ],
    filter: true,
  },
  {
    file: "components/admin/reviews-page.tsx",
    start: "export async function AdminReviewsPage",
    end: "",
    columns: ["대상", "별점", "작성자", "내용", "작성일", "공개", "전환"],
    href: "",
    keep: ["ReviewVisibility", "desk:hidden", "ReviewCard"],
    filter: true,
  },
  {
    file: "app/admin/(panel)/saju-products/page.tsx",
    start: "async function Body",
    end: "",
    columns: ["이름", "상담사", "키", "판매가", "정가", "노출"],
    href: "/admin/saju-products/${row.id}",
    keep: ["desk:hidden", "등록된 상품이 없습니다."],
    filter: false,
  },
  {
    file: "app/admin/(panel)/lectures/page.tsx",
    start: "async function LectureModeration",
    end: "",
    columns: ["제목", "선생님", "분야", "공개", "비공개"],
    href: "/admin/lectures/${lecture.id}",
    keep: ["비공개로 바꾸기", "이미 비공개예요.", "차시 보기", "desk:hidden"],
    filter: false,
  },
  {
    file: "app/admin/(panel)/teachers/page.tsx",
    start: "async function TeachersPage",
    end: "function formatGranted",
    columns: ["이름", "이메일", "권한 부여", "회수"],
    href: "",
    keep: ["권한 회수", "선생님 권한 주기", "desk:hidden"],
    filter: true,
  },
];

function slice(source, start, end) {
  const from = source.indexOf(start);
  assert.ok(from >= 0, start);
  const to = end ? source.indexOf(end, from + start.length) : source.length;
  assert.ok(to > from, end || start);
  return source.slice(from, to);
}

test("desk 관리자 목록은 한 줄 필터 막대와 가로 스크롤 표이고 카드는 남긴다", () => {
  for (const list of lists) {
    const body = slice(read(list.file), list.start, list.end);
    if (list.table !== false) {
      assert.match(body, /data-admin-table/, list.file);
      assert.ok(body.includes(tableShell), list.file);
      assert.ok(body.includes(tableWidth), list.file);
      if (list.hide !== "card") assert.match(body, /desk:hidden/, list.file);
      for (const column of list.columns) {
        assert.ok(body.includes(`>${column}<`) || body.includes(column), list.file + column);
      }
    }
    if (list.filter) {
      assert.match(body, /data-admin-filter-bar/, list.file);
      assert.ok(body.includes(filterBar), list.file);
    }
    if (list.href) assert.ok(body.includes(list.href), list.file);
    for (const text of list.keep) assert.ok(body.includes(text), `${list.file} ${text}`);
  }
});

test("강의 목록에는 필터가 없고 손님 목록에는 관리자 표를 넣지 않는다", () => {
  assert.match(read("components/admin/review-visibility.tsx"), /숨김으로 전환/);
  assert.match(read("components/admin/review-visibility.tsx"), /공개로 전환/);
  const lectures = read("app/admin/(panel)/lectures/page.tsx");
  assert.equal(lectures.includes("data-admin-filter-bar"), false);
  const classes = read("components/classes/pages.tsx");
  const contents = read("components/contents/pages.tsx");
  const products = read("components/products/pages.tsx");
  const notices = read("components/notices/pages.tsx");
  assert.equal(
    slice(classes, "export async function PublicClassCatalog", "export async function ClassListPage").includes(
      "data-admin-table",
    ),
    false,
  );
  assert.equal(
    slice(contents, "export function ContentPageIntro", "export async function AdminContentListPage").includes(
      "data-admin-table",
    ),
    false,
  );
  assert.equal(
    slice(products, "export function ShopListHeading", "export async function ProductListPage").includes(
      "data-admin-table",
    ),
    false,
  );
  const productCard = slice(
    products,
    "function ProductCard",
    "export async function ProductListPage",
  );
  assert.ok(
    productCard.includes(
      "min-w-0 overflow-hidden rounded-card border border-border bg-surface",
    ),
  );
  assert.ok(
    productCard.includes(
      '"min-w-0 overflow-hidden rounded-card border border-border bg-surface desk:hidden"',
    ),
  );
  const noticeList = slice(
    notices,
    "export async function NoticeListPage",
    "export async function NoticeBackLink",
  );
  assert.ok(
    noticeList.includes(
      ': "space-y-2 rounded-card border border-border bg-surface p-4"',
    ),
  );
  assert.match(noticeList, /admin && result\.data\.length > 0/);
});
