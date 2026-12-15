# Cards de eventos

Os cards usam a base visual `review-event-card`: capa no topo, identificação e informações do evento no corpo, e ações da área no rodapé. O componente `EventCardArtwork` centraliza a capa e preserva o conteúdo de situação recebido por cada tela.

## Áreas conferidas

| Área | Componente | Informações e ações preservadas |
| --- | --- | --- |
| Explorar eventos | `Explore.EventCard` | Tipo, evento, datas, paróquia, local, situação das campanhas, inscrição de campistas/servos e detalhes públicos. |
| Minha área / Meus encontros | `ProfileEventCard` | Tipo de participação, equipe, protocolo, datas, paróquia e situação da inscrição; destino público ou visão geral conforme acesso. |
| Eventos da paróquia — preparação e gestão completa | `AdminEventCard` | Situação do evento, períodos de campanha, departamentos/vagas e todos os botões condicionais de edição, configuração, fichas, mensagens, medalhas e publicação. |
| Entrada de inscrições por campanha | `ReviewRegistrations` | Servos/campistas separados, datas, cidade, período, situação, contagem e destino da campanha. A lista/grid de pessoas e seus controles permanecem iguais. |
| Administração global / Eventos | `PlatformEventCard` | Tipo, evento, paróquia, datas, cidade, situação e total; Visão geral, Inscrições e Gerir evento. Pesquisa, filtros e carregamento de mais resultados permanecem na página. |

## Capas

1. Preferir `imageThumbnailUrl`, depois `imageUrl` e `mobileImageUrl`.
2. Se uma imagem falhar, tentar a próxima. Sem imagem utilizável, exibir um ícone ou o fallback específico da área.
3. Manter nome, informações, situação e ações mesmo quando não existe capa.
4. O texto alternativo identifica a capa do evento; as situações de evento, campanha e inscrição continuam distintas.
5. A API retorna endereços públicos de arte. Chaves internas de armazenamento não precisam fazer parte do contrato dos cards.

## Limites

Selects de evento, indicadores do dashboard, árvore de acessos, cabeçalhos de formulário, listas de reuniões, participantes, lotes de importação e modelos de medalhas têm outras funções. Eles mantêm a apresentação própria. A página pública de um evento já possui seu banner e suas opções de campanha.

Não é necessária migração de banco para esta padronização.
