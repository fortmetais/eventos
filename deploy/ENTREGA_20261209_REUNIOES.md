# Reuniões e presença — entrega de 09/12/2026

Publicação autorizada para `fortmetais/eventos`, branch `main`, e `facnsaloanda.com.br`. O usuário informou a execução bem-sucedida do SQL 24 no Supabase; a conferência somente leitura confirmou as duas tabelas e a proteção por RLS/ausência de privilégios públicos diretos.

## Conteúdo e validação

- Reuniões de departamentos, equipes de campistas e coordenação do evento, com autorização exata por grupo e revalidação das escritas.
- Presença imediata, observações gerais/individuais, revisão concorrente, histórico, atualização explícita da lista, conclusão/reabertura e cancelamento.
- SQL 24 aditivo; nenhuma conversão de inscrições, respostas de convite ou vagas em chamada. Nenhum envio automático de mensagens.
- 730 testes da API e 638 da interface aprovados em PostgreSQL descartável, além de tipos, compilação, segurança das dependências e inicialização da Hostinger.
- Percursos fictícios em Chromium nas larguras 1536/390/320, incluindo regressão das coordenações e horários de Brasília em outro fuso. Safari/iPhone e Android físicos permanecem para homologação específica.

## Ativação

Preservar todas as variáveis atuais. Acrescentar somente `MEETINGS_ENABLED=true` após publicar o código compatível. Conferir `/api/v1/health`, `/api/v1/readiness` e `/api/v1/config`, exigindo `meetingsEnabled:true` e `meetingsReady:true`, além dos módulos anteriormente disponíveis.

O modo de preparação atual (`EVENTS_ENABLED=false`, gestão habilitada e cartaz inicial) é compatível. Não alterar campanhas, `TEMPORARY_SITE` ou `APPLICATION_TEST_ACCESS`. O menu **Reuniões** depende também das capacidades do usuário; não concede novos cargos.

## Retorno

- Código anterior: `41336ed0f9430e3d8ec6216b93c658da6b88d63a`.
- Build anterior: `01a25ad5-86d0-76d0-932d-a722df9f91c2`.
- Tag a preservar no GitHub: `rollback-reunioes-20261209`.
- Cópia local anterior: `.local/rollback-reunioes-20261209-41336ed.zip`.

Para retornar: desligar `MEETINGS_ENABLED`, restaurar o código da tag e publicar uma versão correspondente. Preservar as tabelas do SQL 24, presenças e auditoria; não reverter o banco com exclusões. Um retorno pelo Git deve criar um commit de reversão revisado, sem reescrever o histórico de `main` com force-push. A implantação precisa manter a sincronização automática apontada para `main`.

O SHA publicado, o novo build, flags públicas e verificações efetivas serão registrados em `.local/publicacao-reunioes-20261209.json`, sem credenciais. Guia de uso e contratos em [Reuniões e lista de presença](../docs/reunioes.md).
