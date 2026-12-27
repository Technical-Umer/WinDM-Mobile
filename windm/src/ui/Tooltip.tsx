// No tooltips on a phone (owner, 2026-12-24): there's no pointer to hover with, and a long press showed a bubble over
// the very button you pressed. A drop-in for Fluent's Tooltip that shows nothing, but still gives the wrapped control
// its name for screen readers (what `relationship="label"` did), unless it already has one.
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";

export function Tooltip({ content, relationship, children }: { content: ReactNode; relationship?: "label" | "description" | "inaccessible"; withArrow?: boolean; children: ReactElement }) {
  if (!isValidElement(children)) return children;
  const props = children.props as Record<string, unknown>;
  if (relationship === "label" && typeof content === "string" && !props["aria-label"]) {
    return cloneElement(children as ReactElement<Record<string, unknown>>, { "aria-label": content });
  }
  return children;
}
