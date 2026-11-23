"use client";
import { useEffect, useState } from "react";
import { Sun, Moon } from "lucide-react";
export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(
    () => setDark(document.documentElement.classList.contains("dark")),
    [],
  );
  function toggle() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    document.documentElement.style.colorScheme = next ? "dark" : "light";
    try {
      localStorage.setItem("leto-theme", next ? "dark" : "light");
    } catch {
      /* storage may be unavailable */
    }
  }
  return (
    <button
      className="theme-toggle"
      type="button"
      aria-label="Переключить тему"
      aria-pressed={dark}
      onClick={toggle}
    >
      <Sun size={15} />
      <span className={dark ? "theme-track is-dark" : "theme-track"}>
        <i />
      </span>
      <Moon size={14} />
    </button>
  );
}
