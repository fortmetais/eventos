# Fotos editáveis e sincronização das reuniões

## Publicação

- Branch: `codex/fotos-inscricoes-sincronizacao-reunioes-20261212`.
- Conteúdo: todas as alterações locais das fotos e da composição das reuniões, incluindo API, interface, testes, documentação, SQL manual e migration.
- A execução do SQL 30 no Supabase foi confirmada pelo responsável em 12/12/2026. O código foi integrado à `main`, que possui publicação automática na Hostinger.
- Primeira implantação desta entrega: `01a26b5a-7771-7872-986c-4e2c69c3b2f3`, commit `e010b65d9957ebfedc0b25b2959d2a20c37b51fe`.
- A verificação publicada confirmou saúde HTTP 200, `meetingsEnabled:true`, `meetingsReady:true`, o editor de fotos e a sincronização nos arquivos da interface. Os endpoints de alteração recusaram solicitações sem conta com HTTP 401, usando identificadores fictícios.
- As variáveis de ambiente e os dados reais foram preservados. O SQL de produção foi aplicado pelo responsável; o agente não executou alterações no Supabase.

## Funcionalidades

- A foto ou o espaço sem foto na lista/cards de inscrições abre o editor de câmera/galeria, com as mesmas permissões da chamada. A alteração é auditada e aparece na ficha, nas inscrições e nas reuniões.
- A chamada acompanha as equipes e os departamentos atuais enquanto a reunião está aberta. A sincronização ocorre ao abrir, retornar, imprimir e a cada 30 segundos enquanto a tela está visível, sem descartar edições pendentes.
- Trocas dentro de uma reunião conjunta preservam a mesma linha, presença e observação. Saídas da composição vigente são arquivadas com evidências e auditoria; a presença não é copiada para outra reunião.
- A conclusão sincroniza e congela a composição na mesma transação. Reuniões concluídas ou canceladas não acompanham alocações posteriores. Reabrir retoma a sincronização.
- Reuniões de coordenadores mantêm a escolha explícita de participantes.
- Salvar uma observação logo após marcar presença usa a revisão atual quando o texto-base não mudou. Alterações reais de texto por outro gestor continuam exigindo revisão explícita; o rascunho não é sobrescrito silenciosamente.

## Antes de publicar na produção

1. No Supabase atual, executar inteiro [SQL 30](../../database/manual/30_composicao_atual_reunioes_abertas.sql), depois dos SQLs 24, 26 e 27. A aplicação do SQL não transfere participantes nem altera presenças. A proteção anterior contra retirada de linhas com evidências é substituída por uma proteção que exige sincronização auditada na mesma transação.
2. Conferir as funções e o gatilho:

```sql
SELECT
  to_regprocedure('eventos.validar_departamento_atual_participante_reuniao()') IS NOT NULL AS departamento_atual_pronto,
  to_regprocedure('eventos.preservar_evidencia_chamada()') IS NOT NULL AS evidencia_protegida,
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger t
    JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE t.tgrelid = 'eventos.participantes_reuniao'::regclass
      AND t.tgname = 'participantes_reuniao_validar_departamento'
      AND n.nspname = 'eventos'
      AND p.proname = 'validar_departamento_atual_participante_reuniao'
      AND t.tgenabled IN ('O', 'A')
  ) AS gatilho_atual_pronto;
```

3. Com os três valores `true`, revisar e mesclar a branch na `main`, acionando a publicação automática existente.
4. Aguardar a Hostinger concluir a implantação do commit correto. Conferir `/api/v1/health`, `/api/v1/readiness` e `meetingsReady:true`, fotos e chamadas com os perfis autorizados.

Instalações novas por Prisma usam a migration `202612120001_open_meeting_roster_sync`. Não há novo bucket, dependência ou variável de ambiente.

## Validações locais

- Banco PostgreSQL descartável: instalação por migrations, SQL manual e reaplicação; 868 testes da API aprovados. Nenhuma base existente foi utilizada.
- Interface: 777 testes na verificação completa, incluindo edição desfeita de observação, atualização automática e proteção de texto pendente. Os 31 casos focados de reuniões também conferem revisão atual após presença e conflito preservado quando outro gestor altera a observação.
- Tipos, compilação, dependências e inicialização pelo carregador da Hostinger aprovados.
- Navegador Chromium com serviços fictícios: computador e telas de 320, 390 e 430 pixels; fotos, troca de seção ao retornar, presença preservada, impressão, filtros e rolagem.
- Safari/iPhone e Android físicos não foram utilizados nesta validação.

## Ponto de retorno

- Commit anterior: `0d34fb35e95ebac9698439748db2c39a1f64704a`.
- Tag: `rollback-sincronizacao-reunioes-20261212`.
- Implantação atual preservada: `01a26ab7-a20d-78f1-aea7-28fe6c30c63c`.

Se houver necessidade de retorno depois da publicação, restaurar a implantação acima ou publicar uma reversão da atualização, conferindo antes alterações posteriores; não usar envio forçado ou descartar o trabalho de outras pessoas. A tag `release-fotos-sincronizacao-reunioes-20261212` identifica a publicação inicial; `release-fotos-sincronizacao-reunioes-20261212-validada` inclui os ajustes de espera dos testes e a prevenção de falso conflito nas observações.

Com a árvore de trabalho limpa e após conferir que não há atualizações posteriores que devam permanecer, o retorno integral desta entrega pode ser preparado sem apagar o histórico:

```powershell
git switch main
git pull --ff-only origin main
git revert --no-commit rollback-sincronizacao-reunioes-20261212..release-fotos-sincronizacao-reunioes-20261212-validada
git commit -m "Reverter fotos editaveis e sincronizacao das reunioes"
git push origin main
```

Se houver conflito, revisar antes de continuar. Aguardar a nova implantação e conferir saúde, prontidão e as telas após o retorno.

Manter o SQL 30, fotos, presenças, observações e auditoria no banco. O código anterior continua compatível com a estrutura, mas volta à atualização explícita da chamada e não oferece edição de foto pela lista de inscrições. O retorno de código não recupera automaticamente a composição anterior de uma reunião aberta já sincronizada.
