# Comprovantes por coordenação, descrições e prévia

## Entrega

- Coordenação geral pode anexar, consultar e baixar comprovantes no próprio evento; coordenadores de departamento/equipe acessam somente as inscrições de seus grupos atuais. Administração e Organização continuam podendo remover anexos.
- Seleção de vários arquivos, com descrição opcional de até 500 caracteres por anexo. Cada envio mantém seu identificador e descrição nas novas tentativas; arquivos concluídos não são reenviados pela fila.
- O nome do arquivo abre uma prévia autenticada. Imagens aparecem no modal; PDFs usam o leitor do computador ou a abertura explícita em outra aba no celular. O download depende de ação explícita.
- Revalidação do escopo antes/depois do armazenamento, limite de 10 MB por arquivo, validação por conteúdo e limpeza das URLs temporárias. O bucket existente continua privado.

## Banco e publicação

O responsável confirmou a aplicação do [SQL 31](../../database/manual/31_descricao_comprovantes_pagamento.sql) em 12/12/2026. Uma consulta de leitura no projeto atual confirmou `descricao_pronta`, `limite_pronto`, `rls_ativo` e `bucket_privado` como `true`. Nenhum SQL de escrita foi executado pelo agente no Supabase.

Publicar pela `main` com a integração automática existente do GitHub para `facnsaloanda.com.br`. Não há nova variável de ambiente, bucket ou concessão manual de cargo. Preservar as configurações do site e conferir a implantação no commit correto, a integração contínua e a saúde/prontidão da API.

## Verificação

- 874 testes da API aprovados em PostgreSQL descartável, incluindo instalação, reaplicação do SQL, permissões combinadas, descrições, repetição de envio e revogação/troca de equipe durante operações.
- 786 testes da interface, tipos, compilação e verificação de dependências aprovados.
- Chromium com dados fictícios em 1536, 430, 390 e 320 pixels; leitura do PDF confirmada no computador. WebKit em 390 pixels validou o fluxo móvel e a abertura explícita. Não houve teste em iPhone ou Android físico.

## Retorno

- Código anterior: `a0986f55930092371427c7b8abb19417426fd2b5`.
- Implantação anterior: `01a26b89-ca49-792f-a845-880b5a096d34`.
- Tag de retorno: `rollback-comprovantes-coordenadores-20261212`.
- Tag prevista da entrega validada: `release-comprovantes-coordenadores-20261212`.

Se necessário, restaurar a implantação anterior na Hostinger ou criar um novo commit de reversão desta entrega, conferindo alterações posteriores antes de reverter. Não apagar histórico nem forçar o envio da branch. Manter o SQL 31, o bucket, as descrições e os comprovantes: a versão anterior continua compatível com a coluna adicional, mas volta às permissões e ao download anteriores. Nenhum arquivo deve ser excluído para voltar o código.
