import { api } from "./api";
import { notify } from "./ui/Toast";

/** Open a download's file (or, `reveal`, its folder) and say why when that fails (moved / deleted file, or on Android
 * no app that opens it; device test 2026-12-10: Open and Show in folder silently did nothing). */
export function openOrSay(id: string, reveal: boolean): Promise<void> {
  return api.open(id, reveal).then(
    () => {},
    (e) => {
      notify.error(reveal ? "Couldn't show the folder" : "Couldn't open the file", String(e));
      throw e;
    },
  );
}
