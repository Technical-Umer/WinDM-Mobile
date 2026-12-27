// A file name in a dialog: the first 3 words, "…", then its extension; a tap shows the whole name (and a second tap
// the short one again). Owner, 2026-12-11: long YouTube titles took three lines at the top of every dialog; 2026-12-25:
// 3 words, not 5 ("I know what I downloaded").
import { useState, type CSSProperties } from "react";

/** `name` cut after `words` words (and at most `maxChars` characters), keeping its extension. The same name when
 *  it is already short. */
export function shortenName(name: string, words = 3, maxChars = 40): string {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 6 && !/\s/.test(name.slice(dot)) ? name.slice(dot) : "";
  const base = ext ? name.slice(0, dot) : name;
  let short = base.split(/\s+/).filter(Boolean).slice(0, words).join(" ");
  if (short.length > maxChars) short = short.slice(0, maxChars).trimEnd();
  if (short.length >= base.trim().length) return name;
  return `${short}…${ext}`;
}

const FULL: CSSProperties = { whiteSpace: "normal", overflow: "visible", textOverflow: "clip", overflowWrap: "anywhere", wordBreak: "break-word" };

export function TapName({ name, className, style, words = 3 }: { name: string; className?: string; style?: CSSProperties; words?: number }) {
  const [full, setFull] = useState(false);
  const short = shortenName(name, words);
  if (short === name) {
    return (
      <span className={className} style={style} title={name}>
        {name}
      </span>
    );
  }
  const toggle = () => setFull((f) => !f);
  return (
    <span
      className={className}
      style={{ ...style, cursor: "pointer", ...(full ? FULL : null) }}
      role="button"
      tabIndex={0}
      aria-expanded={full}
      aria-label={full ? name : `${short}, tap for the full name`}
      title={name}
      onClick={(e) => {
        e.stopPropagation();
        toggle();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle();
        }
      }}
    >
      {full ? name : short}
    </span>
  );
}
