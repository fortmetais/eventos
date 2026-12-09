# Correção das dependências — 09/12/2026

## Alterações

| Dependência | Anterior | Corrigida | Uso                                                                              |
| ----------- | -------- | --------- | -------------------------------------------------------------------------------- |
| Nodemailer  | 10.2.1   | 10.6.5    | Composição e envio de e-mails; cobre os dois avisos do painel                    |
| Unzipper    | 0.10.14  | 0.12.5    | Dependência transitiva do ExcelJS                                                |
| Form Data   | 4.0.6    | 4.0.7     | Requisições multipart dos testes/API HTTP                                        |
| Glob        | 7.2.3    | 14.0.6    | Expansão síncrona de arquivos por archiver-utils                                 |
| ws          | 8.22.0   | 8.23.0    | Dependência de desenvolvimento do jsdom; aviso adicional encontrado na auditoria |

Os overrides ficam no manifesto raiz. Glob é atualizado somente sob archiver-utils: o consumidor usa `glob.sync`, cuja compatibilidade foi conferida por testes reais. ExcelJS e Archiver mantêm suas versões; não foi aplicado o downgrade de ExcelJS sugerido pelo comando automático de auditoria. O override de UUID 11.1.1 continua preservado.

## Por que usar Unzipper 0.12.5

O painel indicava 0.12.4, mas o pacote instalado ainda usava a comparação de prefixo vulnerável nos dois extratores. O teste com um ZIP contendo `../dest-evil/escaped.txt` reproduziu escrita no diretório irmão, restrita ao ambiente temporário de teste. A versão 0.12.5 usa contenção por `path.relative`. A verificação automática passa a rejeitar também a versão 0.12.4, além das anteriores.

## Proteções automáticas

`npm run dependencies:check` valida versões no lockfile, resoluções efetivas pelos consumidores e manifests de todas as cópias monitoradas instaladas, incluindo cópias aninhadas. A checagem de UUID/ExcelJS é mantida. O projeto continua exigindo npm >=11.19.0 para aplicar corretamente overrides através dos workspaces.

Os testes de regressão ficam em `scripts/check-dependency-security.test.mjs`; executá-los com `node --test scripts/check-dependency-security.test.mjs`. Eles usam mensagens compostas em memória, servidores locais e arquivos fictícios em diretório temporário, sem enviar e-mails reais ou acessar dados de participantes.

Após uma instalação limpa, executar `npm run db:generate` antes dos testes de API/banco. A instalação pode não executar automaticamente o postinstall do Prisma, e os arquivos gerados anteriores são removidos por `npm ci`. O comando `build:hostinger` já inclui a geração explícita.

## Verificação local final

- Instalação limpa com npm 11.19.0: aprovada, com zero vulnerabilidades na auditoria.
- Auditoria completa após as atualizações: zero vulnerabilidades conhecidas de produção ou desenvolvimento. Isso não substitui as regressões locais nem garante ausência de falhas ainda não publicadas.
- Regressões de segurança: **64 testes aprovados**, incluindo redirecionamentos HTTP, isolamento de anexos, CRLF, Glob, os dois extratores de ZIP e execução efetiva do checker no Windows.
- Banco PostgreSQL descartável/API: **697 testes aprovados em 53 arquivos**. Interface: **596 testes aprovados em 61 arquivos**. Nenhuma base existente utilizada.
- Tipos, compilação e inicialização pelo carregador da Hostinger aprovados. O único aviso da compilação é o tamanho do pacote principal, já existente.

## Referências consultadas

- [Nodemailer: cabeçalhos em redirecionamentos](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-qmf5-h269-h7pm).
- [Nodemailer: isolamento dos anexos de mensagens](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-w5r8-mmxv-957g).
- [Form Data: escape dos cabeçalhos multipart](https://github.com/form-data/form-data/security/advisories/GHSA-wxgx-7vwv-qx7f).
- [Glob: exclusões com chaves no diretório](https://github.com/isaacs/node-glob/security/advisories/GHSA-c6wh-w8c3-cv3g).
- [Unzipper: travessia de diretórios](https://github.com/ZJONSSON/node-unzipper/security/advisories/GHSA-2756-j7rr-9464). A indicação do painel não substitui a validação do pacote instalado.
- [ws: respostas pong sem limite](https://github.com/websockets/ws/security/advisories/GHSA-37g9-w4hg-h9qr).

## Publicação e retorno

Esta entrega não altera dados, tabelas, permissões, mensagens ou variáveis de ambiente. A compilação da Hostinger deve executar a instalação limpa com o lockfile e as verificações de segurança antes de publicar.

A referência anterior é `9ba7d7b626674bff77b8596f9517538533c35bc1`, preservada pela tag `rollback-seguranca-20261209` e pelo build anterior da Hostinger `01a25a85-aafc-7181-b623-a94401223e66`. Em caso de regressão funcional, republicar o build anterior e reverter o commit desta entrega, preservando o histórico. O retorno também restaura as dependências vulneráveis: deve ser temporário, acompanhado de correção e nova publicação. Não executar SQL no retorno.

Cópia local do código anterior: `.local/rollback-seguranca-20261209-9ba7d7b.zip`.

O painel usa verificações periódicas e pode mostrar o resultado da verificação anterior até a próxima análise. Conferir a versão instalada e a data da análise antes de repetir uma atualização.
