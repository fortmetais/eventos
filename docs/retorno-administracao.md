# Retorno da Administração com segurança de contas preservada

O retorno compatível usa a aplicação anterior à Administração ampliada (`f013bb2089f7eccc6dce62d44d3826138a65cfa8`) com um conjunto mínimo de segurança no backend. A interface e as rotas novas da Administração não fazem parte desse retorno. Os controles de bloqueio, corte de sessões e último administrador ativo continuam obrigatórios.

Este documento descreve um procedimento de recuperação. Não executa publicação, SQL ou alterações em contas.

## Ponto de retorno recomendado

A referência de retorno deve ser o commit validado da branch compatível preparada sobre `f013bb2`, e não simplesmente a tag do código antigo. O responsável pela publicação deve registrar no relatório de entrega o nome da branch, a tag e o SHA efetivamente compilados e testados.

O conjunto mínimo preservado contém:

- `apps/api/prisma/schema.prisma`, incluindo os campos novos de segurança da conta;
- `apps/api/src/core/account-security-state.ts`;
- `apps/api/src/core/auth.ts`;
- `apps/api/src/core/password-session.ts`;
- `apps/api/src/core/supabase.ts`;
- `apps/api/src/modules/access-management/access-management.service.ts`;
- SQL manual 35 e migration `202612140004_platform_administration`, idênticos.

O schema completo mantém também as conquistas já publicadas. A identidade preserva `createdAt`/`identityCreatedAt`, usados por essas conquistas, e passa a preservar a data original do login por senha. Nenhuma dependência nova de pacote, variável de ambiente ou bucket é necessária.

As dependências importadas por esses arquivos já pertencem à base `f013bb2`, com exceção de `account-security-state.ts`, incluído no conjunto. Não é preciso copiar `app.ts`, os serviços/rotas da Administração ampliada ou seus componentes de frontend para conservar os controles de segurança.

## Condições antes da troca

1. Usar somente uma referência compatível que passou por geração do Prisma, tipos, compilação e testes. Não publicar o diretório de staging nem uma cópia com credenciais de teste.
2. Confirmar que o SQL35 está aplicado. O retorno compatível mantém os campos novos no Prisma; não deve ser usado numa base sem essa estrutura.
3. Interromper novas ações administrativas de bloqueio/desbloqueio/revogação durante a troca e aguardar operações em andamento. Registrar pendências de sincronização com o provedor antes de retirar a interface que as administra.
4. Preservar as variáveis atuais da Hostinger. Não substituir valores mascarados, não importar o ambiente de demonstração e não mudar o projeto Supabase.
5. Preservar a tag anterior e a referência da versão com a Administração ampliada, permitindo retomá-la após corrigir o problema.

## Procedimento de retorno compatível

1. No deployment da Hostinger de `facnsaloanda.com.br`, selecionar a referência exata da branch/commit compatível validado e iniciar nova compilação com as configurações atuais. Confirmar domínio, repositório e SHA antes de publicar.
2. Se o pipeline exigir publicação pela `main`, integrar o commit de retorno compatível por fluxo explícito de Git, preservando o histórico. Não usar `git reset --hard` ou push forçado na `main` para descartar commits.
3. Manter integralmente as tabelas, colunas, índices e registros do SQL35. Não executar `DROP`, não limpar datas de corte, não remover motivos de bloqueio e não alterar os vínculos dos participantes.
4. Conferir a conclusão do build e a resposta da aplicação. A interface anterior deve reaparecer; URLs de áreas novas podem retornar indisponível/404. Atualizar abas antigas para carregar os arquivos da versão publicada.
5. Validar as permissões com consultas e sessões já autorizadas, sem bloquear uma conta real para fazer smoke test. Uma conta bloqueada continua recebendo negativa do backend; uma sessão anterior à revogação continua inválida, inclusive após refresh. Conferir também organização, eventos e lista de inscrições.
6. Se houver sincronização pendente com o Auth, manter a proteção local. O retorno não oferece o botão novo de repetição. Retomar uma versão compatível da Administração para concluir a sincronização; não desbloquear a conta ou apagar a pendência diretamente no banco como atalho.

O bloqueio do provedor e o bloqueio local têm etapas distintas. Não considerar uma falha externa como motivo para liberar a conta. O guard consulta o estado da conta no servidor e mantém o bloqueio; a revogação usa o instante original do login por senha, não o `iat` de um token renovado. A gestão administrativa antiga recebe a mesma trava global e conta somente administradores ativos, evitando revogar o último acesso útil ao considerar contas bloqueadas como reserva.

## Quando a tag anterior sem o patch ainda pode ser usada

Antes de qualquer bloqueio ou revogação introduzidos pela atualização, a tag anterior pode servir como retorno direto. Depois dessas ações, usar a referência compatível. A conferência abaixo é somente de leitura e deve retornar zero nas três contagens para sequer considerar a tag antiga:

```sql
SELECT
  count(*) FILTER (WHERE bloqueado_em IS NOT NULL) AS contas_bloqueadas,
  count(*) FILTER (WHERE sessoes_validas_apos IS NOT NULL) AS cortes_de_sessao,
  count(*) FILTER (WHERE sincronizacao_auth_pendente) AS sincronizacoes_pendentes,
  count(*) FILTER (WHERE admin AND bloqueado_em IS NULL) AS administradores_ativos
FROM acesso.contas;
```

Exigir ainda pelo menos um administrador ativo e a confirmação de que nenhuma operação de segurança está em andamento. Se os campos ainda não existem porque a migração não foi aplicada, o código antigo pode permanecer em execução; não aplicar a referência compatível antes do SQL35.

Se alguma contagem de bloqueio, corte ou pendência for maior que zero, **não voltar diretamente ao código antigo**. Ele ignora esses campos e pode aceitar sessões já revogadas. Não zerar os registros para tornar a consulta verde. Mesmo com as contagens zeradas, preferir a referência compatível que foi preparada para esta entrega.

## Retomada posterior

Corrigir e validar a Administração, publicar novamente a referência compatível completa e confirmar que o histórico e os estados de conta existentes aparecem preservados. A reaplicação do SQL35 é aditiva/idempotente e não deve recriar ou apagar os dados. Nenhuma mensagem, convite, concessão de cargo ou reenvio deve ocorrer automaticamente durante o retorno ou a retomada.
