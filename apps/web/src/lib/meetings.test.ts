import { describe, expect, it } from "vitest";
import { meetingDateFields, meetingStartsAt } from "./meetings";
describe("Horário das reuniões em Brasília", () => {
  it("converte data e horário sem depender do fuso do navegador", () => {
    expect(meetingStartsAt("2027-01-10", "14:00")).toBe(
      "2027-01-10T17:00:00.000Z",
    );
    expect(meetingDateFields("2027-01-11T01:30:00.000Z")).toEqual({
      date: "2027-01-10",
      time: "22:30",
    });
  });
  it("rejeita datas impossíveis e horários inválidos", () => {
    expect(meetingStartsAt("2027-02-30", "14:00")).toBeNull();
    expect(meetingStartsAt("2027-01-10", "25:00")).toBeNull();
    expect(meetingStartsAt("", "14:00")).toBeNull();
  });
});
