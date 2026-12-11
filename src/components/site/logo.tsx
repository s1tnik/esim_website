import Link from "next/link";
export function Logo() {
  return (
    <Link href="/" className="leto-logo" aria-label="LETO eSIM — главная">
      <svg width="36" height="24" viewBox="0 0 52 28" fill="none" aria-hidden="true"><path fill="#FFD83D" d="M0 26a26 26 0 0 1 52 0H36a10 10 0 0 0-20 0Z" /></svg>
      <span>
        LETO<span className="logo-esim"> eSIM</span>
      </span>
    </Link>
  );
}
