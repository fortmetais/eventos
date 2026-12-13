# Edição do nome de departamentos

## Uso

Em **Inscrições → Servos → Departamentos e vagas**, organizadores ativos da organização e administradores podem usar **Editar nome** junto aos controles do departamento. O modal abre com o nome atual, permite salvar ou cancelar e protege alterações não salvas.

É permitido corrigir um departamento ocupado ou de um evento publicado. A operação mantém o identificador, vagas, alocações, coordenações, vínculos e registros anteriores. Eventos concluídos ou cancelados não aceitam a edição. Coordenadores gerais mantêm a gestão de vagas existente, sem receber esta nova permissão de renomear. Campistas não recebem o controle nesta entrega.

Os nomes continuam seguindo a normalização atual e não podem se repetir no mesmo evento. Uma alteração simultânea retorna conflito, preservando o texto digitado para revisão. A auditoria registra autor, data, evento e nome anterior/novo; repetir o mesmo nome não cria outra alteração.

O bloqueio de exclusão de departamentos usados em fichas publicadas considera também seus nomes anteriores auditados. Renomear uma ou mais vezes não contorna essa proteção.

As versões publicadas da ficha e as respostas já enviadas permanecem intactas. Para oferecer o novo nome nas preferências de novas candidaturas, publique uma nova versão da ficha. Os históricos de alocação conservam o nome gravado na época. Reuniões abertas seguem a atualização atual dos grupos; reuniões concluídas preservam os registros congelados da chamada.

## Contrato e dados

`PATCH /organizations/:organizationId/events/:eventId/teams/:teamId` recebe somente `name` e `expectedName`, o nome mostrado ao abrir a edição. A permissão é validada no servidor e novamente dentro da transação, antes de atualizar o departamento. A unicidade e o nome esperado são conferidos sob bloqueio, junto com a auditoria.

As rotas de capacidade e os demais contratos continuam disponíveis. **Não há SQL, migração, bucket ou variável nova.** Não é necessário alterar dados diretamente no Supabase.

## Validação

- **896 testes da API e 817 da interface aprovados** em PostgreSQL local descartável; o banco foi encerrado ao concluir. Inclui perfis, contextos, renomeação de departamentos ocupados/publicados, conflitos simultâneos, preservação de ANJOS e vínculos, reuniões concluídas e exclusão após duas renomeações.
- Tipos, compilação, verificação de dependências e formatação aprovados.
- Chromium em 1536, 430, 390 e 320 pixels: cancelar, proteção de texto não salvo, falha e nova tentativa, salvar, refletir o nome na seleção dos inscritos e conservar alocação/vagas. WebKit em 390 pixels valida especificamente esse fluxo; não equivale a teste em iPhone físico.
- Os percursos usam somente serviços e pessoas fictícios. A disposição e os controles da lista/cards de inscrições foram preservados.

## Publicação e retorno

- Código anterior: `d9894e16a427f34c26d4440c188cd544b3bea0ec`.
- Implantação anterior: `01a26bf1-ba34-71b2-a2cb-e58797d1e4e9`.
- Tag de retorno: `rollback-editar-departamento-20261212`.
- Tag da versão validada: `release-editar-departamento-20261212`.

Em eventual retorno, restaurar o código anterior sem apagar departamentos, nomes corrigidos, vínculos ou auditorias. Os identificadores são os mesmos, e o código anterior continua lendo os novos nomes. Não executar SQL de reversão nem enviar alterações forçadas para a `main`.
