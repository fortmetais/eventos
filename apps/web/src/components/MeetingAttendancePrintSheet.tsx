import { createPortal } from "react-dom";
import { meetingDateTime, type MeetingSummary } from "../lib/meetings";
import "./MeetingAttendancePrintSheet.css";

interface AttendancePrintGroup {
  id: string;
  name: string;
  attendees: readonly { id: string; name: string }[];
}

export function MeetingAttendancePrintSheet({
  meeting,
  groups,
}: {
  meeting: Pick<MeetingSummary, "title" | "startsAt">;
  groups: readonly AttendancePrintGroup[];
}) {
  const groupsWithAttendees = groups.filter((group) => group.attendees.length);
  return createPortal(
    <article className="meeting-attendance-print-sheet">
      <header className="meeting-attendance-print-header">
        <h1>Lista de presença</h1>
        <p>{meeting.title}</p>
        <time dateTime={meeting.startsAt}>
          {meetingDateTime(meeting.startsAt)} (Brasília)
        </time>
      </header>
      {groupsWithAttendees.map(({ id, name, attendees }) => (
        <section key={id} className="meeting-attendance-print-department">
          <table aria-label={name}>
            <colgroup>
              <col />
              <col className="meeting-attendance-print-signature-column" />
            </colgroup>
            <thead>
              <tr>
                <th className="meeting-attendance-print-group" colSpan={2}>
                  {name}
                </th>
              </tr>
              <tr>
                <th scope="col">Nome</th>
                <th scope="col">Assinatura</th>
              </tr>
            </thead>
            <tbody>
              {attendees.map((attendee) => (
                <tr key={attendee.id}>
                  <td>{attendee.name}</td>
                  <td>
                    <span className="meeting-attendance-print-signature" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </article>,
    document.body,
  );
}
