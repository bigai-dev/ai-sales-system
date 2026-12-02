"use client";
import { useLayoutEffect, useRef } from "react";
import type { CSSProperties } from "react";

/**
 * Text you edit in place, the way you would in a word processor: it looks
 * like part of the page, shows a soft highlight when you point at it, and
 * grows as you type.
 */
export default function EditableText({
  value,
  onChange,
  placeholder,
  ariaLabel,
  singleLine = false,
  className = "",
  style,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  ariaLabel: string;
  /** Headings and short labels: Enter does not add a new line. */
  singleLine?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  // Fit the box to its text, so there is never a scrollbar inside the page.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      aria-label={ariaLabel}
      placeholder={placeholder}
      onChange={(e) => onChange(singleLine ? e.target.value.replace(/\n/g, " ") : e.target.value)}
      onKeyDown={(e) => {
        if (singleLine && e.key === "Enter") e.preventDefault();
      }}
      className={`doc-edit ${className}`}
      style={style}
    />
  );
}
