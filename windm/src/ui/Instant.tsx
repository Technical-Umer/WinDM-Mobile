// Drop-downs, menus and small pop-ups open and close at once (owner, 2026-12-28: "remove the small appear animation
// from dropdowns"). Animate UI's pop-ups fade, grow and slide their rows in; its own switches turn that off: a 0 s
// transition for the pop-up, reduced motion for its rows, and a tempo of 1 % for the rest (the picked row's highlight
// faded in over 200 ms). The copied components stay as they are.
import { AnimateUIProvider } from "@animate-ui/react/provider";
import type { ReactNode } from "react";

/** For a pop-up's Content. */
export const INSTANT = { transition: { duration: 0 }, exitTransition: { duration: 0 } };

/** Around a pop-up's Content. */
export function Instant({ children }: { children: ReactNode }) {
  return <AnimateUIProvider reducedMotion="always" tempo={0.01}>{children}</AnimateUIProvider>;
}
