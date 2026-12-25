"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { LOCALE_COOKIE, LOCALE_NATIVE_NAME, LOCALES, localeHref, stripLocalePrefix } from "@/i18n/locales";
import { useLocale } from "./locale-provider";

export function LanguageSwitcher() {
  const { locale, t } = useLocale();
  const pathname = usePathname() || "/";
  const path = stripLocalePrefix(pathname).path;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="lang-menu" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="lang-menu-button tap"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={t("nav.language")}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {LOCALE_NATIVE_NAME[locale]}
      </button>
      {open ? (
        <ul className="lang-menu-list" id={menuId} role="listbox" aria-label={t("nav.language")}>
          {LOCALES.map((item) => {
            const current = item === locale;
            return (
              <li key={item} role="option" aria-selected={current}>
                <a
                  href={localeHref(item, path)}
                  hrefLang={item}
                  lang={item}
                  className={current ? "lang-menu-option lang-menu-current" : "lang-menu-option"}
                  onClick={() => {
                    document.cookie = `${LOCALE_COOKIE}=${item}; path=/; max-age=31536000; samesite=lax`;
                  }}
                >
                  {LOCALE_NATIVE_NAME[item]}
                </a>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
