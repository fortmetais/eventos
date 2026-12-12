# Roteiro de testes da aplicação Encontro

## Reuniões e chamada por grupo — 09/12/2026

- Preparar o SQL 24 em PostgreSQL descartável e conferir instalação Prisma, instalação gradual, reaplicação, integridade entre grupos e ausência de privilégios diretos públicos. Nenhuma base existente deve ser utilizada pelo teste.
- Conferir Administração/Organizador/Coordenação Geral, departamento e equipe. Negar outras organizações, eventos e grupos; participar da reunião ou ter cargo reservado sem conta não concede acesso. Secretaria e Saúde exigem cargo independente para usar o módulo.
- Criar reuniões de departamento/equipe com aceitos/confirmados, incluindo importados sem conta, e reuniões da coordenação com todos ou alguns coordenadores. Pessoas com vários cargos aparecem uma vez.
- Criar uma reunião com dois departamentos e outra usando **Selecionar todos**. Conferir as seções da chamada e o filtro por departamento. Entrar como coordenador de cada seção e verificar que só aparecem seus participantes e totais, inclusive após salvar. Verificar que os IDs de outro departamento não dão acesso à chamada e que o coordenador com acesso parcial não pode encerrar a reunião inteira.
- Registrar presença e observações gerais/individuais; salvar presença imediatamente e proteger texto não salvo. Em conflito, manter o texto local sem trocar silenciosamente a revisão de origem. Revalidar acesso após revogação.
- Abrir uma reunião de grupo e usar **Editar reunião** como autor e como gestor de nível superior no mesmo escopo. Conferir que gestores do mesmo nível consultam os dados e marcam presença, e que a API rejeita a edição por esses gestores. Concluir a reunião, conferir o bloqueio e testar a edição após reabertura.
- Mudar a equipe/cargo e usar atualização explícita da lista. Preservar marcações e observações; retiradas sem evidência continuam no histórico. Concluir com não marcados não cria ausências. Reabrir permite correção; cancelar preserva registros.
- Conferir data e horário em Brasília mesmo com navegador em outro fuso, pesquisa, filtros e retorno com contexto. Não mudar RSVP, vagas, termos, autorizações, lista/grid de inscrições ou botões existentes.
- Executar `npm run test:database`, `npm run typecheck`, `npm run build`, `node scripts/check-hostinger-startup.mjs` e `node scripts/browser-meetings-check.mjs`. O percurso usa Vite em 5174, APIs fictícias e larguras 1536/390/320; imagens em `.local/screenshots/meetings-*`. Complementar em Safari/iPhone e Android reais.

## Atualização de segurança das dependências — 25/11/2026

- Após instalar pelo lockfile, conferir `react-router-dom` e `react-router` em **7.18.7** e `express-rate-limit` em **8.7.5**, inclusive as cópias transitivas. Executar `npm run dependencies:check` e `node --test scripts/check-dependency-security.test.mjs`; a verificação deve rejeitar versões antigas, cópias aninhadas vulneráveis e divergências entre o lockfile e os pacotes instalados. O resultado isolado do `npm audit` não substitui essa conferência.
- Exercitar o limitador real em processo de teste isolado: requisições acima da capacidade continuam retornando **429**, inclusive no cenário de contaminação de `Object.prototype.max` descrito pelo aviso de segurança. Não executar a simulação contra a API de produção.
- Reexecutar os percursos locais de inscrições, acesso/senha, convites, mensagens e dashboard em computador e celular, com serviços simulados: preservar campanha e filtros na URL, retorno após login, cópia de links, abertura do WhatsApp, troca de campanha e proteção de alterações não salvas.
- Conferir tipos, compilação, inicialização da hospedagem e o commit efetivamente publicado. Esta atualização não exige SQL ou migração do banco. Após a publicação, verificar os pacotes da compilação ativa; o painel de vulnerabilidades pode continuar apresentando os dados da varredura anterior até a próxima análise da Hostinger.

## Cartaz inicial e inscrições de campistas — 25/11/2026

- Conferir a nova arte inteira, sem corte: proporção 1024 × 1536, WebP de 720/1024 pixels e JPEG de alternativa. As URLs novas de imagem e estilo devem evitar o cartaz anterior em cache.
- Conferir a arte original no centro e a continuação do céu e da paisagem até as bordas em 1024 × 768, 1366 × 900, 1920 × 1080 e 2560 × 1080. Não deve haver textos ou botões duplicados junto às bordas do retrato. Em celulares de 390/320 pixels e orientação horizontal menor que 1024 pixels, manter a imagem vertical e não baixar o panorama.
- Conferir o link transparente sobre **QUERO ME INSCREVER**, na parte inferior da arte. Não duplicar o texto visualmente. Verificar brilho no hover, foco visível por teclado e toque mínimo de 44 pixels, sem cobrir as demais informações. A preferência de movimento reduzido deve remover as transições.
- Acionar por mouse, toque e Enter: abrir o Google Forms informado em nova aba, mantendo o cartaz e sem vínculo `window.opener`. Nos testes automatizados, interceptar o destino externo para não acessar nem enviar o formulário real.
- Conferir música, foco visível, ausência de rolagem horizontal e registro agregado de visita/clique sem cookies ou identificação do visitante. Simular falha no áudio: seu aviso não deve cobrir nem interceptar o botão de inscrição. Os fluxos internos, as campanhas e suas pausas permanecem independentes deste acesso ao Forms.

## Gestão de campistas por campanha — 24/11/2026

Preparação: aplicar o SQL 22 inteiro antes da nova API em uma base de teste com inscrições. Reaplicar para conferir idempotência. A etapa não inclui pausa operacional, alteração de flags, preenchimento de inscrições ou envio de avisos. A base gradual de produção recebe somente a etapa correspondente, conforme [o guia da atualização](../deploy/supabase/ATUALIZACAO_22_CAMPISTAS.txt).

| Percurso                                                                           | Resultado esperado                                                                                                                                                                      |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Abrir inscrições de servos e depois campistas no mesmo evento                      | Lista/cards e ações preservados; cada público consulta seus departamentos ou equipes e conserva evento/campanha na URL.                                                                 |
| Criar equipe campista, editar capacidade e excluir equipe cadastrada por engano    | Equipe pertence à campanha atual; nomes, limites, ocupação e bloqueios de exclusão são respeitados. Departamentos de servos permanecem intactos.                                        |
| Aprovar/alocar em paralelo, trocar ou limpar uma alocação                          | Capacidade da campanha/equipe é revalidada; sem reserva em indicação anterior ao aceite; confirmação continua sujeita às exigências atuais.                                             |
| Tentar usar departamento de servo, equipe de outra campanha ou outra organização   | API e banco recusam o vínculo; decisão anterior, vagas e histórico permanecem consistentes.                                                                                             |
| Filtrar equipe, sem equipe, pesquisa e situação, inclusive fora da primeira página | Resultado completo filtrado antes da paginação; mudança de público não mantém seleção incompatível nem exibe dados do contexto anterior.                                                |
| Abrir ficha, revisão e área pessoal de campista alocado                            | Mesma equipe normalizada em todos os locais, sem expor campos internos; dados, correções, saúde, termos e responsável preservados.                                                      |
| Salvar modelos diferentes para servos e campistas do mesmo evento                  | Conteúdo e revisão independentes; o endpoint antigo de mensagens continua atendendo servos. CAMPER mantém nome/primeiro nome e um único link obrigatórios; equipe é opcional.           |
| Preparar WhatsApp com `{{equipe}}` ou seu alias `{{departamento}}`                 | Modelo campista resolve a equipe atual ou “A definir pela organização”; padrão sem texto de serviço/equipe; e-mail e envio continuam explícitos.                                        |
| Responder convite de campista e conferir menor de idade                            | Vou participar/Não irei preservados; espiritualidade não aparece para campistas. Autorização e confirmação administrativa mantêm regras próprias.                                       |
| Conferir gráficos em Todos/Servos/Campistas e clicar em nomes de equipe iguais     | Capacidade/ocupação separadas e atalhos com campanha proprietária; campista não ocupa vagas de servo. Totais, candidatos que vão participar e respostas históricas permanecem corretos. |
| Testar organizador, secretaria, Saúde e outra organização                          | Mesmas permissões de cadastro, decisão, mensagens, listagem e dashboard; nenhuma ampliação de acesso a dados protegidos.                                                                |
| Recolher com EVENTS_ENABLED=false e CAMPER_REGISTRATIONS_ENABLED=false e reiniciar | Servos continuam na liberação aprovada; equipes, mensagens, alocações e respostas campistas são preservadas. Reativação não requer recriar tabelas.                                     |

Automação: `npm run test:database` usa somente bancos descartáveis e confere SQL manual/migrations. `scripts/browser-event-dashboard-check.mjs` verifica computador e celulares de 390/320 px, com equipes/departamentos separados e serviços fictícios; `scripts/browser-review-registrations-check.mjs` e `scripts/browser-event-messages-check.mjs` cobrem gestão e mensagens. Preservar os demais percursos e registrar a validação final antes da publicação.

## Dashboard do evento na organização

- Conferir os gráficos **Situação das inscrições** e de ocupação, com barras clicáveis por mouse, teclado e toque. A ocupação apresenta departamentos para servos, equipes para campistas e ambos em Todos; cada linha indica seu público. Quantidades e proporções dos estados devem seguir a campanha selecionada; clicar deve abrir evento/campanha/situação corretos, incluindo recusadas e canceladas.
- Conferir equipes/departamentos com aceitos/confirmados alocados e indicações sem reserva. O gráfico conta somente as vagas ocupadas da campanha proprietária; o atalho abre todas as suas inscrições, com aceitos e confirmados primeiro, inclusive a partir de Todos. Capacidade e ocupação de campistas não são compartilhadas com departamentos de servos.
- Conferir capacidade não definida, zero, ocupação excedente, evento sem departamentos, estrutura indisponível e nomes longos. Não pode haver divisão por zero, porcentagem inválida, dados antigos de outro evento ou rolagem horizontal no celular. Valores e rótulos não devem depender somente da cor.
- Abrir **Visão geral** sem seleção e conferir a escolha de evento publicado em andamento, próximo evento e edição anterior, incluindo a virada de data em Brasília. Rascunhos e cancelados só devem abrir por escolha manual. Conferir organização sem eventos.
- Trocar **Evento** e **Campanha**, atualizar a página e voltar pelo navegador. A seleção deve permanecer na URL; durante uma troca, números de outra edição não podem aparecer como se fossem do novo evento.
- Conferir os cinco indicadores com todas as situações administrativas e inscrições nativas/importadas: total inclui recusadas/canceladas; Aceitos inclui somente Aceita; Vagas confirmadas e Vou participar continuam separados. Rascunhos e linhas de importação pendentes ficam de fora.
- Abrir cada indicador e comparar o número com o total da listagem, usando mais de 20 registros. Verificar evento/campanha, filtro correto, ausência de pesquisa/departamento antigos e inclusão de encerradas para Inscritos/Recusados.
- Conferir respostas positivas vencidas e de eventos concluídos, ignorando avisos revogados e candidaturas que deixaram de estar aceitas/confirmadas. Estrutura de respostas ausente deve exibir indisponibilidade, nunca zero artificial.
- Conferir atualização manual, a cada 30 segundos apenas com a página visível e ao retornar. Validar falhas de consulta, nova tentativa, eventos sem inscrições e navegação durante uma resposta atrasada.
- Testar organizador e secretaria nos modos completos e de servos, perfil Saúde, outra organização e campistas ainda não liberados. Conferir cards compactos no computador e em duas colunas no celular, sem rolagem horizontal.

O percurso `scripts/browser-event-dashboard-check.mjs` usa somente pessoas, sessão e serviços fictícios. A suíte da API usa uma base PostgreSQL descartável própria. Consulte [Dashboard do evento na organização](dashboard-da-organizacao.md).

## Edição simplificada das fichas

- Como organizador, abrir uma ficha nativa e uma importada e usar **Editar ficha** no próprio modal. Corrigir nome, telefone, contato e respostas gerais; usar **Salvar alterações** e conferir a lista, a ficha e **Histórico e vínculo → Edições da ficha**. Não deve haver campo de justificativa manual nem seção separada de correções.
- Conferir **Cancelar**, Escape, fechamento e navegação com alterações não salvas. Uma falha ou conflito de versão deve preservar o texto digitado. Uma atualização em segundo plano não deve apagar a edição.
- Conferir autor, data e valores anteriores/novos no histórico. Salvar sem mudança não cria edição. Uma correção de pessoa compartilhada não deve alterar outra inscrição; importação posterior deve preservar a correção e os originais.
- Validar máscaras e catálogos, os limites de preferências das fichas nativas e as preferências importadas acima de três. Corrigir e limpar e-mail de contato não muda o e-mail original, o login ou o vínculo de conta.
- Conferir que saúde, foto, aceites, decisões, vagas e respostas de presença não são editados nesse formulário. Nome/nascimento/CPF já presentes no termo do responsável permanecem protegidos; nascimento que passa a exigir responsável numa ficha nativa confirmada exige reabrir análise.
- Secretário, saúde e usuários de outra organização não podem editar. Conferir computador e celular, ausência de rolagem horizontal, retorno da consulta após salvar e atualização dos avisos sem envio automático.

O percurso `scripts/browser-registration-corrections-check.mjs` utiliza somente dados e serviços fictícios. A base de correções é separada da base de importações nos testes com PostgreSQL. Consulte também [Edição das fichas pela organização](correcoes-de-fichas.md).

## Filtro de equipe/departamento — 12/11/2026

- Nos filtros de inscrições do computador e celular, conferir **Equipe/departamento** com **Todos**, **Sem departamento** e os departamentos do evento. Selecionar um departamento deve incluir tanto indicações sem reserva quanto alocações já aprovadas, sem alterar vínculos ou decisões.
- Combinar equipe com pesquisa, ordenação, participação no acampamento, espiritualidade e demais filtros. A opção **Sem departamento** deve mostrar somente candidaturas sem vínculo, excluindo também quem já possui departamento apenas indicado.
- Alterar equipe na página 2 deve retornar à página 1; o resultado completo deve ser filtrado antes de paginar. Conferir `team` na URL e a manutenção após recarregar. Mudar equipe preserva os demais filtros; **Todos** e **Limpar filtros** removem a seleção sem apagar a pesquisa.
- Conferir eventos sem departamentos, resultado vazio e isolamento entre eventos/organizações. Selecionar equipe não consulta cada ficha individualmente nem envia mensagens. Verificar leitura e toque no celular e ausência de rolagem horizontal.

Verificação aprovada no computador (1536 × 1000) e celulares de 320, 390 e 430 px. O percurso `scripts/browser-review-registrations-check.mjs` usa 25 pessoas fictícias para verificar departamentos indicados/alocados, ausência de vínculo, filtros combinados, retomada, limpeza e paginação, preservando os fluxos anteriores. Capturas inspecionadas em `.local/screenshots/review-team-filter-*.png`. Nenhum dado de produção ou mensagem real foi utilizado.

## Respostas ao convite na ficha e filtros — 12/11/2026

- Na ficha do participante, abrir **Participação e respostas** e conferir **Respostas ao convite**. As duas perguntas devem aparecer juntas: participação no acampamento (**Vou participar / Não irei / Não respondeu**) e, quando configurada, participação na espiritualidade (**Sim / Não / Não respondeu**). Conferir a data da espiritualidade e as datas de resposta; ausência de resposta não pode virar uma negativa.
- Nos filtros de inscrições, testar **Participação no acampamento** e **Espiritualidade**, com **Todos**, **Não respondeu**, **Sim** e **Não**. Combinar as duas perguntas com pesquisa, ordenação e demais filtros. O resultado precisa satisfazer ambos os filtros, incluindo a combinação sem resposta nas duas perguntas e uma pergunta respondida com a outra pendente.
- Confirmar que os filtros são aplicados ao conjunto completo antes da paginação. Alterá-los na página 2 deve retornar à página 1; preservar pesquisa e ordenação, gravar ambos na URL e manter a escolha após recarregar. Limpar deve remover os dois filtros sem apagar a pesquisa.
- Testar aviso ausente, vigente e revogado; respostas de outro encontro não respondem a espiritualidade atual. Campistas e eventos sem espiritualidade configurada não devem aparecer como pendentes dessa pergunta. O filtro do acampamento deve distinguir resposta negativa de ausência de resposta vigente.
- Conferir os filtros no computador e na janela de filtros do celular, com nomes acessíveis, seleção simples, resultado vazio, respostas da ficha e ausência de rolagem horizontal. A consulta da ficha e dos filtros não envia mensagens nem altera respostas.

Verificação aprovada no computador (1536 × 1000) e celulares de 320, 390 e 430 px. O percurso `scripts/browser-review-registrations-check.mjs` utiliza serviços e pessoas fictícias, incluindo 25 candidaturas para conferir paginação, preservando os fluxos existentes. As capturas ficam em `.local/screenshots/review-response-filters-*.png` e `review-invitation-answers-*.png`. Nenhum dado de produção ou mensagem real foi utilizado.

## Confirmação de participação e espiritualidade — 12/11/2026

- Abrir o link pessoal de um servo do 3º FAC. Conferir a ordem: explicação, **Vou participar / Não irei**, pergunta **Você participará da espiritualidade do dia 14/11/2026 às 14:00 horas?**, **Sim / Não** e orientação final. A data e o horário devem seguir Brasília, inclusive em aparelhos configurados em outro fuso.
- Cada clique registra somente a pergunta escolhida, sem botão adicional de salvar. Responder **Sim** à espiritualidade não confirma participação no acampamento. Recarregar preserva a seleção sem enviar nova resposta; trocar para **Não** mantém a independência. Responder **Não irei** ao evento não apaga a resposta da espiritualidade.
- Manter os dois botões de cada pergunta visíveis, indicar a opção escolhida e impedir cliques repetidos enquanto salva. Conferir operação por teclado e toque, leitura do grupo/pergunta e ausência de rolagem horizontal no computador e celular.
- Em convites sem configuração de espiritualidade, não exibir essa pergunta nem seus botões. A confirmação normal continua funcionando. Conferir também a resposta já registrada, falha de rede e link inválido/expirado.
- A página não mostra prazo de resposta, texto **Responda até**, **Pode alterar até** nem data de expiração. A validade continua sendo aplicada pelo servidor: um link expirado permanece bloqueado e orienta procurar a organização.

Verificação automatizada aprovada no computador (1440 × 1000) e celular (390 × 844), com pessoas e serviços fictícios, sem enviar WhatsApp ou e-mail. O percurso `scripts/browser-event-messages-check.mjs` preserva os testes existentes do editor de mensagens e verifica a data de Brasília com aparelhos em fusos de Los Angeles e Tóquio. Capturas públicas em `.local/screenshots/decision-response-spirituality-*.png`, `decision-response-independent-answers-*.png` e `decision-response-without-spirituality-*.png`.

## Ficha do participante recolhível — primeira entrega

- Abrir a ficha pela lista e pelos cards em computador e celular. O resumo inicial deve mostrar somente foto quando disponível, nome uma única vez, protocolo, evento, campanha, situação, departamento e presença. Telefones, CPF, endereço, respostas, contatos, dados do responsável, originais importados e histórico não podem ficar visíveis inicialmente.
- Conferir as seções **Dados pessoais e contato**, **Participação e respostas**, **Contato de emergência**, **Responsável e autorização** quando aplicável, **Departamento e decisão**, **Convite e presença**, **Importação e pendências** quando importada e **Histórico e vínculo**. Todas começam recolhidas; abrir/recolher por mouse, toque e teclado. A ação **Ver informações pendentes** deve abrir e focar a seção de importação.
- Digitar uma decisão ou vínculo, recolher e reabrir a seção: a edição deve permanecer. Recolher não salva, descarta ou troca dados. Fechar a ficha com alterações continua pedindo confirmação; Escape e retorno do foco ao acionador devem funcionar.
- Nos avisos do candidato e do responsável, conferir WhatsApp com ícone branco em botão verde quadrado e cópia de link como ação separada. O link não deve ser exibido inicialmente. Se a cópia automática falhar, mostrar **Exibir link para copiar manualmente** e revelar o campo somente após essa ação explícita. Texto da mensagem também exige **Ver mensagem**; pode ser ocultado novamente.
- **Renovar link** deve explicar que o anterior será invalidado e oferecer **Confirmar renovação** ou **Manter link atual**. Pedir/cancelar a renovação não faz POST; confirmar a renovação executa uma única ação. Abrir WhatsApp, copiar ou revelar dados não confirma presença nem registra envio automaticamente.
- Verificar resumos de pendência/autorização, dados ausentes, pessoas menores, permissão da secretaria e saúde; esta reorganização não amplia acesso nem cria novas autorizações. Testar viewport de 320, 390 e 430 px, ausência de rolagem horizontal e leitura com informações longas.

Escopo desta primeira entrega: redução da exposição visual e organização das ações. Os contratos existentes da API continuam sendo utilizados e podem carregar dados completos da ficha e dos avisos mesmo quando uma seção está recolhida. A minimização dos dados retornados, carregamento sob demanda e demais mudanças de privacidade da API ficam para a segunda fase; ocultação na interface não deve ser apresentada como proteção do payload de rede.

Verificação: percurso com serviços e pessoas fictícias aprovado no computador e nas telas de 320, 390 e 430 px. Conferidos resumo inicial, seções fechadas e dados ocultos, abertura intencional, estado da edição ao recolher, ação de pendências, autorização de menor importado, confirmação da renovação e cópia manual explícita. Capturas em `.local/screenshots/review-detail-collapsed-*.png`, `review-detail-expanded-*.png` e `review-import-pending-section-*.png`. Nenhum dado de produção ou envio real de mensagens foi utilizado.

## Validação do modelo de mensagem — 11/11/2026

- Colar no editor um texto com `{{primeiro_nome}}` e `{{link}}`, com o nome do acampamento e as datas escritos de forma fixa e sem `{{evento}}` ou `{{validade}}`. Conferir que Salvar permanece disponível e grava o texto exatamente como editado, sem acrescentar esses campos opcionais.
- Remover nome e link para verificar a lista dos dois campos obrigatórios. Usar **Adicionar informações obrigatórias** e conferir que apenas a edição é completada, preservando o texto existente e as variáveis. Revisar a prévia fictícia e salvar; conferir revisão atualizada, conteúdo persistido com os marcadores e aviso de sucesso. As opções de inserir evento e validade continuam disponíveis para uso opcional.
- Conferir aviso de alterações não salvas; erro de conteúdo mantém o texto e não oferece recarga desnecessária. Em conflito 409, recarregar o modelo salvo continua disponível. Campos obrigatórios vindos da API e fallback de compatibilidade devem funcionar.
- As variáveis são esperadas no modelo e são substituídas quando a aplicação prepara a mensagem do candidato. Copiar o texto do editor não realiza essa substituição. Esta entrega não altera o funcionamento do WhatsApp nem envia mensagens automaticamente.

Verificação: testes de validação/salvamento com banco descartável, testes da interface, tipos e compilação. Não há SQL novo ou alteração do modelo salvo em produção.

## Lista e Cards no computador — 11/11/2026

- Em tela horizontal com pelo menos 1280 px, abrir um evento e usar **Lista / Cards** ao lado das abas. Lista mantém a tabela; Cards reaproveita os cartões compactos do celular. O seletor deve continuar disponível sem resultados e durante recarregamento.
- Conferir a grade automática com várias linhas: cartões com pelo menos 300 px e intervalo de 12 px. Nas larguras testadas, 1366 px comporta três colunas, 1600 px quatro e 1920 px cinco; telas mais largas podem comportar mais. Não reduzir os controles nem gerar rolagem horizontal para caber mais cartões.
- Alternar preserva pesquisa, filtros, ordenação, página e ficha selecionada. A URL usa `exibicao=lista` ou `exibicao=cards`; atualizar, compartilhar e voltar aos eventos preserva a escolha. Não há consulta adicional da API só para mudar a apresentação.
- Diminuir a janela ou usar orientação vertical oculta o seletor e mantém a apresentação adequada à tela; voltar à tela horizontal grande restaura a preferência do endereço. No celular, os cartões permanecem ativos sem seletor.
- Nos dois modos, verificar departamento, decisão, pendências, abertura da ficha, cópia, WhatsApp, aviso antes do aceite e presença. Preservar foco, proteção de alterações não salvas e permissões. A apresentação em cards deve ser anunciada como lista, sem duplicar controles.

Verificação: testes da interface e tipos aprovados, compilação concluída e percurso no navegador em desktop e celulares de 320, 390 e 430 px. As verificações de grade usam candidatos fictícios em mais de uma linha. Não há alteração na API, no banco ou nas regras de candidatura.

## Densidade da gestão no celular — 11/11/2026

- Conferir cabeçalho, menu da organização e abas compactos; nomes de candidatos em 14 px e rótulos menores. O ícone de pendências fica depois do nome, com desenho de 16 px e área de toque ampliada no celular.
- Cada cartão mantém departamento, decisão e convite, com o ícone da ficha no canto superior direito. O nome e as pendências não podem se sobrepor ao botão, inclusive com nomes longos. Decisão, convite/presença, WhatsApp e cópia ficam na mesma linha, com as quatro áreas de toque alinhadas. O departamento selecionado não é repetido abaixo do dropdown. Os botões usam ícones e nomes acessíveis.
- Conferir controles com toque de 44 px, pesquisa nomeada para leitores de tela e sem rolagem horizontal. Campos editáveis preservam texto de 16 px. Filtros, ficha e mensagens também usam espaçamentos menores.
- Antes do aceite, não exibir a orientação permanentemente. Tocar no WhatsApp mostra o pequeno aviso **Disponível após o aceite**, sem abrir aba, consultar o aviso ou registrar envio. Conferir teclado, fechamento por Escape, perda de foco, toque fora e tempo; depois do aceite, o compartilhamento continua normal.

Validação: compilação e 27 testes da página aprovados. O percurso no navegador passou em desktop e telas de 320, 390 e 430 px, verificando nome, altura dos cartões, alinhamento das ações e limites de toque. Capturas de densidade são feitas no topo da página para evitar deslocamento visual da busca fixa. Sem alteração de banco ou regras de decisão.

## Compartilhar convites pela lista — 11/11/2026

- O botão verde de WhatsApp abre diretamente uma nova aba com a conversa e a mensagem personalizada do evento, sem abrir modal. Não envia a mensagem nem registra envio automaticamente.
- O botão de copiar ao lado copia o link curto do candidato; quando indisponível, usa o link completo. Não altera o indicador de convite. Se a área de transferência for bloqueada, exibe um campo para cópia manual.
- Depois de abrir a conversa, **Marcar como enviado** na própria linha registra o envio e atualiza o indicador. Um convite renovado ou uma decisão desfeita exige abrir a nova conversa antes de registrar o envio.
- O indicador **Enviar convite / Aguardando confirmação / Presença confirmada** mantém acesso ao modal com renovação, e-mail e histórico. Links expirados ou encerrados não são compartilhados automaticamente.
- Conferir desktop e celular de 320, 390 e 430 px: WhatsApp e cópia lado a lado, controles acessíveis, erros na linha e ausência de rolagem horizontal. Verificar bloqueio de nova aba, telefone ausente e erro de rede. A cópia permanece disponível quando não houver telefone válido.

Verificação desta entrega: testes da interface, tipos e compilação aprovados. Percurso automatizado no navegador passou em desktop e celulares de 320, 390 e 430 px com serviços simulados. Cópia durante o clique e cancelamento de consultas possuem testes específicos; validar também em iPhone físico. Não há alteração de banco nem envio real de mensagens nos testes.

## Corrigir decisões — 11/11/2026

- Em análise pode voltar para Recebida; Aceita, Confirmada, Lista de espera, Recusada e Cancelada podem voltar para Recebida ou Em análise, pela lista e pela ficha.
- Ao voltar, conferir motivo/autor/histórico, liberação da vaga e manutenção do departamento existente apenas como indicação sem reserva. Voltar de recusa/cancelamento não restaura departamento apagado.
- O aviso anterior, inclusive de recusa, deixa de aceitar acesso/resposta. Um novo aceite cria convite novo e exige nova presença; a correção não envia mensagens automaticamente.
- Respostas, origem, pendências, consentimentos e assinatura do responsável permanecem preservados. Reaprovar reconfere capacidade: outra pessoa pode ter ocupado a vaga liberada.
- Reabertura de eventos cancelados/concluídos, usuário sem permissão e outra organização continuam bloqueados. Conferir pesquisa/filtros ao reabrir uma candidatura antes oculta.

Validação: tipos e compilação aprovados; percurso completo no navegador em desktop e telas de 320, 390 e 430 px verificou o retorno a Recebida, passagem para Em análise, indicação sem reserva, bloqueio do convite anterior e novo aceite sem reutilizar presença. A suíte com PostgreSQL descartável verifica capacidade concorrente, histórico, respostas/aceites preservados e revogação mesmo sem o segredo de envio configurado. Nenhum SQL adicional necessário.

## Confirmação de importados com pendências — 11/11/2026

- Aceitar e alocar uma candidatura importada incompleta. Sem presença respondida no aviso ativo, a confirmação continua bloqueada. Após a resposta, confirmar a vaga com pendências: não deve exigir foto, saúde ou aceite atual, nem criar essas evidências.
- Repetir com menor importado sem termo: permite confirmar a vaga e mantém **Autorização do responsável pendente: obrigatória antes do evento** no aviso de pendências. Um menor inscrito pela ficha nativa continua exigindo a assinatura.
- Conferir que capacidade concorrente, departamento, situação do evento e permissões continuam verificados.
- A lista mostra uma pequena exclamação depois do nome em vez de repetir Complementação pendente. Abrir por mouse, toque e teclado mostra as pendências atuais; fechar devolve foco. Candidatura sem pendências não mostra exclamação.
- WhatsApp de importado aceito/confirmado com pendências abre diretamente a conversa em nova aba. Abrir conversa não registra envio. Quando expirado, orienta acessar a renovação pelo indicador de convite sem criar avisos ou enviar mensagens automaticamente.
- A listagem carrega o estado da autorização em lote e mantém compatibilidade quando o módulo do responsável não está instalado. Não deve expor dados de saúde nem credenciais novas.

A página de complementação fica para uma próxima entrega. Prazo escolhido para os futuros links: **15 dias com renovação**. Não gerar links de complementação nem anunciar que já estão disponíveis.

Verificação desta entrega: suítes completas da API/interface aprovadas com PostgreSQL descartável, incluindo confirmação de adulto/menor importado, ausência de aceites, assinatura existente, vagas e proteção das inscrições nativas. Compilação e tipos aprovados; percurso no navegador passou em desktop e telas de 320, 390 e 430 px, com ícone de pendências e WhatsApp disponível após confirmar. Não há SQL novo a executar.

## Inscrições por evento — revisão de 11/11/2026

Ajuste de usabilidade no celular: o menu da organização fica recolhido nesta página; busca permanece visível e os demais controles ficam em **Filtros e ordenação**, com aplicação imediata e retorno por **Ver inscrições**. O botão **Limpar filtros** preserva o texto da pesquisa. Os cartões têm ações nomeadas **Ficha**, **WhatsApp** e **Copiar link**; o departamento permanece no dropdown e há orientação quando o envio não está disponível. Campos usam 16 px e alvos de toque de pelo menos 44 px; modais respeitam as áreas de segurança da tela.

No teste de navegador, conferir larguras de 320, 390 e 430 px, além do desktop: primeiro departamento acessível na primeira tela, menu recolhível, filtros sem controles duplicados, ordem/filtros preservados ao fechar, pesquisa fixa durante a rolagem, nomes longos de departamento, ficha/convite, navegação sem rolagem horizontal e retorno de foco. Em aparelho físico, conferir o teclado e o seletor nativo de opções; a emulação automatizada não reproduz o teclado do iPhone.

Validação do ajuste móvel: 266 testes da interface aprovados; verificação de tipos e compilação aprovadas. O percurso completo de inscrições passou em desktop e nas três larguras móveis, incluindo a pesquisa fixa durante rolagem e a proteção de alterações ao fechar a ficha. A primeira seleção de departamento fica acessível na primeira tela nos tamanhos testados. Nenhuma alteração no banco ou nas regras de negócio.

Esta revisão organiza a gestão por cards de evento e abas. Não exige SQL novo. Os itens históricos abaixo mantêm as datas de suas entregas; não representam comprovação da versão atualmente publicada.

| Percurso                                                   | Resultado esperado                                                                                                                       |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Abrir Inscrições e selecionar um evento                    | Cards com miniatura, nome, período, situação e quantidade; abre a aba Inscrições apenas desse evento                                     |
| Trocar para Departamentos e vagas                          | Criação, capacidade, ocupação e exclusão mantêm permissões e bloqueios existentes                                                        |
| Pesquisar por trecho, maiúsculas ou nome sem acento        | Filtro aplicado a todos os registros, antes da paginação, com total coerente                                                             |
| Ordenar A–Z, Z–A, Ordem de inscrição e Aceitos primeiro    | Ordenação global estável; data original válida das importadas é usada antes da data de criação                                           |
| Usar o olho e Mais filtros                                 | Recusadas/canceladas inicialmente ocultas; campanha, situação, origem e complementação continuam disponíveis                             |
| Atualizar, voltar e abrir link antigo com evento/inscricao | Contexto na URL é preservado; ficha abre mesmo fora da página atual e sem evento na URL                                                  |
| Escolher departamento antes da aprovação                   | Mostra indicação sem reserva; não altera vagas ocupadas; pode escolher departamento lotado                                               |
| Aceitar diretamente Recebida com indicação                 | Registra motivo padrão, autor e histórico; reserva se houver espaço, caso contrário mantém situação e mostra erro                        |
| Iniciar análise, entrar em espera, recusar e cancelar      | Análise/espera preservam indicação; apenas aceitos/confirmados ocupam; recusa/cancelamento limpam vínculo                                |
| Limpar departamento e disputar a última vaga               | Limpeza permitida antes da confirmação final; confirmada exige departamento; concorrência não excede capacidade                          |
| Aceitar ou recusar e recarregar ficha/lista                | Prepara aviso sem disparar e-mail automaticamente                                                                                        |
| Abrir WhatsApp e retornar sem marcar envio                 | Indicador permanece amarelo; só Marcar como enviado muda para azul                                                                       |
| Enviar e-mail explicitamente                               | Sucesso muda para azul; falha/ausência de contato é explicada sem apagar a decisão                                                       |
| Confirmar presença pelo link pessoal                       | Indicador fica verde após atualização; não confirma participação final nem ignora pendências ou responsável                              |
| Expirar/renovar convite e alterar departamento             | Expiração tem orientação própria; renovação é explícita; mensagem usa departamento atual                                                 |
| Abrir e fechar ficha por ícone, Escape e teclado           | Modal com foco/retorno correto, foto, versão, originais, correções, histórico, vínculo e termos; pede confirmação com edições não salvas |
| Usar celular e conta de secretaria/outra organização       | Cards sem rolagem horizontal; permissões e isolamento conservados; dados de saúde não são ampliados                                      |

Automação do percurso: `npm run test:browser:reviews`, com a interface local disponível em `http://127.0.0.1:5174` (ou `PREVIEW_URL`). Usa apenas pessoas, sessão e serviços fictícios, bloqueando destinos externos. Capturas em `.local/screenshots/review-*.png`. A listagem deve carregar resumos em lote, sem buscar ficha/aviso por linha e sem expor links pessoais.

Validação desta revisão: 363 testes da API e 261 da interface aprovados com PostgreSQL descartável, mais dois testes direcionados do resumo de avisos. Tipos, compilação e inicialização compatível com a Hostinger aprovados. Percursos de inscrições em desktop/celular e regressão completa da ficha de servos aprovados com serviços simulados. Publicação no GitHub/Hostinger autorizada após os testes; a publicação automática já estava configurada para `fortmetais/eventos`, branch `main`.

## Importação guiada de candidaturas — primeira entrega

Preparação: aplicar SQL 16 após 06/13 no ambiente de teste. Preservar o CSV real fora do Git. Usar candidatos sintéticos para incorporar, aprovar e reservar vagas.

| Percurso                                    | Resultado esperado                                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Abrir Cadastros anteriores                  | Escolher entre candidaturas de evento e base antiga de autopreenchimento; modo antigo preservado |
| Enviar CSV/Excel, fechar e retomar          | Destino, conteúdo, associações e revisão permanecem salvos                                       |
| Associar as 18 colunas                      | Todas exigem decisão, inclusive histórico; pergunta oculta não perde original                    |
| Converter valores em lote                   | Mostra ocorrências; correção individual não é apagada silenciosamente                            |
| Nascimento/telefone inválido                | Linha não pode ser incorporada; outras linhas continuam revisáveis                               |
| Mais de três equipes antigas                | Todas as preferências reconhecidas são preservadas; sem alocação automática                      |
| Confirmar parte das linhas                  | Cria somente selecionadas prontas; lote parcial pode ser retomado; repetir não duplica           |
| Reenviar arquivo alterado/reordenado        | Compara com candidaturas existentes; atualização exige escolha explícita                         |
| Revisar em duas abas                        | Segunda edição desatualizada recebe conflito; nenhuma correção é perdida                         |
| Aprovar/alocar importada incompleta         | Reserva vaga com capacidade existente; após presença, permite confirmar mantendo pendências      |
| Abrir detalhe sem foto/e-mail/saúde/aceites | Exibe ausência, origem, original e pendências sem erro ou dados inventados                       |
| Confirmar importação                        | Não cria conta, aceite, saúde, foto nem envia avisos                                             |
| Consultar outra organização                 | Acesso negado; consulta pública não recebe as novas candidaturas                                 |

Segunda entrega: recuperação por conta, comprovação e complementação permanecem fora deste teste operacional. Guia: [importação de candidaturas](importacao-candidaturas.md).

Revisão de 11/10/2026. Este roteiro verifica o percurso da organização até a participação no evento e distingue recursos disponíveis no site, recursos bloqueados pela publicação e alterações que ainda estão somente no desenvolvimento.

Atualização de 29/10/2026: o botão do cartaz passa a mostrar **INSCRIÇÕES PARA SERVOS ENCERRADAS**, desativado e sem link para o Google Forms. Publicação autorizada pelo usuário em 29/10/2026.

**Conclusão da análise:** o fluxo principal já está implementado. A versão local libera inscrições públicas, respostas de presença e autorização do responsável mesmo com o cartaz no início; mantém os controles de período, ficha publicada e tokens. O site publicado ainda usa a versão anterior com bloqueio desses caminhos. Autorização do responsável, ficha completa da organização, edição de eventos publicados e funções cadastráveis estão no código local; a sincronização com a Hostinger aguarda solicitação do usuário.

## Situação atual

| Área                    | Situação encontrada                                                                                             | O que falta verificar ou concluir                                                                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Página inicial          | Cartaz, música e favicon; aviso INSCRIÇÕES PARA SERVOS ENCERRADAS                                               | Conferir texto legível e botão sem ação em computador e celular após a publicação                      |
| Acesso e perfil         | Login por e-mail, senha, recuperação, perfil e câmera publicados                                                | Confirmar novos links no domínio correto, persistência da foto e câmeras físicas                       |
| Organizações e convites | Cadastro, membros, papéis, aceite e revogação implementados                                                     | Repetir o convite real com uma conta nova e conferir a atualização de Aguardando aceite                |
| Eventos e departamentos | Cadastro, períodos independentes, arte, departamentos e vagas implementados; estrutura pronta no site           | Percurso manual do organizador, imagem real e horários                                                 |
| Ficha de servos         | Modelo, publicação e versionamento implementados; estrutura pronta no site                                      | Comparar a ficha do evento com os requisitos desejados e testar o preenchimento público em homologação |
| Inscrição pública       | Liberada localmente no modo com cartaz; bloqueada no site atual                                                 | Executar percurso local com dados de teste e publicar somente quando solicitado                        |
| Avaliação e vagas       | Decisões, histórico, alocação e limites implementados                                                           | Executar com candidaturas de teste, inclusive duas pessoas disputando a última vaga                    |
| Avisos e presença       | E-mail, mensagem pronta de WhatsApp, recusa e confirmação implementados; página de resposta liberada localmente | Validar entrega real e publicar quando solicitado                                                      |
| Campistas e vitrine     | Código existente na versão completa; etapa atual desabilitada                                                   | Disponibilizar a versão completa para homologação e configurar/publicar a ficha de campistas           |
| Saúde e histórico       | Permissões por evento, separação dos dados e vínculos ao perfil implementados                                   | Conferir papéis e preservação dos dados no percurso real                                               |
| Responsável por menor   | Termo, assinatura e comprovante no desenvolvimento; página liberada e banco local pronto                        | Validar o percurso local e publicar o módulo/estrutura quando solicitado                               |

### Evidência da revisão

- `npm run typecheck`: API e interface passaram.
- Após liberar as rotas públicas no modo com cartaz, a suíte isolada aprovou **203 testes da API e 90 da interface**, sem testes ignorados; a compilação também passou. A suíte de servos usa agora o mesmo servidor que mantém o cartaz, verificando o percurso público sem gravações em bases existentes ou mensagens reais.
- Após implementar funções por organização, a suíte com PostgreSQL isolado aprovou **190 testes da API**, e a suíte da interface aprovou **88 testes**, sem testes ignorados. O catálogo e seu uso em membros e convites também passaram no navegador em larguras de computador e celular. Esses testes não enviam convites reais.
- `npm test`, com integrações de banco desabilitadas: 91 testes da API e 54 da interface passaram; 70 de integração ficaram ignorados nessa primeira execução.
- `npm run test:database`: **161 testes da API e 54 da interface passaram**, sem testes ignorados. O PostgreSQL foi criado temporariamente, somente para a suíte, e encerrado ao final. Nenhuma base existente foi utilizada.
- Nos testes automatizados, Auth, armazenamento e envio de mensagens utilizam substitutos de teste. Eles não comprovam entrega na caixa de entrada, envio pelo aplicativo WhatsApp ou uso de uma câmera física.
- A captura de foto também foi verificada com câmera simulada no navegador, nas larguras de celular e computador, incluindo cancelamento e liberação da câmera.
- No site publicado, início, login, recuperação e perfil responderam normalmente; o servidor e o banco estavam prontos. Perfil sem autenticação devolveu bloqueio de acesso.
- A prontidão publicada confirmou eventos, fichas de servos, avisos e departamentos. Isso confirma a estrutura disponível, não a aprovação de todo o percurso manual.

Departamentos migrados podem ter vagas ainda não definidas, mesmo com a estrutura pronta. A prontidão dos avisos também não comprova configuração SMTP nem entrega do e-mail; esses pontos são verificados pela rodada real.

A publicação atual usa a versão de acesso para testes mais a correção de câmera. As alterações locais de autorização do responsável não fazem parte dessa publicação. Por isso, um teste local aprovado não deve ser registrado automaticamente como aprovado no site.

Na versão local atual, `TEMPORARY_SITE=true` com `APPLICATION_TEST_ACCESS=true` mantém o cartaz na raiz e libera `/eventos`, `/inscricao/:campaignId`, `/resposta/:noticeId`, `/autorizacao/:authorizationId` e `/api/v1/public/*`. Não abre períodos nem publica fichas automaticamente. Os links de resposta e autorização exigem seus tokens; rascunhos exigem a credencial própria e painéis continuam exigindo login e permissão. O modo isolado `APPLICATION_TEST_ACCESS=false` continua indisponibilizando a API de negócio.

## Onde executar

| Ambiente                   | Endereço e uso                                                                                                                                   | Limites atuais                                                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Site atual                 | [facnsaloanda.com.br/entrar](https://facnsaloanda.com.br/entrar). Acesso, organizações, membros, perfil e preparação administrativa              | A página inicial continua sendo o cartaz. `/inscricao`, `/resposta` e `/autorizacao` não estão liberadas; a API pública de eventos/inscrições está bloqueada |
| Versão local atual         | `/eventos` e links gerados pela organização em `localhost`; para conferir o cartaz com os fluxos, iniciar o servidor compilado no modo de prévia | Usar registros de teste e links completos válidos. A configuração gradual libera servos; campistas depende da versão completa                                |
| Homologação completa       | Ambiente separado com o percurso público liberado e massa de teste                                                                               | Necessário para inscrição, resposta de presença, campistas, saúde e histórico completo                                                                       |
| Homologação do responsável | Versão que inclua o módulo local de autorização e sua estrutura de banco                                                                         | Necessário para os testes M01 a M04; ainda não disponível na publicação atual                                                                                |

Na configuração atual, preparar o período de campistas não libera a ficha de campistas. O editor completo está na versão de eventos habilitados. Alterar somente essa opção também não remove o bloqueio da página temporária: a liberação das rotas públicas precisa fazer parte da preparação da homologação.

Na atualização de 29/10/2026, o botão do cartaz informa **INSCRIÇÕES PARA SERVOS ENCERRADAS** e não abre mais o Google Forms. Para testar a aplicação interna, use o link gerado na ficha de servos ou campistas, no ambiente de homologação.

## Preparação da rodada

**Busca de cidades (somente local):** na identificação da inscrição, digite `loanda` e selecione **Loanda - PR**; teste `sao paulo` sem acento e refine com `SP`. Para municípios de mesmo nome, confira a UF. Teste toque no celular e setas/Enter no computador, sem enviar a ficha ao selecionar. Avance, retorne à identificação e reabra o rascunho para conferir a resposta preservada. Rascunhos antigos com texto livre devem continuar funcionando.

Use endereços de e-mail e números de WhatsApp controlados pela equipe de teste. Identifique organizações, eventos e pessoas fictícias com o prefixo **TESTE**. Não use dados de saúde de pessoas reais na massa fictícia.

Prepare estes acessos:

| Acesso                        | Finalidade                                                             |
| ----------------------------- | ---------------------------------------------------------------------- |
| Administrador da plataforma   | Cadastrar organizações e gerenciar seus responsáveis                   |
| Organizador A                 | Administrar a organização TESTE A                                      |
| Organizador B                 | Administrar a organização TESTE B e verificar isolamento               |
| Secretaria                    | Consultar eventos e candidaturas da organização A                      |
| Saúde                         | Ter autorização explícita para somente um dos eventos da organização A |
| Conta pessoal sem organização | Verificar que um cadastro comum não cria privilégios                   |
| Novo convidado sem conta      | Reproduzir o primeiro acesso e o retorno ao convite                    |

Prepare um evento futuro na organização A, com um segundo evento para verificar isolamento. Para o primeiro, use MANUTENÇÃO: 1 vaga, ANJO: 2 vagas e LÍDER: 1 vaga. Prepare duas candidaturas adultas para disputa de vaga, uma para recusa, uma sem e-mail e, na versão apropriada, uma de menor com responsável.

Execute os testes em Chrome ou Edge no computador, em Android e, se houver disponibilidade, em iPhone. Para câmera, música, assinatura e WhatsApp, registre o resultado separadamente por aparelho. Uma câmera simulada não substitui essa rodada.

## Como marcar o resultado

**P0** é indispensável antes de aceitar inscrições reais pelo sistema. **P1** verifica comportamento e recuperação de falhas. **P2** cobre operação e acompanhamento.

Use **Passou**, **Falhou**, **Bloqueado** ou **Não executado**. Quando uma rota estiver bloqueada pelo modo de publicação, registre **Bloqueado**, com o ambiente, em vez de concluir que o recurso não existe.

Para cada falha, registre o código do caso, aparelho/navegador, papel utilizado, ação, resultado esperado e resultado obtido. Capturas devem ocultar credenciais e dados pessoais. Não copie links completos de sessão ou de confirmação para o registro compartilhado.

## Primeira rodada no site atual

Faça I01 a I03, A01 a A06, O01 a O07, E01 a E06, F01 a F04 e P01 a P04. Essa rodada verifica os recursos acessíveis agora. Os resultados da inscrição pública e da presença permanecem pendentes de homologação completa.

### Página inicial

| Caso | Prioridade | O que fazer                                                                          | Resultado esperado                                                                                                                                                                                       |
| ---- | ---------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I01  | P1         | Abrir o início no computador e celular; conferir o aviso de encerramento             | Cartaz legível, imagem sem corte indevido, favicon da aplicação e botão cobrindo o aviso antigo. INSCRIÇÕES PARA SERVOS ENCERRADAS cabe no botão, que está desativado, sem link nem abertura de nova aba |
| I02  | P1         | Abrir em uma visita nova; usar o ícone de som duas vezes                             | Música tenta iniciar em 30%. Se o navegador bloquear a reprodução automática, clicar no ícone inicia o som; o mesmo ícone permite silenciar e reativar                                                   |
| I03  | P0         | Entrar pelo endereço `/entrar`; depois usar o link do logotipo para voltar ao início | A página de acesso abre sem ser substituída pelo cartaz; ao voltar ao início, o cartaz aparece                                                                                                           |

### Acesso e primeiro cadastro

| Caso | Prioridade | O que fazer                                                                              | Resultado esperado                                                                                                                              |
| ---- | ---------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| A01  | P0         | Sem sessão, abrir perfil e painéis administrativos por endereço direto                   | Solicitar login e preservar o destino; nenhum dado privado aparece                                                                              |
| A02  | P0         | Clicar em Receber acesso por e-mail; abrir somente o e-mail mais recente                 | Remetente `contato@facnsaloanda.com.br`; retorno ao domínio público, sem localhost. O destino final respeita os vínculos da conta               |
| A03  | P0         | Repetir com um endereço que ainda não possua conta                                       | Primeiro acesso por e-mail cria o acesso pessoal conforme o Auth; não concede administração da plataforma nem organização automaticamente       |
| A04  | P1         | Usar Entrar com senha com uma senha correta e outra incorreta                            | Senha correta concede acesso; incorreta mostra orientação sem autenticar                                                                        |
| A05  | P0         | Usar Esqueci minha senha, Enviar instruções e Salvar senha                               | Link abre `/nova-senha` no domínio público. Exige pelo menos 12 caracteres. Nova senha funciona; contexto do convite é preservado quando houver |
| A06  | P0         | Sair da conta e abrir novamente perfil/organização; entrar com conta pessoal sem vínculo | Após sair, as áreas privadas pedem acesso. Conta comum permanece pessoal e não recebe cadastro global de organizações                           |

A tela de acesso oferece **Criar conta com senha**: testar mínimo de 12 caracteres, confirmação, retorno ao convite após confirmar o e-mail, reenvio explícito e limite de tentativas. Contas que já usam acesso por e-mail podem definir senha no perfil ou no convite. Para conta marcada administrativamente com troca obrigatória, testar bloqueio do painel e do aceite do convite, senha pessoal com confirmação, encerramento da sessão e novo login antes de continuar. O teste `scripts/browser-password-access-check.mjs` cobre cadastro e troca obrigatória no computador e no celular, com serviços de acesso simulados e sem enviar e-mails.

### Organizações, convites e membros

CNPJ, razão social, nome fantasia, endereço completo e envio de logotipo estão implementados localmente. Os casos O08 a O10 devem ser executados nessa versão; a publicação na Hostinger aguarda solicitação do usuário. A base existente precisa da atualização aditiva `database/manual/10_ficha_organizacao.sql` antes de receber essa versão.

Funções por organização também estão disponíveis localmente, em **Minha Organização → Funções**. Os casos O11 a O14 devem ser executados nessa versão. A atualização aditiva `database/manual/11_funcoes_organizacao.sql` já foi aplicada ao banco local com backup e preservação dos dados existentes; ainda precisa acompanhar uma futura publicação no banco de produção. Cada função escolhe um perfil de acesso existente: Organizador, Secretaria ou Saúde.

| Caso | Prioridade | O que fazer                                                                                                                                                                                     | Resultado esperado                                                                                                                                                                        |
| ---- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O01  | P0         | Como administrador, Nova organização; preencher nome, tipo, cidade, UF e contato; Cadastrar organização                                                                                         | Organização aparece e os dados persistem ao atualizar. Conta comum não consegue cadastrar uma organização global                                                                          |
| O02  | P0         | Gerir membros e enviar convite; informar endereço de teste e função Organizador; Enviar convite                                                                                                 | Registro fica Aguardando aceite. A tela informa envio por e-mail ou disponibiliza o link para compartilhamento manual                                                                     |
| O03  | P0         | Abrir o convite sem sessão e com endereço ainda sem conta; Entrar para aceitar; concluir o e-mail em outra aba                                                                                  | Voltar ao convite correto. Não aceitar automaticamente nem encaminhar o convidado para cadastrar paróquias                                                                                |
| O04  | P0         | Aceitar convite; voltar à aba que o enviou; Atualizar lista                                                                                                                                     | Convidado entra na organização correta. Aparece uma única vez em Membros e o convite passa a Aceito, deixando de aguardar aceite                                                          |
| O05  | P0         | Testar convite com outro e-mail, revogado, expirado e reutilizado                                                                                                                               | Impedir vínculo indevido. Nenhum desses testes cria um segundo membro. Use convites separados para as variações                                                                           |
| O06  | P0         | Com dois organizadores ativos de teste, suspender um; tentar o acesso com sua sessão aberta. Tentar suspender o último organizador                                                              | Suspenso perde acesso na próxima consulta, mesmo mantendo a sessão. A aplicação impede remover o último organizador ativo                                                                 |
| O07  | P0         | Entrar como Organizador B e acessar endereços da organização A; testar Secretaria e Saúde                                                                                                       | Outra organização não recebe dados nem altera registros. Na etapa atual de servos, Secretaria consulta e o Organizador decide; Saúde exige autorização específica por evento              |
| O08  | P1         | Cadastrar CNPJ válido, razão social, nome fantasia, CEP, rua, número, complemento, bairro, cidade e UF; atualizar a página e editar                                                             | Todos os dados persistem. CNPJ e CEP ficam normalizados; dados complementares são opcionais e organizações antigas continuam editáveis                                                    |
| O09  | P1         | Escolher logotipo JPEG, PNG ou WebP; conferir a prévia, salvar, atualizar e substituir a imagem                                                                                                 | Upload substitui o campo de URL. A imagem inteira e sua transparência são preservadas. Editar sem outro arquivo mantém o logotipo; descartar a seleção também mantém o anterior           |
| O10  | P1         | Informar CNPJ/CEP inválido; tentar imagem corrompida, SVG e arquivo acima de 10 MB; repetir após corrigir                                                                                       | Validação orienta a correção. Falha no envio mantém dados para nova tentativa e não substitui o cadastro/logotipo anteriores; conta comum não tem permissão para upload                   |
| O11  | P0         | Minha Organização → Funções; conferir Organizador, Secretaria e Saúde; criar Coordenação de inscrições com perfil Secretaria; abrir Membros e convites                                          | Função aparece no seletor, com nome e perfil. Nome repetido é recusado na mesma organização, mas permitido em outra                                                                       |
| O12  | P0         | Vincular membros e enviar convites de teste; mudar o perfil da função; aceitar um convite pendente                                                                                              | Todos os membros vinculados e convites válidos recebem o novo perfil. Suspensos continuam suspensos; autorizações de saúde são limpas e precisam ser concedidas explicitamente por evento |
| O13  | P0         | Inativar função com membros e convite válido; tentar novo convite/atribuição; aceitar o convite anterior e reativar a função                                                                    | Novas atribuições são impedidas; membros e convites existentes permanecem válidos. Reativação volta a disponibilizar a função                                                             |
| O14  | P0         | Tentar rebaixar a função do último organizador; repetir com dois organizadores da mesma função e de funções distintas; testar outra organização e Secretaria                                    | Sempre permanece ao menos um organizador ativo. Alterações recusadas não mudam vínculos parcialmente. Outra organização e Secretaria não gerenciam funções                                |
| O15  | P0         | Como Organizador ativo, Minha Organização → Visão geral → Informações da organização → Editar informações; editar nome, endereço, CNPJ/CEP e substituir o logotipo; salvar e atualizar a página | Dados e imagem persistem; nome e logotipo na barra lateral são atualizados. CNPJ/CEP aparecem com máscara. Não há controle de ativação/desativação para o organizador                     |
| O16  | P0         | Repetir a edição como Secretaria, Saúde, membro suspenso ou Organizador de outra organização; tentar alterar o estado ativo pela API do organizador                                             | Botão indisponível nos demais perfis; API impede a alteração sem permissão. Estado ativo e campos internos de armazenamento não podem ser alterados pelo organizador                      |

### Evento, períodos e arte

| Caso | Prioridade | O que fazer                                                                                                                        | Resultado esperado                                                                                                                                                                                                                                    |
| ---- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E01  | P0         | Organizador: Eventos, Novo evento; nome, tipo, data de um dia, local, cidade e descrição; departamentos e períodos; Salvar evento  | Edição criada Em preparação; evento, dois períodos e departamentos permanecem após atualizar. Salvar não abre automaticamente as inscrições                                                                                                           |
| E02  | P1         | Editar; marcar O evento dura mais de um dia; alterar início e término                                                              | Período correto persiste. Término anterior ao início impede salvar e mantém os campos para correção                                                                                                                                                   |
| E03  | P0         | Configurar servos e campistas com horários distintos e períodos sobrepostos; testar encerramento antes/igual à abertura            | Horários de Brasília e períodos independentes. Datas inválidas são recusadas sem cadastro parcial                                                                                                                                                     |
| E04  | P0         | Adicionar departamento: MANUTENÇÃO 1, ANJO 2, LÍDER 1; testar nome repetido, vaga negativa/fracionada e ausência de departamento   | Total de 4 vagas. Pelo menos um departamento; nomes equivalentes não se repetem; vagas são números inteiros não negativos. Zero vaga impede novas alocações                                                                                           |
| E05  | P1         | Selecionar arte vertical JPEG/PNG/WebP; salvar, atualizar e substituir; testar arquivo inválido e acima de 10 MB                   | Imagem inteira, com proporção preservada. A edição sem nova imagem preserva a anterior; substituição apresenta a nova. Arquivos inválidos são recusados                                                                                               |
| E06  | P0         | Testar criação/edição com Secretaria, outra organização e administrador sem vínculo de organizador                                 | Consulta e ações respeitam o papel. Administração global não concede criação de eventos automaticamente                                                                                                                                               |
| E07  | P0         | Publicar ficha; em Eventos clicar Editar evento; alterar nome, local e arte, salvar e atualizar, incluindo um evento com inscritos | Botão permanece disponível ao organizador. Dados e arte persistem; estado, períodos, vagas, fichas e candidatos permanecem iguais. Sem inscritos as datas podem mudar, mesmo com período aberto; com inscritos ficam protegidas. Secretaria não edita |

A proporção recomendada da arte é **9:16 vertical**. A arte é opcional no cadastro atual. Se passar a ser obrigatória para publicar, essa regra deve ser acrescentada como requisito.

### Ficha de servos

| Caso | Prioridade | O que fazer                                                                                                                                                             | Resultado esperado                                                                                                                                                                                                                           |
| ---- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F01  | P0         | Ficha de servos; preencher Descrição antes das regras; revisar requisitos, preparação e termos; Visualizar campos                                                       | Descrição aparece na prévia e na ficha pública, com quebras de linha. O campo é opcional. Campos básicos da referência, regras e departamentos corretos. Revisar texto próprio do evento, sem assumir as datas e a taxa do PDF de referência |
| F02  | P0         | Publicar ficha de servos com departamentos de capacidade definida; repetir em cadastro antigo com capacidade pendente                                                   | Publicação válida apresenta versão e link. Capacidade ainda não definida impede publicação; um evento com somente um departamento também funciona                                                                                            |
| F03  | P1         | Preparar nova versão; conferir que a Descrição publicada veio preenchida; alterar descrição e regras; publicar e comparar inscrições/rascunhos iniciados antes e depois | Novos rascunhos usam a nova versão e a descrição atualizada. Respostas, aceites, descrição e versão antigos permanecem preservados. Fichas antigas sem descrição continuam editáveis                                                         |
| F04  | P0         | Copiar o link; Pausar inscrições de servos; Retomar inscrições de servos; testar abertura e encerramento                                                                | No ambiente completo, somente o período aberto e não pausado aceita início/envio. No site atual, o link público permanece bloqueado pelo modo de publicação                                                                                  |

## Rodada com o percurso público liberado

Os casos a seguir precisam do ambiente de homologação completo. Use sempre novas candidaturas fictícias. O site atual não permite concluir esse percurso.

### Inscrição e rascunho

| Caso | Prioridade | O que fazer                                                                                                                                                         | Resultado esperado                                                                                                                                                                                                                                                  |
| ---- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S01  | P0         | Sem conta, Abrir ficha pública e Começar inscrição; concluir as cinco etapas                                                                                        | Inscrição de servo não exige criar conta. Campos de identificação, foto, perguntas, saúde/emergência e revisão funcionam                                                                                                                                            |
| S02  | P0         | Preencher campos da referência: experiência, edição anterior, sacramentos, paróquia, formação, cônjuge, camiseta, disponibilidade e departamentos                   | Obrigatórios são exigidos. Resposta Não é aceita. Nenhum sacramento exclui as outras escolhas. Selecionar até três departamentos não reserva uma vaga                                                                                                               |
| S03  | P0         | Informar alergia/medicação e testar detalhes vazios; preencher emergência; revisar regras, preparação e termos                                                      | Detalhes são exigidos quando a resposta é Sim. Aceites obrigatórios impedem envio se faltarem; autorização de imagem continua independente e opcional                                                                                                               |
| S04  | P0         | Preencher parte da ficha, aguardar Rascunho salvo, fechar e retornar no mesmo navegador                                                                             | Dados e foto são retomados. Nada é enviado automaticamente. A retomada depende da credencial do rascunho daquele navegador                                                                                                                                          |
| S05  | P0         | Enviar inscrição; repetir o envio da mesma ficha e atualizar a confirmação                                                                                          | Um protocolo e uma inscrição Recebida. O envio não confirma a participação nem duplica a candidatura                                                                                                                                                                |
| S06  | P1         | Criar um segundo rascunho com os mesmos dados ativos na campanha; depois testar uma pessoa sem e-mail                                                               | Duplicidade é tratada sem expor dados da inscrição anterior. E-mail ausente não impede candidatura; não cria conta nem vínculo automático                                                                                                                           |
| S07  | P0         | Usar Pausar inscrições de servos enquanto um candidato preenche; tentar enviar. Em outro teste, preparar previamente um período que termine durante o preenchimento | Impedir envio fora do período; preservar o rascunho e mostrar orientação. Retomar somente quando as regras permitirem                                                                                                                                               |
| S08  | P0         | Inscrição de menor: na etapa 4, tentar continuar com responsável vazio; preencher nome, telefone com DDD e selecionar o parentesco; avançar e retomar o rascunho    | Menu obrigatório oferece Pai, Mãe, Tutor(a) legal e Responsável com guarda judicial. Telefone mostra máscara; dados são salvos e retomados. Fichas anteriores sem layout também usam os controles; respostas antigas de parentesco são preservadas até substituição |

### Análise, comunicação e vagas

| Caso | Prioridade | O que fazer                                                                                                                                   | Resultado esperado                                                                                                                                                                               |
| ---- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D01  | P0         | Candidaturas de servos; filtrar evento/situação; abrir candidatura; Em análise e motivo; Salvar decisão                                       | Identificação, foto e respostas ficam disponíveis. Histórico registra motivo e estado; informações médicas não aparecem no bloco comum                                                           |
| D02  | P0         | Aceitar candidatura e salvar motivo                                                                                                           | Estado Aprovada, sem confirmar a participação nem escolher departamento automaticamente. Aviso de aceite criado e tentativa de e-mail quando houver endereço/configuração                        |
| D03  | P0         | Abrir mensagem no WhatsApp; conferir destinatário/texto/link; enviar pelo aplicativo; Marcar como enviado pelo WhatsApp                       | Mensagem pronta usa o domínio correto. Abrir a conversa não registra envio; declaração acontece somente na ação explícita do organizador                                                         |
| D04  | P0         | Conferir o e-mail real; abrir o link em janela privada, primeiro sem confirmar; depois Confirmar minha presença duas vezes                    | Link público funciona sem cadastro. Só abrir não confirma. Clique registra a presença uma vez, sem duplicação                                                                                    |
| D05  | P0         | Aprovar dois candidatos; tentar alocar ambos na única vaga de MANUTENÇÃO, inclusive em duas sessões; Salvar departamento                      | Somente um ocupa a vaga. Preferência do candidato não equivale à alocação. Repetir a alocação vencedora não ocupa outra vaga                                                                     |
| D06  | P0         | Antes e depois da resposta do candidato, tentar Confirmada com motivo; reduzir capacidade abaixo dos alocados; trocar departamento e cancelar | Confirmação exige alocação e resposta ao aviso ativo. Não reduz capacidade abaixo dos ocupantes. Troca bem-sucedida/cancelamento libera a vaga correta                                           |
| D07  | P0         | Recusar candidatura com motivo; conferir e-mail/WhatsApp e abrir o aviso; testar cancelamento de uma aprovada                                 | Mensagem Não foi dessa vez!; sem botão de confirmar presença. Motivo interno e saúde não são enviados. Aviso de aceite anterior deixa de permitir confirmação                                    |
| D08  | P1         | Em homologação, simular falha SMTP; depois Enviar por e-mail; testar Renovar link e a credencial antiga                                       | Decisão permanece salva. Estado de envio mostra falha/indisponibilidade corretamente; nova tentativa funciona. Renovação invalida link antigo. Abrir/recarregar a ficha não envia outra mensagem |

O registro de presença do candidato e a confirmação administrativa são ações distintas. Aprovação, alocação e confirmação também são distintas: a vaga do departamento é ocupada na alocação de uma candidatura aprovada; a confirmação não deve contá-la novamente. A capacidade geral de campistas é independente dessas vagas.

Complemento local: aplicar `database/manual/17_mensagens_aceite.sql` para habilitar **Minha organização → Mensagens**. Selecionar um evento; editar o aceite, inserir informações pelo cursor, conferir prévia fictícia, salvar e recarregar. Restaurar o padrão exige salvar. Outro evento deve conservar seu próprio modelo. Testar duas sessões salvando a mesma revisão (uma deve receber conflito), acesso de secretaria/outra organização e variáveis desconhecidas. Nome e link ausentes devem impedir salvar; a ausência de evento e validade deve ser permitida. Nenhuma dessas ações deve enviar mensagens ou mudar candidaturas. Conferir no aceite preparado o nome, departamento efetivo, link curto e os demais campos opcionais quando usados. O percurso focado é `scripts/browser-event-messages-check.mjs`.

Abrir o link compacto `/r#...` em computador/celular e recarregar a página de resposta; a credencial sai da barra de endereço e é preservada na sessão da aba. Só o botão confirma presença. Link antigo `/resposta/:id#token=...` continua aceito; código inválido/adulterado, expirado ou revogado não libera o aviso. Renovar invalida também o código compacto anterior. O SQL 17 não é necessário para compactar o link; sem a tabela, somente a personalização fica indisponível e os avisos usam o padrão.

Inscrições antigas que não receberam aviso pelo fluxo atual conservam a confirmação administrativa manual. A exigência de resposta descrita em D06 se aplica ao aviso ativo e válido, não deve ser aplicada retroativamente a todas as inscrições antigas.

### Perfil, foto, histórico e saúde

P01 a P04 podem ser feitos no site atual. P05, P06, H01 e H02 precisam das candidaturas fictícias e do fluxo completo de homologação.

| Caso | Prioridade | O que fazer                                                                                                                                                                              | Resultado esperado                                                                                                                         |
| ---- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| P01  | P0         | Editar meu perfil; nome, telefone, nascimento e cidade; Salvar perfil e atualizar                                                                                                        | Dados próprios persistem. O perfil não altera permissões nem o e-mail verificado                                                           |
| P02  | P1         | No computador/notebook: Tirar foto, permitir webcam, Capturar foto, enquadrar, Usar esta foto, Salvar perfil; atualizar                                                                  | Foto real capturada e persistida. A câmera fecha após captura, cancelamento ou saída da página                                             |
| P03  | P1         | Repetir no Android/iPhone; testar negar permissão, cancelar e Escolher foto                                                                                                              | Prévia e captura utilizáveis no aparelho. Permissão negada mostra orientação e permite arquivo. Arquivo inválido/acima de 10 MB é recusado |
| P04  | P0         | Entrar com outra conta e conferir seu perfil. Com apoio técnico, tentar solicitar pela aplicação o link de uma foto que pertence à conta anterior. Depois sair e abrir perfil novamente  | Cada conta vê seu próprio perfil; emissão de link da foto de outro dono é bloqueada. Depois de sair, perfil exige login                    |
| P05  | P0         | Na confirmação da ficha, Criar meu perfil ou entrar; usar e-mail confirmado correspondente; Vincular ao meu perfil; repetir com e-mail diferente                                         | Só a conta correspondente, com credencial válida, vincula a inscrição. Meus encontros apresenta o vínculo; conta diferente é bloqueada     |
| P06  | P1         | Usar outra inscrição ainda sem vínculo com conta. Organizador: Vincular ao perfil após comprovação; conta verificada e motivo; Vincular esta inscrição. Depois mudar nome/foto do perfil | Vínculo individual registrado. Mudança do perfil preserva ficha histórica, foto e aceites originais                                        |
| H01  | P0         | Abrir Cuidados de saúde como usuário autorizado para um único evento; tentar outro evento e outra organização                                                                            | Dados apenas dos eventos explicitamente autorizados. Papel global ou de organizador sozinho não concede saúde                              |
| H02  | P0         | Abrir candidatura, listagem e perfil com papel administrativo comum; comparar com a área autorizada de saúde                                                                             | Saúde permanece separada; a consulta autorizada é auditada. Não há consulta pública de histórico por CPF/telefone/protocolo                |

Uma URL assinada de foto já emitida é uma credencial temporária e pode abrir para quem possuir o endereço enquanto estiver válida. Reutilizar esse endereço em outro navegador não verifica as permissões da conta. P04 verifica se a aplicação permite **emitir um novo link** para a pessoa errada.

### Campistas e vitrine completa

| Caso | Prioridade | O que fazer                                                                                                | Resultado esperado                                                                                                                         |
| ---- | ---------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| C01  | P0         | Na versão completa, configurar/publicar ficha de campistas e evento; buscar por nome, organização e cidade | Evento publicado e campanha aberta aparecem na vitrine. Preparação, evento cancelado e campanha indisponível não oferecem inscrição válida |
| C02  | P0         | Preencher inscrição de campista; testar período próprio, pausa e capacidade geral                          | O período de servos não determina o de campistas. A ficha e os termos corretos são usados; limites da campanha são respeitados             |
| C03  | P0         | Dois campistas disputam a última vaga; repetir com lista de espera ligada e desligada                      | Não ultrapassar capacidade. Com lista habilitada, o excedente entra em espera; sem lista, erro preserva o estado anterior                  |

### Responsável por menor

Executar somente na versão que inclua o módulo de autorização e sua estrutura. Não registrar estes casos como disponíveis no site publicado hoje.

| Caso | Prioridade | O que fazer                                                                                                                                                                                                     | Resultado esperado                                                                                                                                                                                                                                                                               |
| ---- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| M01  | P0         | Inscrever menor, informar contato do responsável e enviar; abrir a mensagem destinada ao responsável                                                                                                            | Inscrição recebida com termo pendente. Um aceite marcado pelo candidato não substitui a assinatura do responsável                                                                                                                                                                                |
| M02  | P0         | Abrir link do responsável no celular e computador; conferir dados, identificação, CPF e aceites; assinar com dedo/mouse; enviar                                                                                 | Valida campos e assinatura; registra o primeiro documento, mostra comprovante e permite impressão pelo navegador                                                                                                                                                                                 |
| M03  | P0         | Antes da assinatura, tentar confirmar participação; assinar e repetir; enviar novamente a mesma autorização                                                                                                     | Sem assinatura, confirmação bloqueada. Após assinatura, ainda respeita as demais condições de participação/vagas. Repetição não substitui o documento original                                                                                                                                   |
| M04  | P1         | Testar link expirado, renovado, de inscrição recusada/cancelada; abrir o painel comum e a saúde autorizada                                                                                                      | Link antigo deixa de funcionar após renovação. Casos inválidos não permitem assinatura. Medicamentos/alergias permanecem fora da avaliação administrativa comum                                                                                                                                  |
| M05  | P1         | Na autorização, editar/colar os celulares e CPFs; buscar Cidade da assinatura e selecionar por teclado/toque; trocar Parentesco / vínculo legal; assinar e abrir novamente o comprovante                        | Celulares usam `(00) 00000-0000` e CPFs `000.000.000-00`. CPF do participante continua opcional. Cidade mostra sugestões Cidade - UF. Parentesco usa os padrões da etapa 4 e mantém resposta antiga até substituição. Envio é explícito e comprovante conserva os dados formatados               |
| M06  | P0         | Completar os dados da organização e emitir um termo novo; conferir CNPJ, razão social, nome fantasia, endereço, CEP e contato. Alterar o cadastro depois e renovar/assinar o termo anterior; emitir outro termo | Cabeçalho usa somente dados cadastrados na emissão, separa endereço da organização do local do evento e omite campos opcionais vazios. Documento anterior e seu comprovante mantêm texto/identificação originais; termo novo utiliza o cadastro atualizado. CNPJ alfanumérico conserva as letras |

### Operação

| Caso | Prioridade | O que fazer                                                                                                           | Resultado esperado                                                                                                         |
| ---- | ---------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| R01  | P1         | Interromper a conexão durante salvamento/envio, restaurar e tentar novamente; atualizar página com rascunho existente | Informar falha sem declarar sucesso indevido; retomada preserva o que já foi salvo; reenvio não gera uma segunda inscrição |
| R02  | P2         | Na infraestrutura de homologação, restaurar uma cópia de backup e conferir evento, protocolo, versão de ficha e foto  | Cópia restaurada utilizável, sem alterar a base principal. Limpeza de rascunhos expirados preserva inscrições enviadas     |

## Organizar e ocultar campos

| Caso | Prioridade | O que fazer                                                                                                   | Resultado esperado                                                                                                               |
| ---- | ---------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| L01  | P0         | Preparar nova versão de servos e campistas; ordenar campos básicos/adicionais com alça e setas                | Ordem muda somente dentro da etapa. Identificadores, opções e obrigatoriedade ficam preservados                                  |
| L02  | P0         | Ocultar e reexibir foto, camiseta, disponibilidade, emergência, saúde e aceites                               | Item oculto permanece na mesma posição no editor e some da prévia/inscrição. Reexibir restaura posição e regras                  |
| L03  | P0         | Tentar ocultar nome, telefone, nascimento, termos e responsável; enviar layout adulterado à API               | Controle protegido explica o motivo. API rejeita ocultação, referências desconhecidas/repetidas/ausentes e mudança de etapa      |
| L04  | P0         | Ocultar todos os campos não protegidos; inscrever adulto sem foto/saúde; retomar rascunho                     | Apenas identificação e revisão. Envio funciona; dados ocultos não são persistidos nem revisados                                  |
| L05  | P0         | Repetir L04 com menor; preencher e assinar o termo independente                                               | Etapa do responsável reaparece e é obrigatória. Responsável completa emergência/saúde; consulta preserva esses dados             |
| L06  | P0         | Deixar foto, saúde, camiseta, disponibilidade e perguntas obrigatórias visíveis e tentar enviar sem responder | Regras e validações existentes continuam exigidas. Saúde omitida por ocultação aparece como **Não perguntado**, nunca como “Não” |
| L07  | P0         | Iniciar rascunho e enviar inscrição; publicar versão com ordem/visibilidade diferentes                        | Novos candidatos usam a nova versão. Rascunho e inscrição anteriores conservam ordem, regras e respostas                         |
| L08  | P1         | Arrastar com mouse; teclado Espaço/setas/Espaço; Escape; toque prolongado Android/iPhone; rolar fora da alça  | Arraste e cancelamento funcionam; não muda de etapa; rolagem permanece disponível fora da alça                                   |
| L09  | P1         | Ocultar preferência de equipes e aprovar/alocar candidato                                                     | Cadastro de departamentos, capacidades e alocação continuam necessários e seus limites são respeitados                           |

Automação: `npm run test:database` usa PostgreSQL temporário e valida versões, ocultação, envio sem foto, autorização e concorrência. `npm run test:browser:volunteers` percorre a interface real com serviços simulados: mouse, teclado, cancelamento, toque, isolamento de etapas, nova versão, rascunho retomado, etapas vazias e menor. Também executar `npm run typecheck` e `npm run build`. A sincronização depende de solicitação explícita; testes em aparelhos e integrações reais permanecem necessários na homologação autorizada.

## Pendências priorizadas

| Prioridade                 | Ação                                                                                | Tipo de pendência                                     | Critério de conclusão                                                                                                                                                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P0                         | Preparar ambiente de homologação com inscrições e páginas de resposta liberadas     | Configuração/publicação                               | Um adulto conclui S01 a D07, do convite ao evento e à confirmação, com contatos de teste                                                                                                                                                         |
| P0                         | Publicar e homologar o módulo do responsável antes de usar esse fluxo com menores   | Publicação/ativação de código existente               | M01 a M04 passam no mesmo ambiente; estrutura, mensagem, assinatura e bloqueio de confirmação funcionam                                                                                                                                          |
| P0                         | Validar a entrega real dos avisos e o retorno de todos os links                     | Integrações reais                                     | Convite, acesso, recuperação, aceite, recusa e autorização aplicável retornam ao domínio certo e chegam aos destinatários de teste                                                                                                               |
| P0                         | Disponibilizar campistas na etapa escolhida                                         | Configuração ou adaptação da interface da etapa atual | Editor, publicação, inscrição e limite/lista de espera de campistas passam em C01 a C03                                                                                                                                                          |
| P1                         | Validar webcam, Android/iPhone, som e WhatsApp reais                                | Homologação em aparelhos                              | Resultados registrados por aparelho, incluindo negação de permissão e cancelamento                                                                                                                                                               |
| P1                         | Alinhar documentos e versionamento à produção atual                                 | Documentação/publicação rastreável                    | Guias distinguem Supabase de produção, ambiente local e autorização ainda não publicada; correção da câmera registrada no versionamento usado para futuras implantações                                                                          |
| Conforme decisão da equipe | Permitir editar informações/períodos de eventos já publicados na etapa atual        | Disponibilização da interface                         | Hoje Eventos só oferece edição Em preparação; depois de publicar, a ficha permite pausar/retomar. Se essa edição posterior for necessária, disponibilizar o editor existente da versão completa, preservando as regras de inscrições já enviadas |
| Conforme decisão da equipe | Integrar/importar respostas do Google Forms, se elas precisarem entrar na aplicação | Implementação adicional                               | Definir importação, correspondência dos campos e tratamento de duplicados; hoje o botão somente abre o formulário externo                                                                                                                        |

Pagamentos/taxas, check-in, alojamentos, galerias, recursos sociais e aplicativo nativo estão fora desta versão. Não foram encontrados como recursos completos. Só devem entrar no plano de implementação se a equipe confirmar que fazem parte da próxima entrega.

Regras específicas de idade mínima, região e cobrança do PDF não foram transformadas em bloqueios automáticos universais. Os requisitos e a preparação são apresentados na ficha e avaliados pelo organizador. Caso se deseje recusa automática por esses critérios, precisamos definir e implementar essas regras.

## Registro da execução

Copie uma linha para cada caso executado. Há **66 casos** neste roteiro; variações de aparelho, papel ou cenário podem gerar mais de um registro por caso.

| Data | Caso | Ambiente/versão | Papel e aparelho | Resultado     | Observação ou falha | Responsável pelo próximo passo |
| ---- | ---- | --------------- | ---------------- | ------------- | ------------------- | ------------------------------ |
|      |      |                 |                  | Não executado |                     |                                |

Para encerrar a homologação, todos os P0 aplicáveis à entrega devem passar no ambiente que será publicado, com entrega de mensagens e aparelhos reais verificados. Casos bloqueados ou não executados continuam pendentes, mesmo com testes automatizados aprovados.

## Referências do projeto

- [Inscrições avulsas e preenchimento por link pessoal](inscricoes-avulsas.md)

- [Gestão de acessos: matriz, testes por escopo, implantação e retorno](gestao-de-acessos.md)

- [Histórico agregado de visitas e cliques no cartaz](historico-acessos-site.md)
- [Banners de computador/celular e endereço personalizável do evento](banners-e-endereco-evento.md)
- [Eventos e períodos](eventos-etapa-inicial.md)
- [Ficha de servos e campos da referência](ficha-servos.md)
- [Departamentos e vagas](departamentos-e-vagas.md)
- [Avisos e presença](avisos-e-presenca.md)
- [Autorização do responsável em desenvolvimento](autorizacao-responsavel.md)
- [Fluxos e regras de manutenção](desenvolvimento.md)
- [Contratos da API](api.md)

Os guias anteriores ainda contêm instruções para a instalação gradual local. Eles não autorizam repetir scripts já aplicados nem representam, sozinhos, o estado do ambiente publicado.

## Inscrições avulsas — verificação adicional

| Caso | Ação                                                                                               | Resultado esperado                                                                                            |
| ---- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| AV01 | Administrador/organizador: abrir a campanha, criar avulsa com nome e destino; repetir sem telefone | Pré-inscrição criada, sem vaga ocupada; link pessoal e compartilhamento disponíveis.                          |
| AV02 | Tentar criar, renovar ou abrir a gestão de convites com perfis sem permissão                       | Operação bloqueada no servidor; a lista de inscrições só mostra avulsas do escopo autorizado.                 |
| AV03 | Abrir link no computador e celular, corrigir dados, salvar, atualizar e retomar                    | Mesma ficha e versão, destino fixo, progresso preservado; rascunho público independente.                      |
| AV04 | Concluir avulsa de servo e campista; repetir e enviar concorrentemente                             | Uma inscrição Aceita e alocada no público correto; capacidade ocupada uma vez.                                |
| AV05 | Lotar o destino após gerar link; depois alterar destino administrativamente                        | Envio bloqueado sem perder preenchimento; nova tentativa usa destino atualizado.                              |
| AV06 | Renovar, usar link/credencial antigos e novo link; revogar com ficha aberta                        | Credenciais anteriores bloqueadas; renovação preserva respostas; revogação impede salvar/enviar.              |
| AV07 | Pausar campanha/encerrar período; cancelar/concluir evento; tentar entrada pública normal          | Avulsa válida funciona na pausa/período; evento encerrado bloqueia; público normal mantém bloqueios.          |
| AV08 | Preencher menor, saúde, foto, campos obrigatórios/ocultos e termos                                 | Evidências reais protegidas; autorização preparada sem envio automático; confirmação final mantém requisitos. |
| AV09 | Concluir dados que correspondem a inscrição ativa; tentar trocar destino/status pela API pública   | Sem duplicação ou união automática de pessoas; dados administrativos protegidos.                              |
| AV10 | Conferir lista/cards, filtros de origem/completude, dashboard e limpeza de rascunhos               | Pendentes aparecem na lista com o status do preenchimento; inscrições concluídas entram nos indicadores.      |
| AV11 | Criar uma avulsa com reunião aberta no grupo indicado, marcar presença e concluir a ficha          | A pré-inscrição aparece na chamada de imediato; protocolo e marcação ficam na mesma linha após a conclusão.   |

- **AV12 — Nome após a conclusão:** criar avulsa com nome provisório, marcar presença em reunião e concluir a ficha com outro nome. Conferir listagens de avulsas, inscrições e presença, impressão e pesquisa pelo nome atual. Presença e observações devem permanecer na mesma linha, inclusive nas inscrições e reuniões anteriores à correção.

### Fotos na lista de presença

- Conferir a miniatura antes do nome no computador e em telas de 320, 390 e 430 pixels. Sem foto, mostrar o ícone de pessoa; a pequena câmera permite adicionar ou substituir para os gestores autorizados.
- Testar uma ficha nativa, uma importada sem rascunho e uma avulsa concluída. Avulsas ainda sem ficha mostram somente o ícone. A foto é salva no cadastro e aparece nas demais reuniões sem alterar a presença, as observações ou a decisão.
- Administradores, organizadores e coordenadores gerais podem alterar fotos no próprio alcance; coordenadores de departamento somente dos inscritos atualmente alocados em seus departamentos. Coordenação de equipe pode consultar a foto dos seus campistas, mas não alterar.
- Testar foto de outro departamento, organização, evento, participante retirado e vínculo revogado durante o envio. O servidor deve bloquear; nenhum arquivo pode ficar associado após falha de autorização ou auditoria.
- Testar câmera/galeria, enquadramento, cancelamento com foto não salva, formato inválido, arquivo acima de 10 MB, falha no armazenamento e duas substituições simultâneas. A segunda versão desatualizada deve exigir atualização.
- Conferir a alteração no histórico de correções da ficha. Listagens não expõem endereço privado do armazenamento, saúde, respostas ou credenciais. A impressão para assinatura mantém o formato atual sem fotos.

### Fotos na lista e nos cards de inscrições

- Conferir miniatura antes do nome na lista do computador, cards do computador e cards do celular, mantendo ficha, decisões, compartilhamento, coordenação e botões nas posições atuais.
- Usar foto da ficha; sem ela, usar a foto de perfil da conta vinculada quando disponível. Inscrição sem imagem ou avulsa pendente mostra ícone de pessoa.
- Clicar na miniatura ou no ícone sem foto para adicionar/substituir pelo mesmo editor da lista de presença. Oferecer a ação somente à administração, organização, coordenação geral do evento e coordenação do departamento atual, dentro de seus alcances. Secretaria, Saúde, coordenação de equipe e participantes têm somente consulta. Avulsas ainda sem ficha não oferecem edição.
- Conferir câmera/galeria, enquadramento, proteção de foto não salva e retorno do foco à miniatura. Salvar deve atualizar inscrições, ficha e reuniões, com histórico auditado, preservando nome, decisão, alocação e presença. Ao trocar de campanha, não manter o editor de outra campanha aberto.
- Tentar trocar a foto de outro departamento/organização/evento e revogar o vínculo durante o envio. Repetir substituições simultâneas pelas inscrições e pela reunião: somente uma versão pode ser salva, e o arquivo não associado deve ser removido. Falhas de armazenamento/auditoria não alteram a foto anterior.
- Conferir rolagem de 50 em 50, busca, filtros, troca de campanha e atualização após decisão ou alocação. As miniaturas carregam ao se aproximarem da tela; a API mantém os endereços privados fora da listagem e consulta os perfis em lote apenas para os inscritos autorizados da página.

Esses casos complementam o roteiro anterior. Executar automação local com serviços fictícios e banco descartável; registrar aparelhos físicos separadamente.
