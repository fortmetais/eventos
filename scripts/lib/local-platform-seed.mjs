export const localAdminPassword = "TesteLocal#2026";
export const localId = (number) => `20000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const days = (number) => { const day = new Date(); day.setUTCHours(0, 0, 0, 0); day.setUTCDate(day.getUTCDate() + number); return day; };
export async function seedLocalPlatformAdmin(db) {
  const actors = [
    { key: "admin", id: localId(1), email: "admin@plataforma.test", name: "Administrador de teste", platformAdmin: true },
    { key: "admin2", id: localId(2), email: "admin2@plataforma.test", name: "Segundo administrador", platformAdmin: true },
    { key: "organizador", id: localId(3), email: "organizador@comunidade.test", name: "Organizador de teste" },
    { key: "secretaria", id: localId(4), email: "secretaria@comunidade.test", name: "Secretaria de teste" },
    { key: "saude", id: localId(5), email: "saude@comunidade.test", name: "Saúde de teste" },
    { key: "geral", id: localId(6), email: "geral@comunidade.test", name: "Coordenação geral de teste" },
    { key: "departamento", id: localId(7), email: "departamento@comunidade.test", name: "Coordenação de departamento" },
    { key: "equipe", id: localId(8), email: "equipe@comunidade.test", name: "Coordenação de equipe" },
    { key: "participante", id: localId(9), email: "participante@comunidade.test", name: "Participante de teste" },
    { key: "multivinculo", id: localId(10), email: "multivinculo@comunidade.test", name: "Pessoa com dois vínculos" },
    { key: "bloqueado", id: localId(11), email: "bloqueado@plataforma.test", name: "Conta bloqueada de exemplo", blocked: true },
  ];
  for (const actor of actors) await db.account.create({ data: { id: actor.id, email: actor.email, platformAdmin: Boolean(actor.platformAdmin), profile: { fullName: actor.name, name: actor.name, phone: "44999990000", city: "Loanda" }, ...(actor.blocked ? { blockedAt: new Date(), blockedReason: "Conta fictícia para testar desbloqueio." } : {}) } });
  for (let index = 0; index < 57; index++) await db.account.create({ data: { id: localId(50 + index), email: `pessoa${index + 1}@comunidade.test`, profile: { name: `Pessoa fictícia ${String(index + 1).padStart(2, "0")}` } } });
  const organizations = [];
  const definitions = [
    { id: localId(201), name: "Comunidade Esperança · teste", slug: "comunidade-esperanca-local", city: "Loanda", active: true },
    { id: localId(202), name: "Paróquia São Lucas · teste", slug: "sao-lucas-local", city: "Paranavaí", active: true },
    { id: localId(203), name: "Comunidade suspensa · teste", slug: "comunidade-suspensa-local", city: "Loanda", active: false },
  ];
  for (const item of definitions) {
    const { slug, ...data } = item;
    await db.organization.create({ data: { ...data, kind: "PARISH", state: "PR", contact: "organizacao@comunidade.test" } });
    await db.organizationAddress.create({ data: { slug, organizationId: item.id, current: true } });
    organizations.push(item);
  }
  for (const [actor, org, role] of [[actors[2], organizations[0], "ORGANIZER"], [actors[3], organizations[0], "SECRETARY"], [actors[4], organizations[0], "HEALTH"], [actors[9], organizations[0], "SECRETARY"], [actors[9], organizations[1], "ORGANIZER"]]) await db.membership.create({ data: { organizationId: org.id, accountId: actor.id, role, active: true } });
  const events = [], campaigns = [];
  for (let orgIndex = 0; orgIndex < 2; orgIndex++) {
    const organization = organizations[orgIndex];
    const type = await db.eventType.create({ data: { organizationId: organization.id, name: "Acampamento comunitário" } });
    const stages = [{ status: "PUBLISHED", name: "Acampamento da comunidade", start: -2, end: 3 }, { status: "PUBLISHED", name: "Próximo encontro", start: 45, end: 49 }, { status: "COMPLETED", name: "Encontro anterior", start: -40, end: -36 }, { status: "DRAFT", name: "Encontro em preparação", start: 80, end: 84 }];
    for (let eventIndex = 0; eventIndex < stages.length; eventIndex++) {
      const stage = stages[eventIndex];
      const event = await db.event.create({ data: { id: localId(300 + orgIndex * 10 + eventIndex), organizationId: organization.id, typeId: type.id, name: stage.name, slug: `${organization.slug}-${eventIndex + 1}`, description: "Evento fictício para testes locais da Administração. Nenhuma inscrição real.", location: "Local de demonstração", city: organization.city, startsAt: days(stage.start), endsAt: days(stage.end), status: stage.status } });
      events.push(event);
      for (const kind of ["VOLUNTEER", "CAMPER"]) {
        const campaign = await db.campaign.create({ data: { eventId: event.id, kind, opensAt: days(-60), closesAt: days(90), capacity: 200, allowWaitlist: true } });
        const form = await db.formVersion.create({ data: { campaignId: campaign.id, version: 1, config: { fields: [], questions: [], terms: "Termo fictício da demonstração local." }, publishedAt: new Date() } });
        campaigns.push({ ...campaign, formVersionId: form.id });
      }
    }
  }
  const first = events[0];
  const department = await db.team.create({ data: { eventId: first.id, name: "SECRETARIA", capacity: 100 } });
  const angels = await db.team.create({ data: { eventId: first.id, name: "ANJOS", capacity: 100 } });
  await db.eventAccessSettings.create({ data: { eventId: first.id, angelsDepartmentId: angels.id, revision: 0, updatedBy: actors[0].id } });
  const campers = campaigns.find((campaign) => campaign.eventId === first.id && campaign.kind === "CAMPER");
  const camperTeam = await db.camperTeam.create({ data: { campaignId: campers.id, name: "Equipe Verde", capacity: 100 } });
  const statuses = ["RECEIVED", "REVIEW", "APPROVED", "CONFIRMED", "WAITLIST", "REJECTED", "CANCELLED"];
  const byActor = new Map();
  for (let index = 0; index < 78; index++) {
    const campaign = index < 5 ? campaigns.find((item) => item.eventId === first.id && item.kind === (index === 3 ? "CAMPER" : "VOLUNTEER")) : campaigns[index % campaigns.length];
    const event = events.find((item) => item.id === campaign.eventId);
    const actor = actors[[5, 6, 7, 8, 9][index]];
    const person = await db.person.create({ data: { organizationId: event.organizationId, name: actor?.name ?? `Inscrito fictício ${String(index + 1).padStart(2, "0")}`, birthDate: new Date("2000-03-12"), phone: "44999990000", email: actor?.email ?? `inscrito${index + 1}@comunidade.test` } });
    const registration = await db.registration.create({ data: { protocol: `LOCAL-ADMIN-${String(index + 1).padStart(4, "0")}`, origin: "IMPORT", personId: person.id, campaignId: campaign.id, formVersionId: campaign.formVersionId, accountId: actor?.id, status: index < 5 ? "CONFIRMED" : statuses[index % statuses.length], snapshot: { fullName: person.name, contactEmail: person.email, phone: person.phone, birthDate: "2000-03-12" }, ...(event.id === first.id && campaign.kind === "VOLUNTEER" ? { teamId: index === 2 ? angels.id : department.id } : {}), ...(index === 3 ? { camperTeamId: camperTeam.id } : {}), importData: { localFixture: true } } });
    if (actor) byActor.set(actor.id, registration);
  }
  for (const [actor, role, target] of [[actors[5], "GENERAL_COORDINATOR", {}], [actors[6], "DEPARTMENT_COORDINATOR", { departmentId: department.id }], [actors[7], "TEAM_COORDINATOR", { camperTeamId: camperTeam.id }]]) await db.eventAccessGrant.create({ data: { organizationId: first.organizationId, eventId: first.id, accountId: actor.id, role, status: "ACTIVE", sourceRegistrationId: byActor.get(actor.id).id, subjectKey: `account:${actor.id}`, scopeKey: role === "GENERAL_COORDINATOR" ? `GENERAL:${first.id}` : role === "DEPARTMENT_COORDINATOR" ? `DEPARTMENT:${department.id}` : `TEAM:${camperTeam.id}`, createdBy: actors[0].id, updatedBy: actors[0].id, ...target } });
  for (const actor of actors) await db.accessAccountRevision.create({ data: { accountId: actor.id, revision: 0 } });
  await db.auditLog.create({ data: { organizationId: first.organizationId, actorId: actors[0].id, action: "ORGANIZATION_UPDATED", entityId: first.organizationId, details: { fields: ["name"], localFixture: true } } });
  await db.accessAudit.create({ data: { actorId: actors[0].id, targetAccountId: actors[5].id, organizationId: first.organizationId, eventId: first.id, action: "ACCESS_GRANTED", before: {}, after: { role: "GENERAL_COORDINATOR" } } });
  await db.platformSettings.update({ where: { id: "platform" }, data: { supportEmail: "atendimento@plataforma.test", supportPhone: "(44) 99999-0000" } });
  await db.platformEventTypeTemplate.create({ data: { name: "Retiro da comunidade", description: "Sugestão opcional para novos eventos." } });
  await db.platformMessageTemplate.createMany({ data: [
    { name: "Convite acolhedor", kind: "VOLUNTEER", body: "Olá, {{primeiro_nome}}! A Paz de Jesus! Informe se poderá participar pelo link: {{link}}" },
    { name: "Boas-vindas aos campistas", kind: "CAMPER", body: "Olá, {{primeiro_nome}}! Que alegria receber você! Responda ao convite pelo link: {{link}}" },
  ] });
  await db.eventMedalWorkflow.create({ data: { eventId: first.id, kind: "VOLUNTEER", status: "ADMIN_REVIEW", requestType: "CREATE", title: "Medalha do encontro local", brief: "Sugestão fictícia aguardando análise da Administração. Nenhum pedido real.", createdBy: actors[2].id } });
  return { actors, organizations, events, campaigns, department, camperTeam };
}
