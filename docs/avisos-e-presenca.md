# Avisos de aceite, recusa e confirmação de presença

Ao aceitar uma candidatura de servo, a aplicação registra a decisão e cria um aviso com link pessoal. O envio depende de uma ação explícita: **Enviar por e-mail** ou **Abrir mensagem no WhatsApp**, com destinatário, texto e link preenchidos. Aceitar ou recusar uma candidatura não envia e-mail automaticamente.

O candidato abre o link e informa sua resposta sem criar conta. A resposta é gravada ao selecionar uma opção. Em **Vou participar**, a aplicação confirma a inscrição aceita quando os requisitos da campanha são atendidos. Se faltar vaga, departamento ou autorização obrigatória, a candidatura permanece aceita com a resposta registrada. A alocação posterior em um departamento também permite concluir automaticamente a confirmação quando o servo já respondeu.

As inscrições importadas seguem a regra vigente de confirmação com pendências. A autorização de menores importados continua obrigatória antes do evento. Cada confirmação automática é atribuída ao **Sistema FAC** no histórico administrativo.

A publicação não reprocessa respostas antigas em lote. O retorno para o código da tag `rollback-sessao-presenca-20261210` preserva as confirmações já gravadas e torna manual a confirmação de novas respostas. O retorno não exige alterar o banco.

O convite de aceite oferece **Vou participar** e **Não irei**. A resposta pode ser alterada até o fim da validade do link e é uma previsão, não registro de presença no dia. Uma resposta negativa aparece para revisão, sem alterar a candidatura nem liberar vaga automaticamente; o organizador toma essa decisão. O histórico guarda somente o aviso, a resposta e a data, sem token. Convites de recusa e links anteriores continuam compatíveis.

A página pública não exibe a data de vencimento do link; o servidor continua validando a credencial e o prazo. Depois dos botões sobre o acampamento, o convite de servos do **3º Acampamento FAC** apresenta a pergunta da espiritualidade de **14/11/2026 às 14h (Brasília)**, com respostas **Sim/Não**. Cada grupo salva sua própria resposta: espiritualidade não confirma a participação no acampamento nem altera vaga, departamento ou aceites.

A migração aditiva `database/manual/19_respostas_espiritualidade.sql` cria configuração opcional de data no evento e campos próprios na inscrição, com histórico protegido. A data é habilitada somente para o evento solicitado; a API restringe a pergunta aos convites de aceite de servos. A resposta fica vinculada à inscrição e à data da espiritualidade, permanecendo após a renovação do link. A organização consulta o resultado em **Ficha → Participação e respostas**. Os dados originais da ficha não são alterados.

## Consulta organizada da ficha

A ficha do participante começa com um resumo de identificação operacional: foto quando disponível, nome, protocolo, evento/campanha, situação da vaga, departamento, presença e quantidade de pendências. Contatos, documentos e respostas ficam em seções recolhidas inicialmente. As seções podem ser abertas independentemente; recolher uma seção não descarta uma edição em andamento. A saúde continua na área de cuidados, sujeita à autorização específica por evento.

Os botões de WhatsApp e de copiar link seguem o padrão da listagem. O endereço pessoal não é mostrado permanentemente: **Copiar link** copia diretamente; se o navegador impedir a cópia, uma ação explícita permite exibir o endereço para cópia manual. **Ver mensagem** abre a consulta intencional ao texto completo. O destinatário das ações é identificado como participante ou responsável, evitando confusão entre os dois fluxos.

Renovar exige confirmação de que o link anterior será invalidado. Abrir a conversa não registra envio e consultar uma mensagem não dispara nenhuma comunicação. A presença confirmada pelo participante não substitui a decisão da organização, a complementação de dados ou a autorização do responsável quando exigida.

Esta entrega reorganiza a interface e mantém os contratos e permissões existentes, sem migração. Recolher conteúdo não impede que os dados já retornados pela API sejam inspecionados no navegador. A segunda entrega de privacidade deverá reduzir as respostas de listagem, separar consultas de documentos, auditar acessos relevantes e revisar a validade da consulta pública de termos assinados. A conservação de documentos, a base legal por finalidade e os direitos dos titulares exigem regras próprias; não decorrem apenas do novo layout. Referências: [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm), [orientações da ANPD sobre controle de acesso](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/anonimizado___guia_orientat-_seg_da_inf_p_atpp.pdf) e [padrão de seções recolhíveis da W3C](https://www.w3.org/WAI/ARIA/apg/patterns/accordion/).

## Ativar a estrutura gradual

1. Conectado a `eventos_beta` no DBeaver, execute uma única vez `database/manual/07_avisos_e_confirmacao_servos.sql`, depois de concluir o SQL 06. O novo script cria somente `inscricoes.avisos_decisao`. Não altera fichas nem inscrições antigas. Se houver erro, faça `ROLLBACK` antes de corrigir.
2. O segredo `REGISTRATION_LINK_SECRET` já foi preparado no `.env` privado local. Em outros ambientes, gere um segredo aleatório de pelo menos 32 caracteres, exclusivo do servidor, e mantenha-o estável e protegido. Ele não deve entrar no React nem ser compartilhado. Links possuem prazo, e apenas o hash da credencial é armazenado no banco.
3. Para e-mails reais, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` e `SMTP_FROM` em `apps/api/.env`. Este SMTP é o da API, separado do SMTP do Supabase Auth. Sem ele, a decisão continua salva e o painel indica que o envio está indisponível; o WhatsApp permanece como alternativa.
4. Para candidatos acessarem de outro computador ou celular, `WEB_URL` deve ser um endereço acessível a eles. `localhost` funciona apenas na própria máquina. Na publicação, use o domínio HTTPS da aplicação e ajuste também os redirecionamentos do Auth/origem da interface.
5. Reinicie depois de alterar variáveis do `.env`, atualize a página e execute `npm run db:check` para conferir o mapeamento. Não execute migrations completas na instalação manual existente.

A tabela guarda decisão de origem, autoria, prazo/revogação do link, tentativas/resultado do e-mail, declaração de envio pelo WhatsApp e data da resposta do candidato. Há um aviso ativo por inscrição. A criação do aviso e o histórico da decisão ficam na mesma transação.

## Textos e canais

**Aceite.** A mensagem comunica a decisão e inclui organização, data e link de resposta. A vaga pode ser confirmada ao responder, conforme os requisitos da inscrição.

Quando o servo já está alocado, o texto padrão de aceite informa o departamento efetivamente atribuído. O painel atualiza a mensagem ao salvar uma troca de departamento. Se a alocação estiver pendente, o texto indica que a organização definirá o departamento. Campistas têm um modelo de aceite próprio e podem incluir a equipe no texto personalizado. Recusas conservam seus textos próprios.

WhatsApp e e-mail utilizam o mesmo texto. A mensagem preparada considera a alocação atual; mensagens já enviadas permanecem com o conteúdo do momento do envio. Alocar ou trocar um departamento não envia mensagens automaticamente nem renova o link ou declara envio de WhatsApp. Confira a mensagem no painel após alocar e antes de abrir a conversa.

**Recusa:** “Não foi dessa vez!” seguido de agradecimento pela disponibilidade e convite acolhedor para uma próxima oportunidade. O link abre o resultado, sem botão de confirmar presença. O motivo interno da decisão, contatos de emergência e dados de saúde não são enviados na mensagem.

No WhatsApp, o organizador precisa enviar a mensagem na conversa e depois clicar em **Marcar como enviado pelo WhatsApp**. Abrir a conversa sozinho não marca envio. Esse registro é uma declaração do organizador, não uma confirmação de entrega/leitura do WhatsApp. Não é necessária integração com WhatsApp Business para esta opção.

As mensagens de WhatsApp/e-mail e o botão **Copiar link** usam `/r#<código>` no domínio da aplicação. O código compacto transporta o UUID e a credencial completa de 256 bits em 64 caracteres; não trunca o segredo, não usa encurtador externo e não exige coluna nova. O fragmento não é enviado ao servidor; o navegador o remove, guarda a credencial na sessão da aba e abre a página de resposta. Abrir continua sendo somente consulta: a confirmação depende do botão explícito. Expiração, renovação, revogação e isolamento seguem as mesmas verificações. Links antigos `/resposta/:id#token=...` continuam funcionando e o campo `link` da API permanece compatível; `shortLink` fornece o novo endereço.

E-mail **Enviado** indica aceitação pelo servidor SMTP; não comprova entrega ou leitura pelo destinatário. Falhas ficam visíveis e permitem uma nova tentativa. Repetir uma solicitação já enviada não envia outra mensagem. Envios com resultado incerto após interrupção podem exigir nova tentativa manual; SMTP não oferece garantia de entrega exatamente uma vez.

## Roteiro de teste

### Personalização por evento e campanha

Em **Minha organização → Mensagens**, escolha o evento e a campanha para editar seu aceite. Servos mantêm o modelo por evento já existente; campistas usam o seu modelo próprio. Os botões inserem informações automáticas no cursor e a prévia usa uma pessoa fictícia. Salvar exige apenas `{{nome}}` ou `{{primeiro_nome}}` e um único `{{link}}`. `{{nome}}` mantém o nome completo; `{{primeiro_nome}}` usa apenas a primeira palavra do nome, preservando acentos. Os campos `{{evento}}`, `{{validade}}`, `{{organizacao}}` e `{{data_evento}}` são opcionais. Servos podem usar `{{departamento}}`; campistas podem usar `{{equipe}}` ou o alias `{{departamento}}`. Ambos consultam somente a alocação atual do público, com “A definir pela organização” quando ausente. Não há execução de expressões, HTML ou fórmulas. O conteúdo é texto simples.

As variáveis utilizadas permanecem no modelo: são substituídas ao preparar a mensagem de cada candidato. É permitido escrever o nome do acampamento e as datas de forma fixa, sem `{{evento}}` ou `{{validade}}`. O editor lista os campos obrigatórios ausentes, nome e link, e impede salvar enquanto estiverem faltando. **Adicionar informações obrigatórias** completa somente a edição; revise a prévia e clique em **Salvar mensagem** para gravar. Edições não salvas ficam identificadas, e o envio continua usando o último modelo salvo. Erros de conteúdo preservam a edição; o botão para recarregar o modelo é oferecido apenas em conflito de revisão.

O GET das configurações inclui `requiredFields`, com grupos de `keys` alternativas e `label`. A API mantém a validação e retorna em um único erro 422 todas as informações obrigatórias ausentes. Modelo, revisão e conteúdo de um público não sobrescrevem os do outro.

Aplicar somente `database/manual/17_mensagens_aceite.sql` na instalação gradual (depois de acesso e eventos). A tabela `eventos.mensagens_aceite` guarda o modelo por evento, revisão e autoria, com RLS e sem acesso direto pelas funções públicas do Supabase. O SQL é aditivo e reaplicável. Há migration equivalente para instalações novas; não executar todas as migrations na produção gradual. O script `deploy/supabase/CONFERIR_ATUALIZACOES.sql` confere os campos. Sem a tabela, o envio usa o texto padrão e a edição informa a atualização pendente.

Para a separação dos campistas, aplicar depois a etapa `database/manual/22_gestao_campistas_por_campanha.sql`, antes da nova API. Ela acrescenta `eventos.mensagens_aceite_campistas`, com chave da campanha, conteúdo opcional, revisão, autor e data; preserva o modelo existente dos servos. Sem a tabela campista, usa seu padrão próprio e informa que a edição aguarda atualização, sem recorrer ao modelo dos servos. Procedimento: [Atualização 22](../deploy/supabase/ATUALIZACAO_22_CAMPISTAS.txt).

Somente organizadores podem consultar ou salvar o modelo. O endpoint canônico é `GET/PUT /api/v1/organizations/:organizationId/campaigns/:campaignId/accept-message`; preserva o contrato de edição e acrescenta `campaign: { id, kind }`. O endpoint antigo `GET/PUT /api/v1/organizations/:organizationId/events/:eventId/accept-message` continua atendendo somente o modelo dos servos. O PUT aceita `{ revision, template }`, com `template: null` restaurando o padrão daquele público. Escritas concorrentes com revisão antiga devolvem 409. Cada salvamento é auditado. Não há alteração de fichas, candidaturas, links, validade ou presença. Salvar não dispara envio; o modelo vale para as próximas preparações/compartilhamentos e envios do aceite da campanha correspondente. Recusas mantêm seus textos próprios.

Testar inclusão de informações no cursor, prévia, salvar, restaurar padrão, revisão desatualizada, isolamento entre eventos/organizações, exigência de informações essenciais e fluxo sem migração. Conferir no WhatsApp e e-mail simulados se nome/departamento/link/validade são os do candidato. Usar `scripts/browser-event-messages-check.mjs` para o percurso no computador e celular, incluindo a abertura do link compacto e confirmação explícita. Nenhum envio real é realizado nos testes.

1. Com um candidato fictício e contato de teste, aceite diretamente uma candidatura **Recebida** pela lista. Confira o histórico e o aviso amarelo **Enviar convite**. Nenhum e-mail deve ser enviado até a ação explícita. A passagem por **Em análise** permanece opcional.
2. Clique em **Abrir mensagem no WhatsApp** e confira destinatário, nome do evento e link. O painel deve continuar sem registrar envio até você clicar na ação de declaração. Durante testes, envie somente a um número controlado por você.
3. Abra o link em janela privada. Antes de clicar em confirmar, atualize o painel: a presença deve continuar pendente. Clique em **Confirmar minha presença** e atualize novamente: o painel deve registrar a resposta.
4. Em uma candidatura apta, responda **Vou participar** e confira a passagem para **Confirmada** e o registro no histórico. Repita a resposta e confira a preservação da data e do registro anterior. Em uma candidatura de servo sem departamento, grave a resposta e depois faça a alocação para testar a confirmação automática.
5. Use outra candidatura para **Recusar candidatura**. Confira a mensagem “Não foi dessa vez!” tanto no texto preparado para WhatsApp quanto no e-mail de teste. O link deve mostrar a recusa e não oferecer confirmação.
6. Recuse ou cancele uma candidatura antes aprovada: o link de aceite anterior deve ficar indisponível. Teste outra paróquia e um membro suspenso: não podem acessar nem enviar esses avisos.
7. Clique em **Enviar por e-mail** e simule falha no SMTP: a decisão deve continuar salva, com a falha visível. Após corrigir a configuração, use novamente **Enviar por e-mail**. Abrir/recarregar a ficha não envia novamente.
8. Para link expirado, use **Renovar link** e compartilhe o novo. A credencial anterior deixa de funcionar. O aceite vence em até sete dias, limitado ao início do evento no horário de Brasília; a recusa tem sete dias. Uma resposta já confirmada é preservada.

**Inscrições antigas:** decisões feitas antes da ativação desta tabela não ganham aviso retroativamente. Elas preservam a confirmação manual já existente. Novos aceites que possuem aviso ativo exigem a resposta do candidato antes da confirmação final.

## Validação automatizada

`npm run test:database` aplica os scripts em bases temporárias e testa geração/envio, ausência de e-mail, falhas, reenvios simultâneos, links, recusas, expiração e isolamento. Mensagens usam um provedor simulado, sem enviar e-mails reais. `npm run test:browser:volunteers` testa também WhatsApp preparado, confirmação explícita no celular e página de recusa, com a aplicação local ligada e após `npm run build`.
