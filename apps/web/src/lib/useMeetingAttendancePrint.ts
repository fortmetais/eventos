import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { synchronizeMeeting } from "./meeting-api";
import { attendanceByDepartment, type MeetingDetail } from "./meetings";

function printSheet({ meeting, attendees }: MeetingDetail) {
  const active = attendees.filter((person) => !person.excludedAt);
  const groups =
    meeting.groupKind === "DEPARTMENT" && meeting.departments
      ? attendanceByDepartment(meeting.departments, active)
      : [{ id: meeting.id, name: meeting.groupLabel, attendees: active }];
  return { meeting, groups };
}

export function useMeetingAttendancePrint(
  path: string,
  {
    busy,
    onStart,
    onFinish,
    onError,
  }: {
    busy: boolean;
    onStart: () => void;
    onFinish: () => void;
    onError: (error: unknown) => void;
  },
) {
  const [sheet, setSheet] = useState<ReturnType<typeof printSheet> | null>(
    null,
  );
  const activeRequest = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setSheet(null);
  }, []);

  useEffect(() => {
    const finish = () => setSheet(null);
    window.addEventListener("afterprint", finish);
    return () => {
      activeRequest.current?.abort();
      window.removeEventListener("afterprint", finish);
    };
  }, []);

  async function printAttendance() {
    if (busy || activeRequest.current) return;
    const request = new AbortController();
    activeRequest.current = request;
    onStart();
    try {
      // The unfiltered authorization check covers the full roster independently of open pages.
      const roster = await synchronizeMeeting<MeetingDetail>(path, {
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      flushSync(() => setSheet(printSheet(roster)));
      window.print();
    } catch (error) {
      if (request.signal.aborted) return;
      setSheet(null);
      onError(error);
    } finally {
      if (activeRequest.current === request && !request.signal.aborted) {
        activeRequest.current = null;
        onFinish();
      }
    }
  }

  return { sheet, printAttendance, cancel };
}
