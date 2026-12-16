const cardKeys = ["1", "2", "3", "4"];

export function ShopProductSkeleton() {
  return (
    <div role="status" data-shop-list-skeleton="">
      <p className="sr-only">상품 목록을 불러오고 있습니다.</p>
      <div
        aria-hidden="true"
        className="grid grid-cols-2 gap-3 desk:grid-cols-3 desk:gap-6 desk:min-[1280px]:grid-cols-4"
      >
        {cardKeys.map((key) => (
          <div
            key={key}
            className="min-w-0 overflow-hidden rounded-card border border-border bg-surface"
          >
            <div className="h-[170px] w-full bg-surface-muted" />
            <div className="space-y-2 p-3 @3xl/app:p-4">
              <div className="h-5 w-4/5 rounded-full bg-surface-muted" />
              <div className="h-5 w-2/5 rounded-full bg-surface-muted" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ShopDetailSkeleton() {
  return (
    <div
      role="status"
      className="space-y-7 desk:grid desk:grid-cols-12 desk:items-start desk:gap-x-10 desk:gap-y-5 desk:space-y-0!"
      data-shop-detail-skeleton=""
    >
      <p className="sr-only">상품을 불러오고 있습니다.</p>
      <div aria-hidden="true" className="h-11 desk:hidden" />
      <div
        aria-hidden="true"
        className="aspect-square w-full rounded-card bg-surface-muted desk:sticky desk:top-24 desk:col-span-5 desk:self-start"
      />
      <div
        aria-hidden="true"
        className="space-y-3 desk:col-span-7 desk:min-w-0"
      >
        <div className="h-8 w-4/5 rounded-full bg-surface-muted" />
        <div className="h-8 w-3/5 rounded-full bg-surface-muted" />
      </div>
    </div>
  );
}

export function ShopCartSkeleton() {
  return (
    <section
      role="status"
      data-pc-wide
      className="desk:-mx-6 desk:-my-6 desk:w-[calc(100%+3rem)]"
    >
      <div className="space-y-7 wrap-anywhere desk:mx-auto desk:box-content desk:max-w-[1200px] desk:space-y-5! desk:px-10 desk:pt-6 desk:pb-16">
        <h1 className="text-display font-extrabold desk:text-[32px] desk:leading-10">
          장바구니
        </h1>
        <p className="sr-only">장바구니를 확인하고 있습니다.</p>
        <div
          aria-hidden="true"
          data-shop-cart-skeleton=""
          className="space-y-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
        >
          <div className="aspect-square w-full rounded-card bg-surface-muted" />
          <div className="h-6 w-2/3 rounded-full bg-surface-muted" />
          <div className="h-6 w-2/5 rounded-full bg-surface-muted" />
        </div>
      </div>
    </section>
  );
}
