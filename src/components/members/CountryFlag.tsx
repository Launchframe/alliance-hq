import { countryFlagParts } from "@/lib/members/country-flag.shared";

type Props = {
  code: string | null | undefined;
  locale: string;
  className?: string;
  /** When true, the flag is visual-only and must not expose a second accessible name beside a labeled copy. */
  decorative?: boolean;
};

export function CountryFlag({ code, locale, className, decorative = false }: Props) {
  const parts = countryFlagParts(code, locale);
  if (!parts) return null;
  if (decorative) {
    return (
      <span
        aria-hidden
        className={className ?? "inline-block shrink-0 leading-none"}
      >
        {parts.emoji}
      </span>
    );
  }
  return (
    <span
      role="img"
      aria-label={parts.name}
      className={className ?? "inline-block shrink-0 leading-none"}
    >
      {parts.emoji}
    </span>
  );
}