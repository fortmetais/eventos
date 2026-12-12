import { api, type ApiRequestOptions } from "./api";
import type { MeetingAttendanceDetail } from "./meetings";

/** Synchronize an open roster and return only the caller's authorized view. */
export function synchronizeMeeting<T = MeetingAttendanceDetail>(
  path: string,
  options: Pick<ApiRequestOptions, "signal"> = {},
) {
  const [pathname, query] = path.split("?", 2);
  return api<T>(`${pathname}/sync${query ? `?${query}` : ""}`, {
    ...options,
    method: "POST",
  });
}
