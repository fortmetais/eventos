# Comprovantes de pagamento

Na ficha de uma inscrição gravada, abra **Comprovantes de pagamento**. Administradores da plataforma e organizadores da organização podem anexar, baixar e remover arquivos. É possível guardar vários comprovantes em cada ficha. São aceitos PDF, JPEG e PNG de até 10 MB por arquivo.

O vínculo pertence à inscrição. Assim, fichas nativas, importadas e avulsas já concluídas usam o mesmo fluxo. Anexar ou remover comprovantes registra uma entrada de auditoria documental. A situação da inscrição continua sendo consultada em **Departamento e decisão**.

## Configuração

1. Em instalações novas, use as migrações Prisma. No Supabase com instalação gradual, execute `database/manual/28_comprovantes_pagamento.sql`.
2. Com as credenciais de servidor do projeto correto, execute `npm run payment-receipts:setup -w @fac/api`. O bucket privado padrão é `comprovantes-inscricoes`. Se necessário, configure `SUPABASE_PAYMENT_RECEIPTS_BUCKET` antes da preparação.
3. Confira que políticas do Storage existentes não concedem acesso direto ao novo bucket para `anon` ou `authenticated`. O FAC autentica cada solicitação e entrega o download pela API.

## Recuperação e retorno

Um comprovante removido da ficha perde acesso imediatamente. Se o armazenamento estiver indisponível, o registro preserva a pendência de exclusão. Execute `npm run payment-receipts:cleanup -w @fac/api` no ambiente correspondente para tentar de novo. O comando informa quantas remoções ainda estão pendentes.

Em caso de retorno do código, preserve a tabela, os registros e o bucket. Uma nova implantação compatível volta a disponibilizar os comprovantes já anexados.
