import { BRAND } from "@/config/brand";
import { MARK_PATH } from "@/components/site/markPath";

/** The pigeon, one colour, readable at 16 px. */
export function Mark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
      <path fillRule="evenodd" fill="currentColor" d={MARK_PATH} />
    </svg>
  );
}

export function Wordmark({ size = 32 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <Mark size={size} />
      <span className="font-head font-bold leading-none tracking-[-0.01em]" style={{ fontSize: size * 0.8 }}>
        {BRAND.name}
      </span>
    </span>
  );
}
