"use client";

const selectClass =
  "h-13 w-full min-w-0 cursor-pointer rounded-input border border-border bg-surface px-3.5 text-body text-foreground disabled:cursor-not-allowed disabled:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export function BirthSelect({
  name,
  label,
  value,
  options,
  disabled = false,
  onChange,
}: {
  name: string;
  label: string;
  value: string;
  options: number[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <select
      className={selectClass}
      name={name}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{label}</option>
      {options.map((option) => (
        <option key={option} value={String(option)}>
          {option}
        </option>
      ))}
    </select>
  );
}
