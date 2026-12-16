"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { CashfreeCheckoutSource } from "@/lib/cashfree-core";
import type { AddressSuggestion } from "@/lib/geoapify-address";

const inputId = "cashfree-address1";
const errorId = `${inputId}-error`;
const listId = `${inputId}-suggestions`;
const optionId = (index: number) => `${listId}-${index}`;

type SearchResult = { query: string; suggestions: AddressSuggestion[]; failed?: boolean };

export function CheckoutAddressField({ enabled, disabled, source, value, error, onChange, onBlur, onSelect }: {
  enabled: boolean;
  disabled: boolean;
  source: CashfreeCheckoutSource;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  onSelect: (suggestion: AddressSuggestion) => void;
}) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const composing = useRef(false);
  const list = useRef<HTMLUListElement>(null);
  const searching = enabled && !disabled && query.length >= 4 && query === value.trim();
  const current = searching && result?.query === query ? result : null;
  const suggestions = current?.suggestions ?? [];
  const expanded = suggestions.length > 0;

  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/shipping/address-suggestions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query, source }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Address suggestions are unavailable.");
        const data = await response.json() as { suggestions: AddressSuggestion[] };
        if (!controller.signal.aborted) setResult({ query, suggestions: data.suggestions });
      } catch {
        if (!controller.signal.aborted) setResult({ query, suggestions: [], failed: true });
      }
    }, 320);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, searching, source]);

  useEffect(() => {
    if (expanded && activeIndex >= 0) {
      list.current?.children[activeIndex]?.scrollIntoView({ block: "nearest" });
    }
  }, [expanded, activeIndex]);

  function search(value: string) {
    const nextQuery = value.trim();
    if (nextQuery === query) return;
    setResult(null);
    setActiveIndex(-1);
    setQuery(nextQuery);
  }

  function select(suggestion: AddressSuggestion) {
    search("");
    onSelect(suggestion);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (composing.current || event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && searching) {
      event.preventDefault();
      search("");
    } else if (expanded && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setActiveIndex((index) => {
        if (event.key === "ArrowDown") return (index + 1) % suggestions.length;
        return index <= 0 ? suggestions.length - 1 : index - 1;
      });
    } else if (expanded && event.key === "Enter" && suggestions[activeIndex]) {
      event.preventDefault();
      select(suggestions[activeIndex]);
    }
  }

  return (
    <div className="cashfree-form-wide cashfree-address-field">
      <label htmlFor={inputId}>Address line 1</label>
      <div className="cashfree-address-control">
        <input
          id={inputId}
          name="address1"
          required
          autoComplete={enabled ? "off" : "address-line1"}
          maxLength={200}
          value={value}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          role={enabled ? "combobox" : undefined}
          aria-autocomplete={enabled ? "list" : undefined}
          aria-expanded={enabled ? expanded : undefined}
          aria-controls={expanded ? listId : undefined}
          aria-activedescendant={expanded && activeIndex >= 0 ? optionId(activeIndex) : undefined}
          onChange={(event) => {
            onChange(event.target.value);
            if (enabled && !composing.current) search(event.target.value);
          }}
          onBlur={() => {
            search("");
            onBlur();
          }}
          onCompositionStart={() => {
            composing.current = true;
            search("");
          }}
          onCompositionEnd={(event) => {
            composing.current = false;
            if (enabled) search(event.currentTarget.value);
          }}
          onKeyDown={handleKeyDown}
        />
        {expanded ? <ul ref={list} id={listId} className="cashfree-address-suggestions" role="listbox" aria-label="Address suggestions">
          {suggestions.map((suggestion, index) => <li
            key={suggestion.label}
            id={optionId(index)}
            role="option"
            aria-selected={index === activeIndex}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => select(suggestion)}
          >{suggestion.label}</li>)}
        </ul> : null}
      </div>
      {error ? <small className="cashfree-field-error" id={errorId}>{error}</small> : null}
      {enabled ? <>
        <small className="cashfree-address-status" aria-live="polite">
          {current?.failed ? "Suggestions are unavailable. Enter your address manually." : current && !expanded ? "No matches. Enter your address manually." : null}
          {expanded ? <span className="sr-only">{suggestions.length} address suggestions available.</span> : null}
        </small>
        <small className="cashfree-address-credit">
          Powered by <a href="https://www.geoapify.com/">Geoapify</a> · © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>
        </small>
      </> : null}
    </div>
  );
}
