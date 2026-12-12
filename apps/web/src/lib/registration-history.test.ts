import { describe, expect, it } from "vitest";
import {
  historyActorFilter,
  historyActorName,
  historyChangeValue,
  historyEntryKey,
  registrationHistoryTimeline,
} from "./registration-history";
import type { Registration } from "./types";

describe("Semântica do histórico de inscrições", () => {
  it("distingue ausência conhecida de valor histórico desconhecido", () => {
    const department = { field: "department", label: "Departamento" };
    expect(historyChangeValue(department, null, "before")).toBe(
      "Sem departamento",
    );
    expect(
      historyChangeValue({ ...department, beforeKnown: false }, null, "before"),
    ).toBe("Não registrado");
    expect(
      historyChangeValue(
        { field: "camperTeam", label: "Equipe" },
        null,
        "after",
      ),
    ).toBe("Sem equipe");
    expect(
      historyChangeValue(
        { field: "presence", label: "Participação", beforeKnown: false },
        null,
        "before",
      ),
    ).toBe("Não registrado");
    expect(
      historyChangeValue(
        { field: "presence", label: "Participação" },
        null,
        "before",
      ),
    ).toBe("Não respondeu");
    expect(
      historyChangeValue(
        { field: "spirituality", label: "Espiritualidade" },
        false,
        "after",
      ),
    ).toBe("Não");
  });

  it("não trata responsável desconhecido como sistema e mantém fontes independentes", () => {
    expect(historyActorName("UNKNOWN", "Sistema")).toBe(
      "Responsável não registrado",
    );
    expect(historyActorName("PARTICIPANT_LINK", "Nome cadastrado")).toBe(
      "Participante pelo link",
    );
    expect(historyActorFilter("USER:account")).toEqual({
      actorKind: "USER",
      actorId: "account",
    });
    expect(historyActorFilter("SYSTEM")).toEqual({ actorKind: "SYSTEM" });
    expect(historyEntryKey({ id: "same", source: "PRESENCE" })).not.toBe(
      historyEntryKey({ id: "same", source: "STATUS" }),
    );
  });

  it("deduplica decisões STATUS recebidas e preserva registros legados sem mudança de situação", () => {
    const record: Pick<Registration, "history" | "corrections"> = {
      corrections: [
        {
          id: "known",
          source: "STATUS",
          kind: "DECISION_CHANGED",
          createdAt: "2026-12-12T15:00:00Z",
          actor: { id: null, name: null, email: null },
          reason: "Confirmada",
          changes: [],
        },
      ],
      history: [
        {
          id: "known",
          fromStatus: "APPROVED",
          toStatus: "CONFIRMED",
          createdAt: "2026-12-12T15:00:00Z",
          reason: "Confirmada",
        },
        {
          id: "old-photo",
          fromStatus: "APPROVED",
          toStatus: "APPROVED",
          createdAt: "2026-12-11T15:00:00Z",
          reason: "Foto atualizada anteriormente.",
        },
      ],
    };
    const timeline = registrationHistoryTimeline(record);
    expect(timeline.map((entry) => entry.id)).toEqual(["known", "old-photo"]);
    expect(timeline[1]).toMatchObject({
      kind: "DATA_CORRECTION",
      changes: [],
      actorKind: "UNKNOWN",
      reason: "Foto atualizada anteriormente.",
    });
  });
});
