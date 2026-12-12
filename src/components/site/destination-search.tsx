"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Search, MapPin, LoaderCircle } from "lucide-react";
import {CountryFlag} from "./country-flag";
import type { SearchResult } from "@/lib/destinations/search";
export function DestinationSearch({
  compact = false,
  onSelect,
}: {
  compact?: boolean;
  onSelect?: () => void;
}) {
  const router = useRouter();
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<SearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [active, setActive] = useState(-1);
  useEffect(() => {
    if (query.trim().length < 2) {
      setItems([]);
      setLoading(false);
      setError("");
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setItems([]);
    setActive(-1);
    setError("");
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/v1/destinations?q=${encodeURIComponent(query)}`,
          { signal: controller.signal },
        );
        const data = await response.json();
        if (!response.ok) throw new Error();
        setItems(data.items);
      } catch (e) {
        if (!controller.signal.aborted)
          setError("Поиск временно недоступен. Откройте все страны.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  function select(item: SearchResult) {
    setOpen(false);
    onSelect?.();
    router.push(`/countries/${item.code.toLowerCase()}`);
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    if (!query.trim()) {
      onSelect?.();
      router.push("/countries");
      return;
    }
    setOpen(true);
    if (active >= 0 && items[active]) select(items[active]);
    else if (items.length === 1 && !loading) select(items[0]);
  }
  const visible = open && query.trim().length >= 2;
  return (
    <div
      ref={wrap}
      className={`destination-search ${compact ? "search-compact" : ""}`}
    >
      <form onSubmit={submit} role="search" className="destination-search-form">
        <Search size={21} aria-hidden="true" />
        <input
          aria-label="Введите страну или город"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={visible}
          aria-controls={`${id}-list`}
          aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
          autoComplete="off"
          placeholder="Введите страну или город"
          maxLength={80}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setOpen(false);
              return;
            }
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((i) => Math.min(i + 1, items.length - 1));
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            }
          }}
        />
        <button className="find-button" type="submit" aria-label="Найти eSIM" aria-busy={loading || undefined} disabled={loading}>
          {loading ? <LoaderCircle className="search-button-icon animate-spin" size={22} aria-hidden="true" /> : <Search className="search-button-icon" size={22} aria-hidden="true" />}<span className="search-button-full">Найти eSIM</span>
          <span className="search-button-short">Найти</span>
        </button>
      </form>
      {visible && (
        <div className="search-dropdown">
          <ul
            id={`${id}-list`}
            role="listbox"
            aria-label="Найденные направления"
          >
            {!loading &&
              items.map((item, i) => (
                <li
                  key={item.id}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === active}
                >
                  <button
                    type="button"
                    className={active === i ? "selected" : ""}
                    onPointerMove={() => setActive(i)}
                    onClick={() => select(item)}
                  >
                    <span className="search-flag"><CountryFlag code={item.code}/></span>
                    <span>
                      <b>{item.name}</b>
                      <small>
                        {item.kind === "city"
                          ? `${item.country} · город`
                          : "Страна"}
                        {!item.available ? " · пока нет тарифов" : ""}
                      </small>
                    </span>
                    <MapPin size={17} />
                  </button>
                </li>
              ))}
          </ul>
          {loading ? (
            <p className="search-status">
              <LoaderCircle size={17} className="animate-spin" />
              Ищем направление…
            </p>
          ) : error ? (
            <p className="search-status">{error}</p>
          ) : items.length === 0 ? (
            <p className="search-status">Ничего не найдено</p>
          ) : null}
          <div className="search-bottom">
            <span>{items.length > 1 ? "Выберите нужное направление" : ""}</span>
            <Link
              href="/countries"
              onClick={() => {
                setOpen(false);
                onSelect?.();
              }}
            >
              Все страны
            </Link>
          </div>
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {!loading && visible
          ? `${items.length} ${new Intl.PluralRules("ru").select(items.length)==="one"?"результат":new Intl.PluralRules("ru").select(items.length)==="few"?"результата":"результатов"}. ${items.length > 1 ? "Выберите вариант стрелками и нажмите Enter." : ""}`
          : ""}
      </span>
    </div>
  );
}
