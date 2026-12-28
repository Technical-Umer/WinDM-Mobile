import { useEffect, useState } from "react";
import { makeStyles, mergeClasses, tokens } from "@fluentui/react-components";
import { I } from "./icons";
import { c } from "./theme";
import { DialogRoot, DialogShell } from "./ui/Dialog";
import { Button } from "./ui/Button";
import { setSound, soundOn } from "./sound";
import type { Section } from "./sidebar";
import { api, type Settings } from "./api";

const useStyles = makeStyles({
  nav: {
    display: "flex",
    alignItems: "stretch",
    width: "100%",
    boxSizing: "border-box",
    paddingInline: "6px",
    paddingBottom: "env(safe-area-inset-bottom, 0px)",
    backgroundColor: "var(--v2-frost)",
    backdropFilter: "blur(30px)",
    borderTop: `1px solid ${c.divider}`,
    flexShrink: 0,
    zIndex: 15,
  },
  tab: {
    flex: 1,
    minHeight: "56px",
    padding: "6px 4px",
    border: "none",
    backgroundColor: "transparent",
    color: c.text2,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "3px",
    cursor: "pointer",
    fontFamily: "inherit",
    position: "relative",
    WebkitTapHighlightColor: "transparent",
    // With bigger text a phone's page is narrow (288 px at 360 × Larger): less space beside the names, so More isn't
    // cut off.
    "@media (max-width: 340px)": { paddingInline: "1px" },
  },
  tabActive: {
    color: c.text,
  },
  iconWrap: {
    position: "relative",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "48px",
    height: "28px",
    borderRadius: "14px",
    transitionProperty: "background-color",
    transitionDuration: "150ms",
  },
  iconWrapActive: {
    backgroundColor: "color-mix(in srgb, var(--windm-accent) 16%, transparent)",
    color: tokens.colorBrandForeground1,
  },
  label: {
    fontSize: "11px",
    lineHeight: "14px",
    fontWeight: 500,
    whiteSpace: "nowrap",
  },
  labelActive: {
    fontWeight: 600,
  },
  badge: {
    position: "absolute",
    top: "-2px",
    right: "4px",
    minWidth: "16px",
    height: "16px",
    padding: "0 4px",
    borderRadius: "999px",
    backgroundColor: "var(--windm-critical)",
    color: "var(--windm-accent-text)",
    fontSize: "10px",
    lineHeight: "16px",
    fontWeight: 700,
    textAlign: "center",
    boxSizing: "border-box",
    fontVariantNumeric: "tabular-nums",
  },
  sheetHead: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: "4px",
  },
  sheetTitle: {
    fontSize: "16px",
    lineHeight: "22px",
    fontWeight: tokens.fontWeightSemibold,
    color: c.text,
  },
  sheetList: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  },
  sheetItem: {
    width: "100%",
    minHeight: "48px",
    padding: "8px 12px",
    borderRadius: "10px",
    border: "none",
    backgroundColor: "transparent",
    color: c.text,
    display: "flex",
    alignItems: "center",
    gap: "12px",
    fontSize: "14px",
    lineHeight: "20px",
    fontWeight: 500,
    fontFamily: "inherit",
    cursor: "pointer",
    textAlign: "left",
    ":hover": { backgroundColor: c.hover },
  },
  sheetItemActive: {
    backgroundColor: "color-mix(in srgb, var(--windm-accent) 14%, transparent)",
  },
  sheetItemLabel: {
    flex: 1,
    minWidth: 0,
  },
  pill: {
    minWidth: "22px",
    height: "22px",
    padding: "0 7px",
    borderRadius: "999px",
    backgroundColor: c.hover,
    color: c.text2,
    fontSize: "12px",
    lineHeight: "22px",
    fontWeight: 600,
    fontVariantNumeric: "tabular-nums",
    textAlign: "center",
  },
  pillCritical: {
    backgroundColor: "color-mix(in srgb, var(--windm-critical) 20%, transparent)",
    color: c.critical,
  },
  divider: {
    height: "1px",
    backgroundColor: c.divider,
    marginBlock: "4px",
  },
  toggleRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    minHeight: "48px",
    padding: "6px 12px",
  },
  toggleLabel: {
    fontSize: "14px",
    lineHeight: "20px",
    fontWeight: 500,
    color: c.text,
  },
  seg: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    padding: "3px",
    borderRadius: "10px",
    backgroundColor: c.field,
  },
  segBtn: {
    minHeight: "36px",
    minWidth: "56px",
    padding: "0 10px",
    borderRadius: "8px",
    border: "none",
    backgroundColor: "transparent",
    color: c.text2,
    fontSize: "12px",
    fontWeight: 500,
    fontFamily: "inherit",
    cursor: "pointer",
  },
  segBtnOn: {
    backgroundColor: c.segmentOn,
    color: c.text,
    fontWeight: 600,
  },
});

export function BottomNav({
  section,
  showErrors,
  popupOpen,
  moreOpen: controlledMoreOpen,
  onMoreOpenChange,
  errorCount,
  theme,
  onSection,
  onErrors,
  onSettings,
  onTheme,
}: {
  section: Section;
  showErrors: boolean;
  popupOpen: boolean;
  moreOpen?: boolean;
  onMoreOpenChange?: (open: boolean) => void;
  errorCount: number;
  theme: Settings["theme"];
  onSection: (s: Section) => void;
  onErrors: () => void;
  onSettings: () => void;
  onTheme: (t: Settings["theme"]) => void;
}) {
  const s = useStyles();
  const [internalMoreOpen, setInternalMoreOpen] = useState(false);
  const moreOpen = controlledMoreOpen ?? internalMoreOpen;
  const setMoreOpen = (open: boolean) => {
    if (controlledMoreOpen === undefined) setInternalMoreOpen(open);
    onMoreOpenChange?.(open);
  };
  const [sound, setSoundState] = useState(soundOn);

  useEffect(() => {
    const sync = () => setSoundState(soundOn());
    window.addEventListener("storage", sync);
    window.addEventListener("windm-sound", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("windm-sound", sync);
    };
  }, []);

  const moreActive = moreOpen || showErrors || popupOpen;
  const activeTab = moreActive ? "more" : section === "downloader" ? "downloads" : section === "torrents" ? "torrents" : "site";

  const tabs: { id: "downloads" | "torrents" | "site" | "browser" | "more"; label: string; icon: JSX.Element; badge?: number; onClick: () => void }[] = [
    {
      id: "downloads",
      label: "Downloads",
      icon: <I.Download size={20} />,
      onClick: () => {
        setMoreOpen(false);
        onSection("downloader");
      },
    },
    {
      id: "torrents",
      label: "Torrents",
      icon: <I.Magnet size={20} />,
      onClick: () => {
        setMoreOpen(false);
        onSection("torrents");
      },
    },
    {
      id: "site",
      label: "Grabber",
      icon: <I.Globe size={20} />,
      onClick: () => {
        setMoreOpen(false);
        onSection("site");
      },
    },
    // WinDM's own browser (its own screen, BrowserActivity): in the bar, not under More (owner, 2026-12-27).
    {
      id: "browser",
      label: "Browser",
      icon: <I.Browser size={20} />,
      onClick: () => {
        setMoreOpen(false);
        api.openBrowser().catch(() => {});
      },
    },
    {
      id: "more",
      label: "More",
      icon: <I.More size={20} />,
      badge: errorCount > 0 ? errorCount : undefined,
      onClick: () => setMoreOpen(true),
    },
  ];

  const themeOptions: { id: "dark" | "light" | "system"; label: string }[] = [
    { id: "dark", label: "Dark" },
    { id: "light", label: "Light" },
    { id: "system", label: "System" },
  ];

  return (
    <>
      <nav className={s.nav} data-testid="mobile-bottom-nav" role="navigation" aria-label="Primary navigation">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-mobile-touch=""
              className={mergeClasses(s.tab, active && s.tabActive)}
              // Never narrower than its name, whatever the phone's font: equal tabs, unless a name needs more ("Downloads"
              // was cut at Large text, page 342 px). Here, not in the class: global.css's 40 px for touch parts wins there.
              style={{ minWidth: "max-content" }}
              aria-current={active ? "page" : undefined}
              onClick={tab.onClick}
              data-tour={tab.id === "more" ? "more" : "tab"}
              data-cuelume-select=""
              data-cuelume-emphasis="subtle"
            >
              <span className={mergeClasses(s.iconWrap, active && s.iconWrapActive)}>
                {tab.icon}
                {tab.badge !== undefined && <span className={s.badge}>{tab.badge > 99 ? "99+" : tab.badge}</span>}
              </span>
              <span className={mergeClasses(s.label, active && s.labelActive)}>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <DialogRoot open={moreOpen} onOpenChange={(o) => !o && setMoreOpen(false)}>
        <DialogShell
          aria-label="More navigation and quick settings"
          showCloseButton={false}
          className="gap-2 p-4 sm:max-w-none"
          style={{
            top: "auto",
            bottom: "max(12px, env(safe-area-inset-bottom, 12px))",
            translate: "-50% 0",
            width: "calc(100vw - 16px)",
            maxWidth: "480px",
            maxHeight: "calc(100dvh - 24px)",
            overflowY: "auto",
            borderRadius: "16px",
          }}
        >
          <div className={s.sheetHead}>
            <span className={s.sheetTitle}>More</span>
            <Button look="icon" label="Close" icon={<I.Close size={18} />} onClick={() => setMoreOpen(false)} style={{ minWidth: 40, minHeight: 40 }} />
          </div>
          <div className={s.sheetList}>
            <button
              type="button"
              data-mobile-touch=""
              className={mergeClasses(s.sheetItem, showErrors && s.sheetItemActive)}
              onClick={() => {
                setMoreOpen(false);
                onErrors();
              }}
            >
              <I.Failed size={18} />
              <span className={s.sheetItemLabel}>Error log</span>
              {errorCount > 0 && <span className={mergeClasses(s.pill, s.pillCritical)}>{errorCount}</span>}
            </button>
            <button
              type="button"
              data-mobile-touch=""
              className={s.sheetItem}
              onClick={() => {
                setMoreOpen(false);
                onSettings();
              }}
            >
              <I.Settings size={18} />
              <span className={s.sheetItemLabel}>Settings</span>
            </button>
          </div>

          <div className={s.divider} role="separator" />

          <div className={s.toggleRow}>
            <span className={s.toggleLabel}>Theme</span>
            <div className={s.seg} role="group" aria-label="Theme">
              {themeOptions.map((opt) => {
                const on = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-mobile-touch=""
                    className={mergeClasses(s.segBtn, on && s.segBtnOn)}
                    aria-pressed={on}
                    onClick={() => onTheme(opt.id)}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className={s.toggleRow}>
            <span className={s.toggleLabel}>Sound</span>
            <div className={s.seg} role="group" aria-label="Sound">
              <button
                type="button"
                data-mobile-touch=""
                className={mergeClasses(s.segBtn, sound && s.segBtnOn)}
                aria-pressed={sound}
                onClick={() => {
                  setSound(true);
                  setSoundState(true);
                }}
              >
                On
              </button>
              <button
                type="button"
                data-mobile-touch=""
                className={mergeClasses(s.segBtn, !sound && s.segBtnOn)}
                aria-pressed={!sound}
                onClick={() => {
                  setSound(false);
                  setSoundState(false);
                }}
              >
                Off
              </button>
            </div>
          </div>
        </DialogShell>
      </DialogRoot>
    </>
  );
}
