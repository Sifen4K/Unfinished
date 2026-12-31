import type { PlatformIconKey } from "../types/game";

interface PlatformIconProps {
  iconKey: PlatformIconKey;
  size?: number;
}

export function PlatformIcon({ iconKey, size = 12 }: PlatformIconProps) {
  return (
    <span className={`plat-icon ${iconKey}`}>
      <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        {iconKey === "plat-steam" && (
          <>
            <circle
              cx="8"
              cy="8"
              r="6.7"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
            />
            <circle
              cx="10.3"
              cy="5.7"
              r="2.1"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
            />
            <circle cx="10.3" cy="5.7" r="0.9" fill="currentColor" />
            <circle
              cx="5.8"
              cy="10.2"
              r="1.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.15"
            />
            <circle cx="5.8" cy="10.2" r="0.65" fill="currentColor" />
            <path
              d="M1.6 8.5L4.5 9.7M6.9 9.1L8.9 7.1"
              stroke="currentColor"
              strokeWidth="1.35"
              strokeLinecap="round"
            />
          </>
        )}

        {iconKey === "plat-xbox" && (
          <>
            <circle
              cx="8"
              cy="8"
              r="6.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
            />
            <path
              d="M3.5 4.2C5.6 5.2 9.4 8.2 12.1 12.2M12.5 4.2C10.4 5.2 6.6 8.2 3.9 12.2"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.45"
              strokeLinecap="round"
            />
          </>
        )}

        {iconKey === "plat-epic" && (
          <>
            <path
              d="M3 1.9H13V10.5L8 14.2L3 10.5Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            <path
              d="M5.8 4.8H10.2M5.8 4.8V10H10.2M5.8 7.4H9.2"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.25"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}

        {iconKey === "plat-ubi" && (
          <path
            d="M4.1 12.7A6.1 6.1 0 1 1 13.7 7.6C13.5 11.1 10.4 13.3 7.3 12.7C4.8 12.2 3.8 9.6 4.9 7.4C5.8 5.6 8.2 5.3 9.7 6.5C10.9 7.4 10.7 9.2 9.4 9.9C8.3 10.5 7.1 9.9 7 8.9"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        )}

        {iconKey === "plat-ps" && (
          <>
            <path
              d="M6.3 2.1V13.6L8.2 14.2V4.8C8.2 4.3 8.6 4.1 9 4.3C9.6 4.5 9.8 5.1 9.8 6.1V9.3C11.4 10.1 12.6 9.2 12.6 7.3C12.6 5.1 11.7 3.9 9.5 3.1L6.3 2.1Z"
              fill="currentColor"
            />
            <path
              d="M5.6 10.4L2.1 11.6C1.2 11.9 1.1 12.7 2 13.1C2.9 13.4 4.1 13.4 5.2 13L5.6 12.8V11.5L4.1 12C3.6 12.2 3.2 12.1 3.3 11.9C3.4 11.7 3.8 11.5 4.3 11.3L5.6 10.9Z"
              fill="currentColor"
            />
            <path
              d="M9 11.3L12.3 10.2C13.2 9.9 14.5 10.1 14.7 10.8C14.9 11.4 14.2 12 13.1 12.3L9 13.7V12.4L11.9 11.4C12.4 11.2 12.6 11 12.2 10.9C11.9 10.8 11.4 10.9 10.9 11.1L9 11.7Z"
              fill="currentColor"
            />
          </>
        )}

        {iconKey === "plat-deck" && (
          <>
            <path
              d="M7.1 2.3A5.7 5.7 0 0 1 7.1 13.7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.05"
              strokeLinecap="round"
            />
            <circle cx="6.4" cy="8" r="3" fill="currentColor" />
          </>
        )}

        {iconKey === "plat-switch" && (
          <>
            <path
              d="M2.3 4.6C2.3 3.2 3.4 2.1 4.8 2.1H7.1V13.9H4.8C3.4 13.9 2.3 12.8 2.3 11.4Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.35"
              strokeLinejoin="round"
            />
            <circle cx="4.7" cy="5.7" r="1.15" fill="currentColor" />
            <path
              d="M9.1 1.9H11.2C12.7 1.9 13.9 3.1 13.9 4.6V11.4C13.9 12.9 12.7 14.1 11.2 14.1H9.1ZM11.4 8.2A1.3 1.3 0 1 0 11.4 10.8A1.3 1.3 0 1 0 11.4 8.2Z"
              fill="currentColor"
              fillRule="evenodd"
            />
          </>
        )}

        {iconKey === "plat-3ds" && (
          <>
            <rect
              x="2.2"
              y="1.7"
              width="11.6"
              height="5.4"
              rx="1.1"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            <rect
              x="4.1"
              y="3.1"
              width="7.8"
              height="2.6"
              rx="0.4"
              fill="currentColor"
              opacity="0.45"
            />
            <path d="M2.8 8H13.2" stroke="currentColor" strokeWidth="1.1" />
            <rect
              x="2.2"
              y="8.9"
              width="11.6"
              height="5.4"
              rx="1.1"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            <rect
              x="5"
              y="10.2"
              width="6"
              height="2.7"
              rx="0.4"
              fill="currentColor"
              opacity="0.65"
            />
            <circle cx="3.6" cy="11.5" r="0.6" fill="currentColor" />
            <circle cx="12.4" cy="11.5" r="0.6" fill="currentColor" />
          </>
        )}

        {iconKey === "plat-pc" && (
          <>
            <rect
              x="1.8"
              y="2.6"
              width="12.4"
              height="8.2"
              rx="1.3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.35"
            />
            <path
              d="M8 10.8V13.4M5.1 13.4H10.9"
              stroke="currentColor"
              strokeWidth="1.35"
              strokeLinecap="round"
            />
          </>
        )}
      </svg>
    </span>
  );
}

export function InfinityIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 12" aria-hidden="true">
      <path
        d="M5.2 9.2C3.3 9.2 1.8 7.8 1.8 6S3.3 2.8 5.2 2.8c1.5 0 2.6 1 3.8 3.2 1.2 2.2 2.3 3.2 3.8 3.2 1.9 0 3.4-1.4 3.4-3.2s-1.5-3.2-3.4-3.2c-1.5 0-2.6 1-3.8 3.2-1.2 2.2-2.3 3.2-3.8 3.2Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function EditIcon() {
  return (
    <svg width={13} height={13} viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M11.2 2.3a1.4 1.4 0 0 1 2 2l-7.5 7.5-3 .8.8-3 7.7-7.3Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9.6 3.9l2.5 2.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ChevronIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg
      width={12}
      height={12}
      viewBox="0 0 12 12"
      className={collapsed ? "chevron is-collapsed" : "chevron"}
      aria-hidden="true"
    >
      <path
        d="M3 4.5L6 7.5L9 4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function LockIcon({ unlocked }: { unlocked: boolean }) {
  return (
    <svg width={13} height={13} viewBox="0 0 16 16" aria-hidden="true">
      <rect
        x="3.2"
        y="7.2"
        width="9.6"
        height="6.4"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <path
        d={
          unlocked
            ? "M5.5 7.2V5a2.5 2.5 0 0 1 4.7-1.2"
            : "M5.5 7.2V5a2.5 2.5 0 0 1 5 0v2.2"
        }
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BrandMarkIcon() {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 20 20"
      className="brand-mark-svg"
      aria-hidden="true"
    >
      <rect
        x="2"
        y="12"
        width="3.8"
        height="6"
        rx="1.3"
        className="brand-bar is-muted"
      />
      <rect
        x="8.1"
        y="7.5"
        width="3.8"
        height="10.5"
        rx="1.3"
        className="brand-bar is-playing"
      />
      <rect
        x="14.2"
        y="2.5"
        width="3.8"
        height="15.5"
        rx="1.3"
        className="brand-bar is-done"
      />
    </svg>
  );
}

export function PlusIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden="true">
      <path
        d="M7 2.4v9.2M2.4 7h9.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function SearchIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <circle
        cx="7.1"
        cy="7.1"
        r="4.7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.45"
      />
      <path
        d="M10.7 10.7L13.8 13.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ResetIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M3.2 7.8A4.9 4.9 0 1 1 4.6 11.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
      />
      <path
        d="M3.1 4.5v3.4h3.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CloseIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden="true">
      <path
        d="M3.2 3.2L10.8 10.8M10.8 3.2L3.2 10.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
      />
    </svg>
  );
}
