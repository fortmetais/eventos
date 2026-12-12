# Comprovantes de pagamento

Na ficha de uma inscrição gravada, abra **Comprovantes de pagamento**. Administradores da plataforma e organizadores da organização podem anexar, visualizar, baixar e remover arquivos. Coordenadores gerais, de departamento e de equipe podem anexar, visualizar e baixar comprovantes somente das inscrições abrangidas pelos seus vínculos vigentes; a remoção permanece restrita aos administradores e organizadores. Os perfis Secretaria, Saúde e participante não recebem essa permissão por si só.

É possível guardar vários comprovantes em cada ficha e selecionar vários arquivos para envio. Cada anexo pode receber uma descrição opcional de até 500 caracteres. São aceitos PDF, JPEG e PNG de até 10 MB por arquivo. A interface envia os arquivos individualmente: se um deles falhar, os já anexados permanecem disponíveis e os pendentes podem ser enviados novamente sem duplicar os que tiveram sucesso.

Ao clicar em um comprovante, a ficha abre uma prévia. O download é uma ação explícita dentro dessa prévia. Imagens aparecem na própria tela. No computador, PDFs usam o leitor nativo do navegador; no celular, o modal oferece abertura em outra aba para aproveitar a tela inteira, sem iniciar automaticamente o leitor ou o download. A prévia não torna o arquivo público.

O vínculo pertence à inscrição. Assim, fichas nativas, importadas e avulsas já concluídas usam o mesmo fluxo. Anexar ou remover comprovantes registra uma entrada de auditoria documental. A situação da inscrição continua sendo consultada em **Departamento e decisão**.

## Histórico dos anexos

Em **Inscrições → Histórico de edições** e no histórico da ficha, administradores, organizadores e coordenadores gerais autorizados consultam **Comprovante adicionado** e **Comprovante removido**, com responsável, data e nome do arquivo. A consulta mantém o isolamento por organização, evento e campanha. Poder anexar comprovantes em um departamento ou equipe não concede acesso adicional ao histórico.

Os filtros **Tipo → Comprovantes** e **Responsável** facilitam localizar essas ações na linha do tempo compartilhada com dados, fotos, decisões, alocações e respostas de participação/espiritualidade. As opções de responsável são obtidas somente do histórico autorizado da campanha. O contrato e os limites de autoria dos registros antigos estão descritos em [Edição e histórico das fichas](correcoes-de-fichas.md).

As ações já auditadas também aparecem após a atualização. O nome do arquivo é preservado no histórico mesmo após remover o comprovante e concluir a limpeza do armazenamento. O registro histórico não permite abrir o arquivo removido e não expõe links, tokens, conteúdo do anexo ou credenciais do bucket. Essa integração reutiliza os registros existentes e não exige novo SQL ou migração.

## Configuração

1. Em instalações novas, use as migrações Prisma. No Supabase com instalação gradual, execute `database/manual/28_comprovantes_pagamento.sql` e, para descrições opcionais, [SQL 31](../database/manual/31_descricao_comprovantes_pagamento.sql). Comprovantes anteriores são preservados e ficam sem descrição. Aplique e confira essa atualização do banco antes de publicar a nova versão da aplicação; o bucket privado existente é reutilizado.
2. Com as credenciais de servidor do projeto correto, execute `npm run payment-receipts:setup -w @fac/api`. O bucket privado padrão é `comprovantes-inscricoes`. Se necessário, configure `SUPABASE_PAYMENT_RECEIPTS_BUCKET` antes da preparação.
3. Confira que políticas do Storage existentes não concedem acesso direto ao novo bucket para `anon` ou `authenticated`. O FAC autentica e confere o escopo atual em cada solicitação de listagem, envio, prévia, download e remoção pela API.

Após aplicar o SQL 31, a consulta abaixo deve retornar os dois indicadores como `true`:

```sql
SELECT
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = to_regclass('inscricoes.comprovantes_pagamento')
      AND attname = 'descricao' AND NOT attisdropped
  ) AS descricao_pronta,
  EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = to_regclass('inscricoes.comprovantes_pagamento')
      AND conname = 'comprovantes_pagamento_descricao_check'
      AND convalidated
  ) AS limite_pronto;
```

## API e privacidade

- `POST .../registrations/:registrationId/payment-receipts` mantém o contrato de um arquivo por solicitação, com `file`, `requestId` e `description` opcional. Cada arquivo deve usar seu próprio identificador estável de envio. Descrições vazias são normalizadas para `null`; nomes, tamanho e tipo continuam sendo validados no servidor.
- `GET .../payment-receipts/:receiptId/preview` entrega o conteúdo autenticado com disposição `inline`. O endpoint `/download` existente continua disponível para download explícito.
- Prévia e download não usam URL pública nem retornam credenciais do armazenamento. O conteúdo é servido sem cache, com `nosniff` e proteção `sandbox`; a interface libera as URLs temporárias de memória ao encerrar a prévia ou trocar a ficha.
- A descrição é informação documental do comprovante, não um campo para dados de saúde, senhas ou outras informações desnecessárias. Ela não altera a situação administrativa, a confirmação de participação ou a alocação da inscrição.

## Recuperação e retorno

Um comprovante removido da ficha perde acesso imediatamente. Se o armazenamento estiver indisponível, o registro preserva a pendência de exclusão. Execute `npm run payment-receipts:cleanup -w @fac/api` no ambiente correspondente para tentar de novo. O comando informa quantas remoções ainda estão pendentes.

Em caso de retorno do código, preserve a tabela, os registros e o bucket. Uma nova implantação compatível volta a disponibilizar os comprovantes já anexados.

## Validação da atualização de 12/12/2026

- PostgreSQL descartável: instalação por migrations, aplicação e reaplicação do SQL 31; 874 testes da API aprovados, incluindo escopos de coordenação, perfis acumulados, descrição, idempotência e perda de acesso durante operações.
- Interface: 786 testes aprovados, incluindo vários arquivos, descrição preservada na retentativa, prévia sem download automático, rejeição de conteúdo incompatível e limpeza de URLs temporárias.
- Tipos, compilação e verificação de dependências aprovados. Navegação com serviços fictícios em Chromium nas larguras 1536, 430, 390 e 320 pixels, com leitura do PDF concluída no computador; WebKit em 390 pixels com abertura explícita do PDF em outra aba. iPhone e Android físicos não foram utilizados.

O responsável confirmou a aplicação do SQL 31 em 12/12/2026. A conferência de leitura no Supabase confirmou a coluna, o limite validado, o RLS ativo e o bucket privado. Nenhum dado ou comprovante de produção foi alterado durante os testes. A publicação está descrita no [registro desta entrega](publicacoes/2026-12-12-comprovantes-coordenadores.md).
