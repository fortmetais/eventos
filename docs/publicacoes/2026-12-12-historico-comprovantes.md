# Comprovantes no Histórico de edições

## Alteração

- A aba **Histórico de edições** e o histórico da ficha passam a reunir correções, fotos e comprovantes.
- Cada inclusão ou remoção de comprovante identifica ação, arquivo, responsável, data e horário de Brasília. Quando o responsável não informou nome no perfil, os eventos de comprovante usam seu e-mail para identificá-lo no histórico privado.
- Os registros existentes são consultados diretamente: não são recriados nem duplicados. A remoção ou limpeza do arquivo no armazenamento não apaga o registro da ação.
- A ficha aberta atualiza seu histórico após anexar ou remover arquivos; lotes com sucesso parcial também atualizam, sem reenviar arquivos concluídos nem desmontar a fila.
- Administradores, organizadores e coordenadores gerais mantêm os escopos atuais. Secretaria preserva o acesso anterior a correções/fotos, sem receber o histórico de comprovantes. Coordenadores de departamento/equipe não recebem acesso adicional ao histórico.

## Contrato e dados

`kind` e `receiptName` acrescentam o tipo da ação e o nome do comprovante às respostas de histórico. Os campos anteriores de resumo/diferenças permanecem disponíveis. O histórico não fornece links, tokens, caminhos do armazenamento ou conteúdo dos anexos.

Uma fonte SQL compartilhada associa as auditorias já gravadas ao comprovante e à inscrição, conferindo organização, evento, campanha e arquivo. Os filtros e o cursor ordenam todos os tipos de registro em conjunto. Sem a tabela do SQL 28, os registros de correção/foto continuam funcionando.

**Não é necessário SQL novo, migração, bucket ou variável de ambiente.** As estruturas dos comprovantes já foram conferidas na entrega anterior.

## Verificação

- PostgreSQL descartável: 879 testes da API aprovados, incluindo cursor misto, eventos novos entre páginas, comprovantes antigos/removidos, isolamento, metadados forjados, compatibilidade gradual e proteção dos perfis.
- Interface: 795 testes aprovados, tipos, compilação e verificação de dependências aprovados.
- Chromium com serviços fictícios em 1536, 430, 390 e 320 pixels; WebKit em 390 pixels com interação por toque. Inclui navegação histórico/ficha/retorno, pesquisa, datas, paginação, autoria e horário. Fluxos de anexar/prévia/remoção também revalidados. iPhone e Android físicos não foram utilizados.

## Publicação e retorno

Publicar pela `main` na integração automática existente para `facnsaloanda.com.br` e conferir o commit concluído na Hostinger, a integração contínua e a saúde/prontidão da API.

- Código anterior: `08d5fcdaa542f38bc01cb558abb5705374977383`.
- Implantação anterior: `01a26bac-2a0b-72c8-a664-96f4a7eff482`.
- Tag de retorno: `rollback-historico-comprovantes-20261212`.
- Tag prevista da versão validada: `release-historico-comprovantes-20261212`.

Se necessário, restaurar a implantação anterior ou criar novo commit de reversão desta entrega, preservando alterações posteriores e sem envio forçado. Manter auditorias, comprovantes, descrições e arquivos privados. A versão anterior continua operando os anexos, mas não os apresenta no histórico unificado. Não apagar nem reverter dados para retornar o código.
