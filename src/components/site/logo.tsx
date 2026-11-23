import Link from "next/link";
export function Logo() {
  return (
    <Link href="/" className="leto-logo" aria-label="LETO eSIM — главная">
      <svg
        width="36"
        height="30"
        viewBox="0 0 36 30"
        fill="none"
        aria-hidden="true"
      >
        <path d="M4 24a14 14 0 0 1 28 0H4Z" fill="currentColor" />
        <path
          d="M18 1v4M3 9l3 3M33 9l-3 3"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>
      <span>
        LETO<span className="logo-esim"> eSIM</span>
      </span>
    </Link>
  );
}
