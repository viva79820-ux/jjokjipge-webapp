const steps = [
  "선생님과 메뉴, 시간 고르기",
  "무통장입금",
  "예약 시간에 매장 전화로 연락 받기",
];

export function ConsultSteps() {
  return (
    <section className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4 desk:gap-4 desk:p-6">
      <h2 className="text-body font-extrabold text-brand desk:font-bold desk:text-brand-deep">
        이렇게 진행돼요
      </h2>
      <ol className="flex list-none flex-col gap-2.5 p-0 desk:grid desk:grid-cols-3 desk:gap-4">
        {steps.map((step, index) => (
          <li
            key={step}
            className="flex items-center gap-2.5 desk:min-w-0 desk:gap-3 desk:rounded-card desk:bg-background desk:p-4"
          >
            <span className="flex size-6.5 shrink-0 items-center justify-center rounded-full bg-brand text-caption font-extrabold text-on-brand desk:size-8 desk:text-body">
              {index + 1}
            </span>
            <span className="text-label font-semibold desk:min-w-0 desk:text-base desk:leading-6">
              {step}
            </span>
          </li>
        ))}
      </ol>
      <p className="text-caption text-muted desk:text-label">
        회원가입 없이도 예약할 수 있어요. 예약 내역은 예약번호로 조회해요.
      </p>
    </section>
  );
}
