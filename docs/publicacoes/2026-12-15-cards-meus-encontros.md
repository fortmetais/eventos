# Publicação — cards de Meus encontros

Data: 15/12/2026.

## Alteração

Os encontros de Minha área passam a usar o padrão visual com capa do evento, situação da inscrição sobre a imagem e rodapé de navegação. Tipo de participação, equipe, paróquia, datas e protocolo foram mantidos.

O destino continua definido por `profileMeetingDestination`: pessoas com acesso ao evento abrem a visão geral; os demais participantes abrem a página pública. Uma inscrição cancelada continua identificada como cancelada e não muda as permissões da conta.

`GET /me/registrations` acrescenta os endereços públicos da capa, da miniatura e da imagem móvel. A consulta permanece limitada à conta autenticada. Chaves internas de armazenamento não são retornadas. O card tenta imagens alternativas e mantém informações e navegação quando não existe capa ou o carregamento falha.

Não há migração, SQL, bucket ou variável de ambiente novos.

## Validação

- 4 testes do repositório de perfis aprovados, incluindo isolamento por conta, derivação da miniatura e ausência das chaves internas na resposta.
- 39 testes do perfil e dos destinos de navegação aprovados, incluindo estado cancelado e falha de imagens.
- 16 percursos de navegador local aprovados, com dados fictícios, cobrindo participante, coordenações, organizador e administrador em computador e celular; teclado, destinos e isolamento entre eventos e paróquias.
- Conferência de layout em 320, 390, 430, 768 e 1366 pixels.
- Tipos, compilação completa e verificação de dependências aprovados.

## Retorno

Código anterior: `a5cb309e72799bbb0abc7150900e2273cfc74c04`.

Tag: `rollback-meus-encontros-20261215`.

Branch fixa: `codex/rollback-meus-encontros-20261215`.

Build anterior na Hostinger: `01a27980-2cd4-7126-b4f7-c077def8fb23`.

Para voltar, publicar essa branch em `facnsaloanda.com.br`, mantendo Node 24, Express, build `build:hostinger`, entrada `apps/api/dist/index.js` e as variáveis atuais. Nenhuma alteração do banco é necessária. A referência mantém os controles de segurança, a Administração e as melhorias visuais já publicadas.

Para conservar a main como fonte de publicação, reverter somente o commit dos cards e publicar a reversão. Não usar reset nem push forçado para apagar histórico.
