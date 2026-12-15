# Publicação — card de Próximos eventos

Data: 15/12/2026.

## Escopo

Atualiza somente o card público de eventos: capa com alternativas em caso de falha, situação das inscrições, nome, datas, paróquia e local. Preserva os links e regras das campanhas e mantém o acesso aos detalhes por URL curta. O CSS está limitado ao card público; lista/grid de inscrições e suas ações permanecem iguais.

Arquivos: `Explore.tsx` (importação de CSS e função EventCard), `Explore.css` e `Explore.test.tsx`. As demais modificações locais em andamento não fazem parte desta publicação.

Nenhuma alteração de API, banco, bucket ou variável de ambiente. Nenhum SQL necessário.

## Validação da versão isolada

- Seis testes de Explore aprovados, incluindo links, campanhas fechadas, capa e alternativas de imagem.
- Tipos, compilação completa e compatibilidade de inicialização da Hostinger.
- Chrome: larguras de 320, 390, 430, 768 e 1440 pixels, sem rolagem horizontal; pesquisa, teclado, URL curta e abertura dos detalhes; dados simulados sem gravações.
- Após a implantação: conferir build concluído e o card real em `/eventos` no computador e celular.

## Ponto de retorno

Código anterior: `3dd4eeafa4923a4db1dec2cdd150c443af33ce03`.

Tag: `rollback-card-proximos-eventos-20261215`.

Branch fixa para recuperação: `codex/rollback-card-proximos-eventos-20261215`.

Build anterior na Hostinger: `01a27642-5397-785e-9bca-fe8d4dfc990f`.

Para retornar, publicar a branch fixa acima no domínio `facnsaloanda.com.br`, usando as configurações existentes: Node 24, Express, build `build:hostinger` e entrada `apps/api/dist/index.js`. Preservar todas as variáveis de ambiente e o banco. Para manter a main como fonte de publicação, reverter somente o commit desta melhoria e publicar a reversão, sem reset ou push forçado.

A referência anterior já contém a Administração e os controles de segurança de contas publicados. Não usar versões antigas que removam esses controles.