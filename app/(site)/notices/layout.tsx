export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-pc-wide
      className="px-4 py-6 @3xl/app:px-6 desk:mx-auto desk:box-content desk:max-w-[720px] desk:px-10! desk:pt-10 desk:pb-16"
    >
      {children}
    </div>
  );
}
