// v2 card toolbar row (Figma "Card toolbar"); the content area itself is App.tsx `main`.
import { makeStyles, mergeClasses } from "@fluentui/react-components";
import { useEffect, useState, type HTMLAttributes } from "react";
import { useIsMobile } from "../responsive";
import { c } from "../theme";

const hasMobileAttr = () =>
  typeof document !== "undefined" &&
  document.documentElement.hasAttribute("data-mobile") &&
  document.documentElement.getAttribute("data-mobile") !== "false";

/** True when viewport is mobile (< 768px) or root has `data-mobile` set (e.g. Android landscape). */
export function useMobile(platform?: string): boolean {
  const vpMobile = useIsMobile(platform);
  const [attrMobile, setAttrMobile] = useState(hasMobileAttr);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const sync = () => setAttrMobile(hasMobileAttr());
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mobile"] });
    return () => mo.disconnect();
  }, []);

  return vpMobile || attrMobile;
}

const useStyles = makeStyles({
  toolbar: { display: "flex", alignItems: "center", gap: "2px", minHeight: "40px", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", padding: "8px 12px 4px", flexShrink: 0, flexWrap: "wrap", rowGap: "6px" },
  toolbarMobile: { gap: "6px", rowGap: "8px" },
  sep: { width: "1px", height: "16px", backgroundColor: c.divider, margin: "0 4px", flexShrink: 0 },
  grow: { flex: 1, minWidth: 0 },
});

export function CardToolbar({ className, ...p }: HTMLAttributes<HTMLDivElement>) {
  const s = useStyles();
  const isMobile = useMobile();
  return <div {...p} className={mergeClasses(s.toolbar, isMobile && s.toolbarMobile, className)} />;
}
export const ToolbarSep = () => <span className={useStyles().sep} />;
export const Grow = () => <span className={useStyles().grow} />;
