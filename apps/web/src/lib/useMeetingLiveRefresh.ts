import { useEffect, useRef, useState } from "react";
import { ApiError } from "./api";
import { synchronizeMeeting } from "./meeting-api";
import type { MeetingAttendanceDetail } from "./meetings";

/** Refresh the visible call without replacing unsaved edits or overlapping a write. */
export function useMeetingLiveRefresh(
  path: string,
  options: {
    paused: boolean;
    onRefresh: (data: MeetingAttendanceDetail) => void;
    onAccessLost: (error: ApiError) => void;
  },
) {
  const latest = useRef(options);
  latest.current = options;
  const request = useRef<AbortController | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (options.paused) {
      request.current?.abort();
      request.current = null;
    }
  }, [options.paused]);

  useEffect(() => {
    async function refresh() {
      if (document.hidden) {
        request.current?.abort();
        request.current = null;
        return;
      }
      if (latest.current.paused || request.current) return;
      const controller = new AbortController();
      request.current = controller;
      try {
        const data = await synchronizeMeeting(`${path}?attendance=summary`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted || latest.current.paused) return;
        setError("");
        latest.current.onRefresh(data);
      } catch (cause) {
        if (controller.signal.aborted || latest.current.paused) return;
        if (cause instanceof ApiError && [401, 403, 404].includes(cause.status))
          latest.current.onAccessLost(cause);
        else
          setError(
            "Não foi possível atualizar a lista de presença. Tentaremos novamente automaticamente.",
          );
      } finally {
        if (request.current === controller) request.current = null;
      }
    }
    const onReturn = () => void refresh();
    const timer = window.setInterval(onReturn, 30_000);
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
      request.current?.abort();
      request.current = null;
    };
  }, [path]);
  return error;
}
