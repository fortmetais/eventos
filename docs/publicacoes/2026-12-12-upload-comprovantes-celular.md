# Envio de comprovantes pelo celular

## Problema e evidências

A mensagem genérica **Não foi possível anexar o comprovante** era usada para exceções sem uma resposta HTTP tratada, como falhas na leitura do arquivo ou no transporte. Isso dificultava distinguir um arquivo indisponível de uma resposta de erro da API.

Uma reprodução local no Chrome comprovou a classe de falha de arquivos com referência ao disco: limpar o seletor sem modificar o arquivo funcionou; modificar a origem depois da seleção produziu `TypeError` / `ERR_UPLOAD_FILE_CHANGED`, sem POST recebido pelo servidor. Criar uma cópia dos bytes em memória antes de modificar a origem preservou o conteúdo e permitiu o envio. **Esse teste não comprova a causa específica no aparelho relatado, nem atribui a falha apenas à limpeza do seletor.**

## Correção

- O seletor permanece válido enquanto os arquivos são preparados. Cada arquivo é lido de forma cancelável e sequencial, conferindo o tamanho dos bytes lidos e o limite de 10 MB antes do envio.
- O POST usa um arquivo independente, criado com os bytes lidos. Uma falha mantém essa cópia para tentar novamente com o mesmo identificador e descrição, sem depender de reler o arquivo original e sem duplicar comprovantes.
- A leitura de um arquivo não bloqueia a descrição antes de qualquer envio. Erros de leitura permitem escolher o mesmo arquivo novamente. Falhas de transporte e respostas HTTP mantêm mensagens diferentes e úteis.
- Selecionar um arquivo novamente usa os bytes da nova seleção. Se houver um envio anterior com o mesmo identificador, a API continua conferindo o conteúdo; não substituímos silenciosamente o arquivo por uma cópia antiga. Retirar o último item permite iniciar outro envio do mesmo arquivo.
- Uma resposta sem os metadados essenciais não é tratada como confirmação do anexo. O envio permanece disponível para conferência pela mesma solicitação.
- Fechar a ficha, mudar de contexto ou perder a permissão cancela a preparação. A aplicação não grava os bytes em localStorage ou IndexedDB.
- PDF, JPG e PNG, os limites, as permissões, o armazenamento privado, a prévia, a remoção e a auditoria existentes são preservados. Não há processamento simultâneo de toda a seleção nem redução silenciosa da qualidade dos arquivos.

**Não há alteração no backend, SQL, bucket, credencial ou variável de ambiente.**

## Validação

- Interface: 829 testes aprovados, incluindo 24 casos do componente de comprovantes.
- Verificações de tipos, compilação de API e interface e conferência automática das dependências aprovadas.
- Percurso final em Chromium, com computador de 1536 px e identificação móvel Android de 390 px, e em WebKit de 390 px: seleção, envio de PDF/JPEG, descrição, prévia, download e remoção aprovados.
- Os testes de navegador usam arquivos fictícios e um receptor HTTP somente no computador local, conferindo os bytes, as descrições e os identificadores recebidos. Nenhum comprovante real foi enviado ou alterado durante a validação.
- A reprodução do arquivo de origem modificado pode ser repetida com `node scripts/browser-receipt-file-read-check.mjs`. Simulação de Android e WebKit não substitui a conferência final em um telefone físico.

## Referências técnicas

A [File API](https://w3c.github.io/FileAPI/#file-error-read) prevê falhas de leitura quando a origem deixa de estar disponível. O [leitor de upload do Chromium](https://chromium.googlesource.com/chromium/src/+/main/net/base/upload_file_element_reader.cc) verifica mudanças na origem. O [HTML Standard](https://html.spec.whatwg.org/multipage/input.html#dom-input-value-filename) descreve a limpeza do seletor, sem estabelecer que ela invalide por si só todos os objetos `File` já guardados.

## Publicação e retorno

- Código anterior: `4d219e3c6e487f9eeb3b05f03c0a7d7d492d300c`.
- Implantação anterior: `01a26cd9-d9cf-7fce-9800-637e9a1806cc`.
- Tag de retorno: `rollback-upload-comprovantes-mobile-20261212`.
- Tag da versão validada: `release-upload-comprovantes-mobile-20261212`.

Em eventual retorno, restaurar apenas o código anterior, mantendo todos os comprovantes, descrições, auditorias, arquivos privados e identificadores de envio. Não executar SQL de reversão nem apagar dados.
