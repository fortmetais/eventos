# Publicação — padrão dos cards de eventos

Data: 15/12/2026.

## Escopo

Eventos da Administração global passam a usar cards com capa, tipo, nome, paróquia, datas, cidade, situação e total de inscrições. Visão geral, Inscrições e Gerir evento mantêm os mesmos destinos. Pesquisa, filtros, paginação e permissões permanecem iguais.

O componente `EventCardArtwork` centraliza o carregamento de capas nas páginas públicas, Minha área, Eventos da paróquia (preparação e gestão), escolha de campanhas de inscrições e Administração. Ele tenta miniatura, imagem original e imagem móvel, preservando informações e ações quando as imagens faltam ou falham.

A resposta administrativa de eventos acrescenta apenas URLs opcionais. Chaves internas de armazenamento não são retornadas. A mudança em Inscrições está restrita à capa dos cards de escolha da campanha; a lista/grid dos participantes e seus controles continuam iguais.

O mapa das áreas e dos componentes está em `docs/padroes-cards-eventos.md`.

Não há migração, SQL, bucket ou variável de ambiente novos.

## Validação

- 195 testes de interface dos cards, perfil, edição, preparação, campanhas e Administração aprovados.
- 20 testes de API administrativa aprovados, incluindo URLs, ausência de chaves internas, filtros e paginação.
- Tipos, compilação completa e verificação de dependências aprovados.
- 30 verificações de navegador local com dados fictícios em 320, 390, 430, 768 e 1440 pixels. Sem transbordamento horizontal, erros JavaScript ou gravações reais.
- Capas alternativas, evento sem capa, campos, contagens, botões e destinos conferidos em seis áreas/modos.

## Retorno

Código anterior: `40d6bc1c45d206e305f98e00012372feb74ce6e1`.

Tag: `rollback-padrao-cards-eventos-20261215`.

Branch fixa: `codex/rollback-padrao-cards-eventos-20261215`.

Build anterior na Hostinger: `01a27993-9fd5-726a-aefb-3da5250224d4`.

Para voltar, publicar essa branch em `facnsaloanda.com.br`, mantendo Node 24, Express, build `build:hostinger`, entrada `apps/api/dist/index.js` e as variáveis atuais. O banco permanece intacto. A referência anterior já mantém os controles de segurança e os cards de Meus encontros publicados.

Para manter a main como fonte de publicação, reverter apenas o commit desta padronização e publicar a reversão. Não apagar histórico com reset ou push forçado.
