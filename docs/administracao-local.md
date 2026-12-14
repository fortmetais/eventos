# Administração da plataforma — revisão local

Este guia descreve a prévia isolada, com dados fictícios. A publicação foi autorizada em 14/12/2026 e preparada sobre a versão atual da plataforma, preservando conquistas e as permissões das medalhas. O procedimento de retorno está em `docs/retorno-administracao.md`.

## Iniciar

Na pasta da cópia isolada, execute `npm run dev:admin-local`. O comando gera o Prisma Client, compila a aplicação, cria um PostgreSQL descartável e sobe a API e a interface juntas. Requer os binários locais PostgreSQL; `PG_BIN` pode apontar para outra instalação.

Não execute `db:generate` enquanto os testes ou o servidor usam o Prisma no Windows: o sistema impede substituir a DLL em uso. Encerre essas execuções primeiro.

- Central de testes: <http://127.0.0.1:5197/__local/>
- Administração: <http://127.0.0.1:5197/admin>
- Administrador: `admin@plataforma.test`
- Segundo administrador: `admin2@plataforma.test`
- Senha fictícia de todas as contas: `TesteLocal#2026`

A central permite entrar como Organizador, Secretaria, Saúde, coordenações, participante e pessoa com vínculos em duas organizações. Essas contas existem somente neste ambiente. O perfil bloqueado serve para testar desbloqueio. Reiniciar cria novos dados; `Ctrl+C` encerra o servidor e seu banco. A execução escuta somente no próprio computador.

## O que foi incluído

Navegação administrativa com visão geral, organizações, usuários, acessos, eventos, auditoria, solicitações, configurações e diagnóstico. Listagens consultam o servidor com filtros e lotes de até 50 itens. A árvore de acessos e o fluxo real de análise de medalhas são reutilizados.

O detalhe da conta reúne vínculos, cargos, segurança e histórico. Bloquear, desbloquear e encerrar sessões exigem motivo e revisão atual. O bloqueio é efetivo no banco antes da sincronização com o Auth; uma falha externa permanece visível e pode ser repetida. Não é permitido bloquear a própria conta nem deixar a plataforma sem administrador ativo. Revogar sessões considera o momento original da autenticação por senha, inclusive após refresh.

Nome e contatos valem para o shell autenticado. Tipos de eventos são copiados explicitamente para a organização; modelos de mensagens vão para o rascunho do editor e só são persistidos pelo salvamento normal. Nada substitui mensagens ou eventos existentes automaticamente. A página inicial pública e o cartaz permanecem como estavam.

Diagnóstico é de leitura. Não há edição de segredos, infraestrutura, SQL, deploy ou flags pelo painel. Auditoria exibe autoria, data, ação e campos alterados, sem valores sensíveis, tokens, links pessoais ou conteúdo de saúde.

## Percurso de revisão

1. Consulte as nove áreas e os indicadores. Busque uma conta e carregue mais de 50 registros.
2. Abra Organizador de teste, entre em Segurança e faça bloqueio/desbloqueio com motivo. Confira o Histórico e a Auditoria global.
3. Na central, simule falha do provedor; bloqueie uma conta, confira a pendência e use a repetição após desativar a falha.
4. Encerre sessões de uma conta aberta em outro navegador/contexto. O próximo acesso protegido exige autenticação nova; refresh não recupera uma sessão revogada.
5. Altere nome/contatos e confira o shell autenticado. Crie tipos e modelos; copie somente por ação explícita da organização.
6. Abra a solicitação fictícia de medalha e confira que o item correto aparece no fluxo de revisão existente.
7. Entre como Organizador, Saúde ou participante e confira a negativa da Administração, inclusive por URL direta.
8. Confira menus recolhíveis, foco, teclado e formulários no celular.

Auth, Storage e e-mail são simulados. Links externos e conexões externas ficam bloqueados na prévia. Nenhuma conta, convite, mensagem ou arquivo de produção é usado.

## Banco e publicação

O SQL aditivo preparado é `database/manual/35_administracao_plataforma.sql`, equivalente à migration `202612140004_platform_administration`. Cria quatro tabelas privadas com RLS e acrescenta os campos de segurança das contas. Ele será necessário antes de uma publicação futura, e deve ser aplicado e conferido antes da API de produção. A execução da prévia continua usando somente o banco descartável.

Para publicar: revisar visualmente, confirmar o SQL no ambiente descartável, criar ponto de retorno, aplicar a migração antes da API, publicar por autorização explícita e conferir saúde/permissões. Um retorno de código deve preservar bloqueios e revogações já aplicados; não retornar a uma versão que ignore esses controles sem um procedimento de manutenção que impeça o acesso das contas bloqueadas.

## Verificações reproduzíveis

- `npm run typecheck`
- `npm run build` (inclui a checagem de dependências)
- `npm run test:database` (API e interface, todos os bancos temporários)
- `npm run test:admin-local` (migrações e casos específicos em banco descartável)
- Com a prévia iniciada: `node scripts/browser-platform-admin-check.mjs`

O teste de navegador grava evidências em `.local/screenshots/platform-admin`. Larguras simuladas não equivalem à validação em aparelhos físicos; Safari/iPhone e Android reais devem ser revisados antes da publicação.
