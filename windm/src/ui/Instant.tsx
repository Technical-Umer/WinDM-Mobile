// Drop-downs, menus and small pop-ups open and close at once (owner, 2026-12-28: "remove the small appear animation
// from dropdowns"). Animate UI's pop-ups fade, grow and slide their rows in; its own switches turn that off: a 0 s
// transition for the pop-up, reduced motion for its rows, and a tempo of 1 % for the rest (the picked row's highlight
// faded in over 200 ms). The copied components stay as they are.
import { AnimateUIProvider } from "@animate-ui/react/provider";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** For a pop-up's Content. */
export const INSTANT = { transition: { duration: 0 }, exitTransition: { duration: 0 } };

/** Around a pop-up's Content. */
export function Instant({ children }: { children: ReactNode }) {
  return <AnimateUIProvider reducedMotion="always" tempo={0.01}>{children}</AnimateUIProvider>;
}

/**
 * Open state for a drop-down that a finger's tap opens and closes. A tap on the button of an open list closes the list
 * on touching down; now that it's gone at once, the same tap's click reached the button and opened it again (owner,
 * 2026-12-28). A list that closed opens only from the next tap or key.
 */
export function useOncePerTap() {
  const [open, setOpen] = useState(false);
  const closedNow = useRef(false);
  useEffect(() => {
    const next = () => (closedNow.current = false);
    window.addEventListener("pointerdown", next, true);
    window.addEventListener("keydown", next, true);
    return () => {
      window.removeEventListener("pointerdown", next, true);
      window.removeEventListener("keydown", next, true);
    };
  }, []);
  const onOpenChange = (o: boolean) => {
    if (o && closedNow.current) return;
    if (!o) closedNow.current = true;
    setOpen(o);
  };
  return { open, onOpenChange };
}
