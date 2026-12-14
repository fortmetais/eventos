# Publicação da Administração — 14/12/2026

A nova Administração foi integrada sobre `279adb29c37b812351eece2381b1c455c6d79bcc`, preservando conquistas e a gestão de medalhas exclusiva dos administradores. As alterações não relacionadas que estavam na pasta original não fazem parte desta publicação.

## Validação

- 974 testes de API e 875 de interface aprovados em banco descartável.
- Após incorporar a última atualização de eventos, mais dez testes de API com PostgreSQL e 22 de interface dos fluxos afetados passaram. Tipagem, compilação, dependências, carregador da Hostinger e 19 percursos de navegador foram revalidados.
- 19 percursos reais no Chrome local, incluindo conquistas, permissões, bloqueio/desbloqueio fictícios, auditoria e larguras de 320, 390, 430 e 768 pixels.
- Safari/iPhone e Android físicos não foram usados nesta validação.

## Banco

SQL 35 aplicado e verificado no projeto de produção antes da API. Foram acrescentadas quatro tabelas privadas com RLS, sem privilégios para anon/authenticated/PUBLIC, quatro campos nas contas e índices. O SQL 34 permanece reservado às conquistas.

Conferência antes/depois: 59 contas, dois administradores, 364 inscrições e uma organização. A migração não bloqueou contas, revogou sessões ou criou vínculos. Nenhuma mensagem foi enviada.

## Recuperação

- Referência anterior: `279adb2`, build Hostinger `01a2761b-6594-726a-839d-e297deb3a938`.
- Tag anterior: `rollback-administracao-20261214-279adb2`.
- Retorno compatível com bloqueios/revogações: branch `codex/platform-admin-fallback-20261214`, commit `d883603`.
- A versão compatível passou por tipagem, compilação, checagem de dependências e inicialização da Hostinger.
- Manter tabelas e novos campos no retorno. Não retornar cegamente ao código anterior após utilizar bloqueios/revogação: seguir `docs/retorno-administracao.md`.

O guia `docs/administracao-local.md` continua disponível para novos testes com dados fictícios. O ponto de entrada de produção permanece `apps/api/dist/index.js` e não usa o servidor, contas ou adaptadores simulados da prévia.
Referência de recuperação com segurança preservada: tag `rollback-administracao-seguro-20261214`.
