// File icons: a Hugeicons icon per category (owner's pick, 2026-11-28). https://hugeicons.com (free, MIT)
import { Task } from "./api";
import { I } from "./icons";

export const kindIcon: Record<string, JSX.Element> = {
  video: <I.KindVideo />,
  music: <I.KindMusic />,
  documents: <I.KindDocument />,
  compressed: <I.KindArchive />,
  programs: <I.KindProgram />,
  images: <I.KindImage />,
  social: <I.KindSocial />,
  torrent: <I.KindTorrent />,
  other: <I.KindOther />,
};

export function FileIcon({ task, size = 20 }: { task: Task; size?: number }) {
  return <span style={{ fontSize: size, display: "flex", flexShrink: 0, color: "var(--v2-text2)" }}>{kindIcon[task.category] ?? kindIcon.other}</span>;
}

/** The icon for a file name that isn't a download yet (page grabber). */
export function NameIcon({ name, category, size = 20 }: { name: string; category: string; size?: number }) {
  return <FileIcon task={{ kind: "file", fileName: name, category, status: "queued", quality: null, path: "" } as unknown as Task} size={size} />;
}
