# Atalhos de coordenação geral e equipes — 09/12/2026

## Utilização

Na gestão de inscrições, abrir o card de Servos ou Campistas do evento. O botão **Coordenação geral**, no cabeçalho, permite consultar os coordenadores desse evento e, para Administração/Organizador, pesquisar e adicionar membros ativos da organização ou servos ativos do evento. A Coordenação Geral consulta seus pares em modo somente leitura.

Em **Campistas → Equipes e vagas**, cada equipe mostra seus **Coordenadores** e o botão para gerenciá-los. A pesquisa oferece somente servos ativos do departamento explicitamente configurado como **ANJOS nesse mesmo evento**. Se a origem ainda não estiver configurada, Administração/Organizador a seleciona no próprio editor e salva explicitamente; não há inferência pelo nome. Alterar a origem suspende os vínculos incompatíveis conforme as regras existentes.

Uma equipe pode ter vários coordenadores e uma pessoa pode coordenar várias equipes. As concessões são independentes. Sem conta vinculada, adicionar reserva o cargo sem conceder acesso; depois do vínculo, a ativação continua explícita e exige conta verificada. Remover um cargo preserva os outros vínculos, o histórico, as inscrições e as vagas.

## Arquitetura e compatibilidade

- Novo GET privado `coordination-options`, com busca sem distinção de acentos, deduplicação por conta antes da paginação e autorização por organização/evento.
- Coordenações de equipes carregadas em lote, sem consulta individual por card; candidatos buscados somente no editor.
- Mutação pelos endpoints existentes de concessão, ativação, revogação e configuração, com revisão e revalidação transacional.
- Sem tabelas, colunas, migrações ou variáveis de ambiente novas. Não é necessário executar SQL.
- Colunas, campos e botões da lista/grid de inscrições preservados. Cadastro público, pausa das campanhas, alocações, consentimentos e mensagens mantêm suas regras.
- Nenhuma conta, vínculo ou mensagem é criado automaticamente pela publicação.

## Verificação visual

Percurso local em Chromium com APIs e pessoas fictícias: 1536, 390 e 320 pixels; lista/cards preservados, sem rolagem horizontal. Conferidos ANJOS explícito, vários coordenadores/equipes, reserva, ativação, revogação, erro 409, foco dentro do modal e retorno ao acionador por Escape. Capturas em `.local/screenshots/event-coordination-*` e automação em `scripts/browser-event-coordination-check.mjs`.

Safari/iPhone e Android físicos não foram utilizados nesta rodada. Nenhum acesso real foi concedido pelos testes.

## Verificação final

- Banco PostgreSQL descartável novo: **705 testes de API aprovados em 53 arquivos**, incluindo os oito cenários novos de candidatos/escopos.
- Interface: **623 testes aprovados em 62 arquivos**, incluindo 24 do editor e 76 da gestão de inscrições.
- Tipos, compilação, verificação de dependências e inicialização pelo carregador da Hostinger aprovados. Permanece o aviso conhecido de tamanho do pacote principal.
- Navegador: três larguras, lista/cards, 19 capturas inspecionadas. Conservadas as seis colunas e ações da lista de inscritos.
- Conferida a atualização do campo da equipe quando a concessão termina depois de fechar o modal; nenhuma resposta antiga é apresentada em outro evento.

## Publicação e retorno

A versão anterior é `9c76f0946b85333bf33c767eac8be037c1c5db78`, com as correções de segurança já publicadas. Referência de retorno: `rollback-coordenacoes-20261209`; build anterior da Hostinger: `01a25a9a-bd88-7bca-8f44-7b941eb210a2`.

Cópia local anterior: `.local/rollback-coordenacoes-20261209-9c76f09.zip`.

Para retornar, republicar o build anterior e reverter o commit desta entrega, mantendo o histórico de `main`. Preservar todas as concessões, configurações e auditoria no banco. A versão anterior continua gerenciando esses vínculos pela página Gestão de acessos. Não executar SQL nem revogar cargos automaticamente no retorno.
