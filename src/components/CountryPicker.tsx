"use client";

import { useId, useMemo, useRef, useState } from "react";
import type { Country } from "@/lib/countries";

interface Props {
  countries: Country[];
  // Each picked country is submitted as one form value with this name.
  name: string;
  inputId: string;
}

const MAX_SHOWN = 8;

// Search by name, two-letter code, or dialling code, and pick as many as needed.
export function CountryPicker({ countries, name, inputId }: Props) {
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const byCode = useMemo(() => new Map(countries.map((c) => [c.code, c])), [countries]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/[^\d]/g, "");
    const available = countries.filter((c) => !picked.includes(c.code));
    if (!q) return available.slice(0, MAX_SHOWN);
    const rank = (c: Country): number => {
      if (c.code.toLowerCase() === q) return 0;
      if (digits && c.dial === "+" + digits) return 1;
      if (c.name.toLowerCase().startsWith(q)) return 2;
      if (c.name.toLowerCase().includes(q)) return 3;
      if (digits && c.dial.startsWith("+" + digits)) return 4;
      return -1;
    };
    return available
      .map((c) => ({ c, r: rank(c) }))
      .filter((m) => m.r >= 0)
      .sort((a, b) => a.r - b.r)
      .slice(0, MAX_SHOWN)
      .map((m) => m.c);
  }, [countries, picked, query]);

  const add = (codes: string[]) => {
    setPicked((current) => [...current, ...codes.filter((code, i) => !current.includes(code) && codes.indexOf(code) === i)]);
    setQuery("");
    setActive(0);
  };
  const remove = (code: string) => setPicked((current) => current.filter((c) => c !== code));

  return (
    <div className="picker">
      <div className="pickerbox" onClick={() => inputRef.current?.focus()}>
        {picked.map((code) => (
          <span className="chip" key={code}>
            {byCode.get(code)?.name ?? code}
            <button type="button" aria-label={`Remove ${byCode.get(code)?.name ?? code}`} onClick={() => remove(code)}>
              ×
            </button>
            <input type="hidden" name={name} value={code} />
          </span>
        ))}
        <input
          id={inputId}
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open && matches.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && matches[active] ? `${listId}-${matches[active].code}` : undefined}
          autoComplete="off"
          placeholder={picked.length === 0 ? "Search countries: name, code, or +92" : "Add another"}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          // Delayed so a click on an option lands before the list closes.
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onPaste={(e) => {
            // A pasted list of codes, such as "PK, IN, BD", is added in one go.
            const parts = e.clipboardData.getData("text").toUpperCase().split(/[\s,;]+/).filter(Boolean);
            if (parts.length > 1 && parts.every((part) => byCode.has(part))) {
              e.preventDefault();
              add(parts);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((i) => Math.min(i + 1, matches.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter" && open && query.trim() && matches[active]) {
              // With something typed, Enter picks the highlighted country instead of submitting.
              e.preventDefault();
              add([matches[active].code]);
            } else if (e.key === "Backspace" && !query && picked.length > 0) {
              remove(picked[picked.length - 1]);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        />
      </div>
      {open && matches.length > 0 && (
        <ul className="pickerlist" id={listId} role="listbox">
          {matches.map((country, i) => (
            <li
              key={country.code}
              id={`${listId}-${country.code}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? "active" : ""}
              onMouseEnter={() => setActive(i)}
              // mousedown, not click, so the input keeps focus and the list stays open for the next pick.
              onMouseDown={(e) => {
                e.preventDefault();
                add([country.code]);
              }}
            >
              <span>{country.name}</span>
              <span className="muted">
                {country.code} · {country.dial}
              </span>
            </li>
          ))}
        </ul>
      )}
      {open && query.trim() && matches.length === 0 && <div className="pickerlist empty">No country matches “{query.trim()}”.</div>}
    </div>
  );
}
