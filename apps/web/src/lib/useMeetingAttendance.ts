import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  attendanceByDepartment,
  unassignedMeetingDepartment,
  type MeetingAttendanceDetail,
  type MeetingAttendancePage,
} from "./meetings";
import { useRemotePages } from "./useRemotePages";

const mobileMeetingQuery = "(max-width: 700px)";

function subscribeToMobileMeeting(onChange: () => void) {
  const query = window.matchMedia?.(mobileMeetingQuery);
  query?.addEventListener?.("change", onChange);
  return () => query?.removeEventListener?.("change", onChange);
}

function isMobileMeeting() {
  return window.matchMedia?.(mobileMeetingQuery).matches ?? false;
}

export function useMeetingAttendance(
  path: string,
  data: MeetingAttendanceDetail,
  denied: boolean,
) {
  const [search, setSearch] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [presence, setPresence] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const mobile = useSyncExternalStore(
    subscribeToMobileMeeting,
    isMobileMeeting,
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setSearchQuery(search.trim()), 240);
    return () => window.clearTimeout(timer);
  }, [search]);

  const { meeting, attendanceDepartmentCounts } = data;
  const departmentOptions =
    meeting.groupKind === "DEPARTMENT" && meeting.departments
      ? [
          ...meeting.departments,
          ...(attendanceDepartmentCounts.unassigned?.total
            ? [unassignedMeetingDepartment]
            : []),
        ]
      : null;
  const selectedDepartment =
    mobile && departmentOptions && departmentOptions.length > 1
      ? departmentOptions.find((group) => group.id === departmentFilter)
      : undefined;
  const params = new URLSearchParams();
  if (searchQuery) params.set("q", searchQuery);
  if (presence) params.set("presence", presence);
  if (selectedDepartment) params.set("departmentId", selectedDepartment.id);
  const attendancePath = `${path}/attendees${params.size ? `?${params}` : ""}`;
  const remote = useRemotePages<MeetingAttendancePage>(
    denied ? null : attendancePath,
  );
  const visible = useMemo(
    () => [
      ...new Map(
        remote.pages.flatMap((page) =>
          page.items.map((item) => [item.id, item] as const),
        ),
      ).values(),
    ],
    [remote.pages],
  );

  return {
    remote,
    accessLost: denied || [401, 403, 404].includes(remote.errorStatus ?? 0),
    visible,
    departments: departmentOptions
      ? attendanceByDepartment(departmentOptions, visible)
      : null,
    departmentOptions,
    selectedDepartment,
    hasAttendanceFilter: Boolean(searchQuery || presence),
    search,
    setSearch,
    presence,
    setPresence,
    setDepartmentFilter,
  };
}
