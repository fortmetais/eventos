# Departamentos e vagas de servos

O organizador cadastra os departamentos ao criar o evento, por exemplo MANUTENÇÃO, ANJO e LÍDER. Cada departamento pertence àquela edição e possui sua própria capacidade. Não há departamentos globais compartilhados entre paróquias.

## Ativação pelo DBeaver

1. Conecte ao banco `eventos_beta`.
2. Depois dos SQLs 05 e 06, execute **08_departamentos_e_vagas.sql** inteiro, uma única vez. O SQL 07 de avisos pode ser aplicado separadamente.
3. Atualize a página da aplicação. Se estiver rodando uma versão anterior, reinicie a API e a interface.

O script acrescenta `vagas` à tabela existente `eventos.equipes`. Esses cadastros passam a representar os departamentos de trabalho. O vínculo existente `inscricoes.inscricoes.equipe_id` é preservado. Não são criadas tabelas duplicadas nem removidos dados. O Prisma usa `Team.capacity` com `@map("vagas")`; os nomes internos das rotas permanecem compatíveis.

Departamentos antigos ficam com `vagas = NULL`, pois não há como deduzir sua capacidade real. Na tela **Candidaturas de servos**, selecione o evento e preencha as vagas de cada departamento. Enquanto a capacidade não estiver definida, novas alocações e novas publicações da ficha são bloqueadas. A consulta de inscrições e de fichas antigas continua funcionando antes de aplicar o SQL 08.

O índice impede nomes repetidos por evento, ignorando maiúsculas e espaços repetidos. Caso existam duplicados anteriores, o script falhará sem alterar a base. Faça `ROLLBACK`, confira os nomes e corrija os duplicados antes de executá-lo novamente. Não reaplique os SQLs anteriores nem execute migrations completas sobre a base gradual.

## Utilização

1. **Organização → Eventos → Novo evento:** informe os dados, períodos e os departamentos, com nome e vagas. Use **Adicionar departamento** para incluir mais linhas e **Remover** para apagar uma linha e suas vagas, inclusive a última linha lançada por engano. É obrigatório pelo menos um departamento para salvar o evento; máximo de 30. Zero vagas bloqueia novas alocações naquele departamento.
2. Salve o evento. Em preparação, a edição dos departamentos preserva seus identificadores. A edição em lote do evento continua bloqueando a alteração ou remoção de departamentos presentes em fichas publicadas. Para corrigir somente o nome de um departamento salvo, use a ação individual **Editar departamento** descrita abaixo. A exclusão continua bloqueada quando há inscrições ou referência em ficha publicada.
3. Abra **Ficha de servos**. As preferências são obtidas dos departamentos do evento. O candidato pode escolher até três; a escolha não reserva vaga.
4. Em **Inscrições**, abra o card do evento. Na aba de inscrições, o departamento pode ser escolhido diretamente na linha antes ou depois da aprovação. Para candidaturas recebidas, em análise ou em espera, a escolha é uma indicação **sem reserva**. Ao aceitar, a aplicação confere a capacidade e passa a ocupar uma vaga. Se não houver vaga, a candidatura mantém a situação anterior. Limpar a indicação é permitido antes da confirmação final.
5. Na aba **Departamentos e vagas** do evento, consulte as vagas totais, ocupadas e disponíveis e ajuste os limites. Diminuir abaixo do número de servos alocados é bloqueado. Ao adicionar outro departamento após publicar a ficha, publique uma nova versão para oferecer a opção aos novos candidatos.
6. Confirme a participação conforme o fluxo de presença já existente. Um servo aprovado e alocado, ao ser confirmado, continua ocupando a mesma vaga. Recusa e cancelamento removem o departamento e liberam a vaga. A entrada em lista de espera libera a vaga, preservando a indicação do departamento sem reserva. Trocar um servo alocado de departamento exige espaço no destino.

Para excluir um departamento já salvo, abra **Candidaturas de servos → selecione o evento → Departamentos e vagas → Excluir departamento** e confirme. Somente um organizador ativo da própria organização pode excluir. O departamento e suas vagas são removidos juntos; o evento e seus períodos são preservados. A API bloqueia participantes vinculados e preferências de fichas publicadas, incluindo versões anteriores. A proteção considera também os nomes anteriores registrados pela renomeação auditada desse departamento; corrigir o nome não contorna o bloqueio de exclusão. Um departamento criado depois da publicação, ainda ausente de todas as fichas e sem vínculos, pode ser excluído. Eventos concluídos ou cancelados não aceitam essa exclusão. A operação é auditada como `DEPARTMENT_DELETED` e não exige atualização SQL.

As capacidades dos departamentos são independentes da capacidade de campistas. Quando houver capacidade geral para a campanha de servos, a confirmação também respeita esse limite. Não são enviados avisos nem aceitas candidaturas automaticamente ao cadastrar um departamento.

## Editar o nome de um departamento

Em **Inscrições → Servos → Departamentos e vagas**, administradores e organizadores da própria organização podem usar **Editar departamento**. O modal permite corrigir o nome sem recriar o cadastro, inclusive em evento publicado e com servos alocados. A coordenação geral e os coordenadores de departamento ou equipe não recebem essa permissão por seus cargos. Eventos concluídos ou cancelados não permitem a alteração.

O nome deve ter de 2 a 100 caracteres. O servidor remove espaços nas extremidades, reduz espaços repetidos, normaliza Unicode NFC e converte para maiúsculas em português. Não é permitido repetir o nome normalizado de outro departamento do mesmo evento. Nomes de outros eventos não impedem a correção.

A operação preserva identificador, capacidade, alocações, inscrições, contas, cargos e vínculos de reuniões. A configuração do departamento responsável por **ANJOS** e a elegibilidade de seus coordenadores continuam vinculadas ao mesmo identificador, mesmo quando seu nome é corrigido. Equipes de campistas possuem gestão própria e não são alteradas por este atalho.

As versões de fichas já publicadas, as preferências respondidas e os nomes gravados nas evidências históricas permanecem intactos. Para oferecer o nome corrigido nas preferências dos novos candidatos, prepare e publique uma nova versão da ficha. Renomear não envia mensagens, modifica decisões ou redistribui participantes.

`PATCH /organizations/:organizationId/events/:eventId/teams/:teamId` recebe estritamente `{ name, expectedName }` e retorna o departamento atualizado, com `id`, `eventId`, `name` e `capacity`. `expectedName` deve ser o texto exato recebido na consulta, sem normalização; se outra pessoa tiver alterado o nome, a API devolve **409** para revisão. Nome duplicado e evento encerrado também devolvem **409**; contexto incorreto devolve **404** e dados inválidos devolvem **422**. O `PUT` existente de capacidade permanece separado e compatível.

A alteração efetiva registra `DEPARTMENT_RENAMED` com responsável, evento e nomes anterior e novo, na mesma transação. Repetir o nome já salvo não cria outra auditoria. Não há novo SQL, migração ou alteração de bucket nesta funcionalidade.

## Roteiro de validação

1. Crie um evento com MANUTENÇÃO: 1 vaga, ANJO: 2 vagas e LÍDER: 1 vaga. Confira o total de 4 vagas e os mesmos departamentos ao reabrir a edição.
2. Tente repetir um nome com espaços/maiúsculas diferentes e informar uma quantidade negativa ou fracionada: o evento não deve ser salvo.
3. Publique a ficha e confirme que as opções correspondem aos departamentos do evento. Verifique também um evento com somente um departamento.
4. Aprove dois servos. Aloque o primeiro em MANUTENÇÃO e tente alocar o segundo: a segunda alocação deve ser impedida. Repita com duas sessões simultâneas; apenas uma deve ocupar a última vaga.
5. Tente reduzir MANUTENÇÃO a zero com um servo alocado: a alteração deve ser impedida. Aumente para duas vagas e aloque o segundo.
6. Troque um servo para ANJO e confira a disponibilidade nos dois departamentos. Confirme e cancele essa participação: a vaga em ANJO deve ser liberada.
7. Acesse por um organizador de outra paróquia e por uma conta de secretaria: não devem conseguir criar departamentos, modificar vagas nem alocar servos dessa organização.
8. Confira que mudar a capacidade não altera a preferência registrada nem a versão de fichas anteriores.
9. Antes de salvar o evento, remova inclusive a última linha incorreta; adicione um departamento correto e confira o total de vagas. Em um evento salvo em preparação, exclua um departamento sem vínculos e confira que desaparece após atualizar a página. Cancele a confirmação de outro departamento: nada deve ser removido.
10. Tente excluir um departamento com participantes vinculados ou presente em uma ficha publicada: a exclusão deve ser bloqueada, preservando os dados. Repita a exclusão com Secretaria, membro suspenso e organizador de outra organização: não devem ter permissão.
11. Como organizador ou administrador, renomeie um departamento publicado e ocupado e confira os mesmos identificadores, vagas, inscrições, configuração de ANJOS e vínculos de coordenação. Confira que a versão publicada, as respostas e os nomes históricos permanecem intactos.
12. Tente renomear com coordenação geral, departamento, equipe ou outra organização: a operação deve ser negada. Tente um nome já usado, um evento concluído/cancelado e duas edições simultâneas do mesmo nome: não deve ocorrer sobrescrita silenciosa. Repetir o nome atual não deve criar nova auditoria.
13. Renomeie mais de uma vez um departamento sem participantes, mas presente numa versão publicada. A exclusão deve continuar bloqueada pelos nomes históricos legítimos; auditorias de outra organização, evento ou departamento não devem interferir nessa verificação.

## Verificação técnica

`npm run test:database` executa migrations e SQLs em bases temporárias, com concorrência e isolamento entre organizações. Não utiliza `eventos_beta`. Os testes de navegador usam dados fictícios, sem criar eventos reais ou enviar mensagens.

`GET /api/v1/readiness` informa `departmentsReady`. O comando `npm run db:check` também informa se o SQL 08 está pendente, sem modificar o banco.
