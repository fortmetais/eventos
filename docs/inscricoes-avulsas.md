# Inscrições avulsas

Administradores e organizadores podem preparar uma pré-inscrição para servos ou campistas. O participante recebe um link pessoal, preenche a ficha publicada sem criar conta e, ao concluir, sua inscrição fica **Aceita e alocada** no departamento/equipe escolhido pela organização. A intenção de presença passa a **Vou participar**.

## Utilização

Na campanha de **Inscrições**, abra **Inscrição avulsa**. Informe nome completo, departamento/equipe e, opcionalmente, telefone com DDD. **Gerar link** cria uma pré-inscrição que já aparece na lista de inscritos com o status **Aguardando preenchimento** e na chamada das reuniões abertas do grupo indicado.

Use **WhatsApp** para preparar a mensagem ou **Copiar link**. Sem telefone, compartilhe a mensagem ou copie o link. Nenhuma mensagem é enviada automaticamente. O endereço não fica permanentemente exposto na listagem.

O link vale 15 dias. **Renovar link** invalida a credencial anterior e preserva o preenchimento. **Revogar** bloqueia o acesso, inclusive de quem já abriu a ficha. Os rascunhos de convites ainda renováveis não são removidos pela limpeza comum de rascunhos públicos.

A organização acompanha as situações **Aguardando preenchimento**, **Em preenchimento**, **Expirada**, **Revogada** e **Concluída**. Antes da conclusão, pode alterar o destino. Depois, as correções e movimentações seguem a ficha e os processos existentes.

## Regras

- O convite individual pode ser preenchido fora do período público ou durante uma pausa, sem reabrir a campanha pública. Exige organização ativa, evento publicado e ficha publicada. Eventos cancelados ou concluídos bloqueiam criação e envio.
- O participante pode corrigir nome e telefone e responde à versão da ficha selecionada na criação. O departamento/equipe é definido pelo servidor; preferências respondidas na ficha não alteram essa alocação.
- A capacidade é validada ao concluir. Se o destino lotar, os dados permanecem salvos e a organização precisa ajustar o destino ou disponibilizar vaga. Não há alocação alternativa silenciosa.
- Enquanto aguarda preenchimento, a avulsa aparece na lista e na chamada com o destino indicado. A capacidade da campanha e do grupo só muda quando a ficha é concluída e a inscrição fica aceita. A lista de presença mantém a marcação e a observação já registradas no convite quando ele recebe a inscrição definitiva.
- O envio da ficha avulsa define a intenção padrão **Vou participar** na listagem, na ficha e no painel. Quando houver uma resposta expressa vigente pelo aviso, ela prevalece. A intenção padrão é identificada como conclusão da avulsa e não cria uma resposta no histórico do aviso.
- A organização continua responsável pela confirmação final da vaga, incluindo os requisitos para menores. Uma resposta vigente **Não irei** impede uma nova confirmação administrativa.
- Concluir não cria conta, vincula identidade ou concede cargo. O vínculo futuro a uma conta continua exigindo a comprovação existente.
- Este fluxo cria inscrições novas. Não completa nem transforma candidaturas importadas existentes.

## Segurança e contratos

A API administrativa fica em `/organizations/:organizationId/campaigns/:campaignId/registration-invitations`. Somente administradores e organizadores competentes podem criar, listar, alterar destino, renovar, revogar e obter os links. Não se concede essa função automaticamente a coordenadores, Secretaria ou Saúde.

A entrada pública é `/completar-inscricao/:invitationId#token=...`, validada em `POST /public/registration-invitations/:invitationId/open`. Depois da abertura, a ficha reutiliza as operações protegidas de rascunho. Cada convite tem finalidade própria, distinta de presença e autorização do responsável. Tokens não pertencem à listagem, aos logs ou à auditoria. Saúde e arquivos continuam privados.

A origem definitiva é `ADMIN_INVITE`; não utilizar `IMPORT` para obter exceções. Envio repetido retorna a inscrição já criada. Gravação da inscrição, alocação, aceites e conclusão do convite é transacional; revisão controla conflitos administrativos.

A listagem de inscrições aceita `includePendingInvitations=true`. Nesse modo, `pendingInvitations` contém as pré-inscrições visíveis na página, e `order` ordena suas referências junto às de `items`. Ao concluir a ficha, o convite sai da lista de pendentes e a inscrição definitiva aparece na lista.

## Implantação e retorno

Aplicar o SQL aditivo 25 antes de publicar a aplicação compatível. Para a chamada das avulsas, aplicar também [SQL 27](../database/manual/27_avulsas_na_chamada.sql) após o SQL 26. O recurso depende de `REGISTRATION_LINK_SECRET`, utilizado pelos links pessoais. A disponibilidade das avulsas é indicada por `registrationInvitationsReady` e a das reuniões por `meetingsReady`.

Preservar uma tag da versão anterior. Antes de retornar a um código que desconheça os convites avulsos, revogar os convites ainda não concluídos pela gestão atual para invalidar também as credenciais dos rascunhos. Depois, restaurar o código anterior e manter as tabelas, rascunhos, inscrições e auditoria do SQL 25. Não excluir dados para reverter uma publicação.

## Verificação

Executar banco descartável, testes API/interface, tipos, compilação e percurso local com serviços fictícios em computador e celular. Conferir públicos separados, pausa/período, destino lotado, duplicidade, renovação/revogação, concorrência, menores, arquivos e ausência de mensagens automáticas. Testes simulados não substituem homologação em Safari/iPhone e Android físicos.

### Validação em 09/12/2026

- 746 testes da API em 57 arquivos e 662 testes da interface em 66 arquivos aprovados no percurso de banco descartável.
- Instalação por migrations, atualização gradual e reaplicação do SQL 25 aprovadas; RLS e ausência de privilégios públicos diretos conferidas.
- Tipos, compilação, verificação das dependências e inicialização pelo carregador da Hostinger aprovados.
- Percurso fictício de criação administrativa, cópia do link, preenchimento sem conta e conclusão aprovado para servos e campistas em 1536, 390 e 320 pixels, sem rolagem horizontal.
- Capturas em `.local/screenshots/registration-invitations-*`; roteiro automatizado em `scripts/browser-registration-invitations-check.mjs`.
- Permanece o aviso anterior do pacote principal acima de 500 kB. Aparelhos físicos e envio real de WhatsApp não foram utilizados na validação.
