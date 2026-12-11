"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Search, UserRound, Menu, ChevronDown, Headphones } from "lucide-react";
import { Logo } from "./logo";
import { DestinationSearch } from "./destination-search";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { SupportButton } from "./support";
const how = [
  ["Что такое eSIM?", "/help/faq#what-is-esim"],
  ["Проверить совместимость", "/help/compatibility"],
  ["Как установить eSIM", "/help/installation"],
  ["Когда активируется тариф", "/help/faq#activation"],
];
const help = [
  ["Вопросы и ответы", "/help/faq"],
  ["Проблемы с подключением", "/help/faq#connection"],
  ["Найти купленную eSIM", "/login"],
];
export function Header() {
  const [search, setSearch] = useState(false),
    [menu, setMenu] = useState(false);
  useEffect(() => {
    function close(e: PointerEvent) {
      document
        .querySelectorAll<HTMLDetailsElement>("header details[open]")
        .forEach((d) => {
          if (!d.contains(e.target as Node)) d.open = false;
        });
    }
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  return (
    <>
      <header className="site-header">
        <div className="shell header-inner">
          <Logo />
          <nav className="desktop-nav" aria-label="Основная навигация">
            <details><summary>Страны и тарифы <ChevronDown size={14} /></summary><div className="nav-dropdown" onClick={e => { const parent = e.currentTarget.closest('details'); if (parent) parent.open = false; }}><Link href="/#catalog">Популярные направления</Link><Link href="/countries">Все страны</Link></div></details>
            <details>
              <summary>
                Как это работает <ChevronDown size={14} />
              </summary>
              <div
                className="nav-dropdown"
                onClick={(e) => {
                  const details = e.currentTarget.closest("details");
                  if (details) details.open = false;
                }}
              >
                {how.map(([label, href]) => (
                  <Link key={href} href={href}>
                    {label}
                  </Link>
                ))}
              </div>
            </details>
            <details>
              <summary>
                Помощь <ChevronDown size={14} />
              </summary>
              <div
                className="nav-dropdown"
                onClick={(e) => {
                  const details = e.currentTarget.closest("details");
                  if (details) details.open = false;
                }}
              >
                {help.map(([label, href]) => (
                  <Link key={href} href={href}>
                    {label}
                  </Link>
                ))}
                <SupportButton>Связаться с поддержкой</SupportButton>
              </div>
            </details>
          </nav>
          <div className="header-actions">
            <button
              className="header-icon"
              aria-label="Поиск направлений"
              onClick={() => setSearch(true)}
            >
              <Search size={19} />
            </button>
            <SupportButton className="header-icon header-telegram"><span className="sr-only">Чат поддержки</span><Headphones size={20} /></SupportButton>
            <Link href="/countries" className="choose-link">
              Выбрать тариф
            </Link>
            <Link href="/account" className="login-link">
              <UserRound size={17} />
              <span>Войти</span>
            </Link>
            <button
              className="header-icon mobile-menu-button"
              aria-label="Открыть меню"
              onClick={() => setMenu(true)}
            >
              <Menu size={22} />
            </button>
          </div>
        </div>
      </header>
      <Dialog open={search} onOpenChange={setSearch}>
        <DialogContent className="overflow-visible sm:max-w-xl">
          <DialogTitle>Куда отправляетесь?</DialogTitle>
          <DialogDescription>
            Найдите страну или город для вашей поездки.
          </DialogDescription>
          <DestinationSearch compact onSelect={() => setSearch(false)} />
        </DialogContent>
      </Dialog>
      <Dialog open={menu} onOpenChange={setMenu}>
        <DialogContent>
          <DialogTitle>LETO eSIM</DialogTitle>
          <DialogDescription>Всё для вашей поездки</DialogDescription>
          <nav className="mobile-nav" aria-label="Мобильная навигация">
            <a href="/countries">
              Страны и тарифы
            </a>
            <a href="/account">Войти в личный кабинет</a>
            {[...how, ...help].map(([label, href]) => (
              <a href={href} key={`${label}-${href}`}>{label}</a>
            ))}
            <div onClick={() => setMenu(false)}>
              <SupportButton className="nav-support">
                Связаться с поддержкой
              </SupportButton>
            </div>
          </nav>
        </DialogContent>
      </Dialog>
    </>
  );
}
