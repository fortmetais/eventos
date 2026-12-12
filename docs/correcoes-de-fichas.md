# Edição das fichas pela organização

## Fluxo de uso

O organizador abre a ficha de uma pessoa e escolhe **Editar ficha** no próprio modal. Corrige os campos e usa **Salvar alterações**. **Cancelar** volta à consulta sem salvar. Não há seção separada de correções nem justificativa manual obrigatória.

A edição atende inscrições feitas pela aplicação e candidaturas importadas. Os campos e as perguntas seguem a versão da ficha vinculada à inscrição. Os catálogos, máscaras e limites da aplicação são mantidos; preferências importadas podem conservar mais de três departamentos, sem alterar a alocação.

Dados cadastrais, contatos, camiseta, disponibilidade e respostas gerais podem ser corrigidos. A correção do e-mail altera o contato da ficha, preservando o endereço original usado para comprovação do vínculo e a conta de acesso. Foto, saúde, aceites, autorizações, situação, departamento alocado e respostas de presença mantêm seus fluxos próprios.

## Histórico automático

**Histórico e vínculo → Edições da ficha** mostra quem alterou, quando e quais valores mudaram. A linha do tempo também reúne foto, comprovantes adicionados ou removidos, indicação/alocação/remoção de departamento ou equipe, decisões da candidatura e respostas de participação e espiritualidade. As alterações novas são auditadas na mesma transação da operação; salvar sem alterações não cria uma edição. A razão técnica padrão continua automática, sem exigir justificativa manual para correções.

Em **Inscrições → Histórico de edições**, consulte o histórico da campanha de servos ou campistas selecionada. Pesquise por nome ou protocolo, filtre por período em horário de Brasília, **Tipo** e **Responsável**, e abra um registro para conferir as diferenças. O tipo pode ser dados, foto, comprovantes, departamento/equipe, decisão, participação ou espiritualidade. Uma decisão que também remove uma alocação aparece nos dois filtros pertinentes, como um único registro.

Administradores e organizadores consultam as organizações que gerenciam. A coordenação geral consulta apenas os eventos aos quais está vinculada. Secretaria e demais perfis mantêm seus acessos legados a dados e fotos, quando existentes, sem receber por isso o histórico operacional ou financeiro. Poder anexar comprovantes em um departamento ou equipe não concede acesso adicional à linha do tempo.

A aba inclui registros anteriores que possuem evidência no banco. O nome do comprovante continua disponível depois da remoção e da limpeza de seu arquivo no armazenamento. O histórico não disponibiliza o arquivo removido, links pessoais, tokens, credenciais, respostas de saúde ou URLs do armazenamento.

Situação da inscrição, alocação e resposta ao convite continuam disponíveis nas suas respectivas áreas; consultar o histórico não altera essas informações. Nas correções de dados, o histórico usa a versão da ficha para identificar os campos que a organização pode consultar.

## Responsáveis e registros legados

- **Conta de usuário:** a pessoa autenticada efetivamente registrada na operação. A opção de responsável usa seu identificador estável, sem consultar contas de outras organizações ou eventos.
- **Sistema FAC:** operações automáticas identificadas pelo registro técnico existente, como a confirmação administrativa após uma resposta positiva apta. Uma resposta de participação e a decisão automática decorrente são eventos distintos.
- **Participante pelo link pessoal:** a resposta foi registrada pelo link da inscrição, sem exigir conta. Ela não é atribuída ao organizador que emitiu o convite nem à conta vinculada posteriormente. O histórico comprova a origem pelo link, não uma sessão autenticada do respondente.
- **Responsável não registrado:** a evidência não informa uma autoria identificável. Ator nulo não é convertido automaticamente em Sistema.

Respostas anteriores de participação continuam no histórico após renovação, revogação, substituição ou vencimento do convite. Respostas de espiritualidade conservam a data do encontro correspondente, mesmo que a configuração atual do evento tenha mudado. Respostas repetidas sem mudança não geram uma nova ocorrência.

Quando existe uma resposta antiga com data original, mas sem linha na tabela de histórico, a leitura pode apresentar essa evidência como registro legado, evitando duplicação com os registros completos. Valores de alocação anteriores que nunca foram gravados aparecem como **Não registrado**, sem serem reconstruídos a partir da equipe atual. Ausência conhecida de alocação continua sendo diferente de um valor histórico desconhecido.

O **Vou participar** implícito de uma inscrição avulsa não é apresentado como uma resposta feita pelo participante. Consulta e preenchimento do histórico não alteram respostas, decisões ou vagas existentes.

Os originais da importação, o rascunho enviado, a versão da ficha e os documentos assinados permanecem preservados. Quando a pessoa está compartilhada por mais de uma inscrição, a correção não é propagada silenciosamente para as outras fichas.

## Proteções

- Somente organizadores da organização podem editar. A consulta mantém as permissões existentes.
- Uma edição concorrente retorna conflito e preserva o texto digitado; é necessário consultar a versão atual antes de salvar novamente.
- Nome, nascimento e CPF ligados a um termo do responsável já emitido exigem revisão desse documento pelo fluxo próprio. O editor não reescreve a autorização.
- A correção de nascimento que transforma uma participação nativa já confirmada em participação de menor exige reabrir a análise antes da mudança.
- Salvar não envia mensagens, muda decisões, ocupa vagas, registra presença ou modifica a conta/perfil de acesso.

## Contrato e banco

`PATCH /organizations/:organizationId/registrations/:registrationId/corrections` recebe `updatedAt`, `overrides` e a razão automática da interface. A rota anterior `imported-data` continua compatível para candidaturas importadas.

`GET /organizations/:organizationId/events/:eventId/registration-corrections` recebe `campaignId` e opcionalmente `q`, `from`, `to`, `registrationId`, `cursor`, `type`, `actorKind` e `actorId`. Retorna até 20 registros, dos mais recentes para os mais antigos. Os filtros são aplicados no servidor antes da paginação. Na URL da interface, `historicoTipo` e `historicoResponsavel` preservam a seleção ao atualizar e retornar à tela.

`type` aceita `DATA`, `PHOTO`, `RECEIPT`, `ASSIGNMENT`, `DECISION`, `PRESENCE` ou `SPIRITUALITY`. `actorKind` aceita `USER`, `SYSTEM`, `PARTICIPANT_LINK` ou `UNKNOWN`; `actorId` identifica a conta de usuário correspondente. Para consultar todos, omita o filtro em questão.

`GET .../registration-corrections/actors` recebe a campanha e opcionalmente a inscrição. Retorna `{ items: [{ actorKind, actorId, name }] }` somente para os responsáveis presentes no histórico autorizado desse escopo. Não depende da página atualmente carregada nem expõe um catálogo global de contas.

O detalhe em `/:auditId` usa a mesma campanha e aceita `source`; quando omitido, continua consultando `AUDIT` para preservar os links antigos. As fontes são `AUDIT`, `STATUS`, `PRESENCE`, `SPIRITUALITY`, `LEGACY_PRESENCE` e `LEGACY_SPIRITUALITY`. O UUID `id` permanece, e `key` usa `source:id` para distinguir registros provenientes de tabelas diferentes. O cursor opaco de versão 2 combina `createdAt`, `source` e `id`; cursores antigos são interpretados como registros de auditoria.

O resumo, o detalhe e a coleção `corrections` da ficha preservam os campos existentes e acrescentam `source`, `key`, `types`, `actorKind` e `actorId`, que pode ser nulo. A identificação do ator na ficha também aceita `actor.id` e `actor.email` nulos. `kind` distingue `DATA_CORRECTION`, `PAYMENT_RECEIPT_ADDED`, `PAYMENT_RECEIPT_REMOVED`, `ASSIGNMENT_CHANGED`, `DECISION_CHANGED`, `PRESENCE_RESPONDED` e `SPIRITUALITY_RESPONDED`. `origin`, `cause` e `spiritualityAt` complementam registros que possuem essas informações.

Nas ações de comprovante, `receiptName` informa o nome do arquivo. Os campos anteriores de resumo e diferenças continuam válidos: `fields` inclui **Comprovante de pagamento**, e `changes` usa `field: "paymentReceipt"`, `label: "Comprovante de pagamento"`, `before: null` e `after: nome` na adição; na remoção, `before: nome` e `after: null`. `beforeKnown: false` ou `afterKnown: false` distingue um valor legado desconhecido de um `null` que representa ausência de valor conhecida.

A etapa `database/manual/21_correcoes_fichas.sql` acrescenta `organizacoes.auditoria.detalhes` e atualiza a proteção das respostas para permitir somente correções acompanhadas do registro auditado correspondente. Não cria tabelas, não depende da etapa 20 e não altera respostas existentes. O SQL aceita reaplicação e instalação gradual.

A ampliação do histórico reutiliza auditoria, histórico de decisões, avisos e os históricos de respostas dos SQLs 18/19 já existentes. Não exige SQL ou migração adicional e não regrava as respostas antigas. Instalações graduais sem determinada estrutura mantêm as fontes disponíveis, sem consultar tabelas ausentes. A configuração própria dos anexos está descrita em [Comprovantes de pagamento](comprovantes-de-pagamento.md).

O roteiro `scripts/browser-registration-corrections-check.mjs` utiliza pessoas e serviços fictícios para verificar computador e celular, edição das duas origens, histórico, cancelamento, alterações não salvas, conflito e permissões. As suítes da API também verificam o banco descartável, a proteção dos originais, o isolamento das pessoas compartilhadas e a transação da auditoria.
