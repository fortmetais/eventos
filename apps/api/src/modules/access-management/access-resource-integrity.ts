import type { AccessDatabase } from "../../core/access-policy.js";
import { assert } from "../../core/errors.js";

/** New access references survive revocation, so their resources remain historical. */
export async function assertNoAccessResourceReferences(
  db: AccessDatabase,
  kind: "DEPARTMENT" | "CAMPER_TEAM",
  resourceId: string,
) {
  // This guard is also used by legacy routes and installations without SQL 23.
  const [tables] = await db.$queryRaw<
    { grants: boolean; settings: boolean }[]
  >`SELECT to_regclass('organizacoes.concessoes_evento') IS NOT NULL AS grants,
      to_regclass('organizacoes.configuracoes_acesso_evento') IS NOT NULL AS settings`;
  const [grants, settings] = await Promise.all([
    tables?.grants
      ? db.eventAccessGrant.count({
          where:
            kind === "DEPARTMENT"
              ? { departmentId: resourceId }
              : { camperTeamId: resourceId },
        })
      : 0,
    kind === "DEPARTMENT" && tables?.settings
      ? db.eventAccessSettings.count({
          where: { angelsDepartmentId: resourceId },
        })
      : 0,
  ]);
  assert(
    !grants && !settings,
    409,
    kind === "DEPARTMENT"
      ? "Este departamento está vinculado à Gestão de acessos ou à configuração de ANJOS. Preserve o cadastro para manter o histórico ou revise a configuração de ANJOS antes de excluí-lo."
      : "Esta equipe possui vínculos de coordenação atuais ou históricos e não pode ser excluída. Preserve o cadastro para manter o histórico dos acessos.",
    kind === "DEPARTMENT"
      ? "DEPARTMENT_ACCESS_IN_USE"
      : "CAMPER_TEAM_ACCESS_IN_USE",
  );
}
