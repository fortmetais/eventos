# Publicação — identidade FAC e terminologia de paróquias

Data: 15/12/2026.

## Escopo

- Logo FAC no cabeçalho e favicon da aplicação e do cartaz.
- Nova arte e enquadramento do banner da página pública de eventos, com composição adaptada ao celular.
- Padronização dos textos de organização para paróquia em telas, nomes acessíveis, mensagens, documentação e modelos para usos futuros.
- Testes e dados fictícios atualizados. Os percursos de navegador também simulam a consulta existente a `/platform-info`, sem depender de serviços reais.

As rotas, chaves de API (inclusive `organizacao` nas mensagens), papéis, permissões, decisões, alocações e regras de inscrição foram preservados. O card de Próximos eventos da publicação anterior continua incluído. Não há migração, SQL, bucket ou variável de ambiente novos.

## Validação

Aprovados: 975 testes de API/banco em 74 arquivos e 879 testes de interface em 82 arquivos, por npm run test:database. PostgreSQL descartável encerrado ao final. Tipos, compilação completa, verificação de dependências e inicialização da Hostinger também aprovados. A primeira execução paralela separada da interface sofreu timeouts; os 150 cenários relacionados passaram isoladamente e a execução completa posterior passou integralmente.

Percursos no Chrome com dados fictícios: senha/recuperação, autorização de responsável, campistas, mensagens, convites de inscrição, gestão de acessos e revisão de inscrições. Conferência visual em 320, 390, 430, 768 e 1440 pixels, incluindo logo/favicon, menu, banner e card público.

A validação de produção é somente leitura: conferir o build concluído no SHA publicado, `/eventos`, navegação ao evento, favicon, capa e saúde da API. Não usar contas reais para testar bloqueios, convites ou alterações de fichas.

Durante os testes, outra publicação integrou o mesmo pacote visual e um ajuste do diagnóstico na main (69cb14164dc681d41e016d9264d299456db11d0a). Essa publicação foi integrada sem descartar alterações. Os testes e a compilação do diagnóstico foram revalidados na integração final.

## Retorno

Código anterior: `4bee8528da49bfb8e0f71e5c2d4cdf1fe3e94f22`.

Tag: `rollback-identidade-paroquias-20261215`.

Branch fixa: `codex/rollback-identidade-paroquias-20261215`.

Build anterior à atualização visual: `01a27948-4fff-7abc-9e35-8830cee1e39b`.

Ponto adicional imediatamente anterior à integração final: `69cb14164dc681d41e016d9264d299456db11d0a`, tag `rollback-integracao-fac-20261215` e branch `codex/rollback-integracao-fac-20261215`. Build correspondente: `01a27965-b021-771e-9423-9a7341d849ba`.

Para voltar, publicar essa branch no domínio `facnsaloanda.com.br`, preservando a configuração: Node 24, Express, build `build:hostinger`, entrada `apps/api/dist/index.js` e todas as variáveis atuais. A branch já contém a Administração com os controles de segurança de contas e o card público anterior. Não modificar o banco.

Para conservar a main como fonte da Hostinger, reverter somente o commit desta atualização e publicar a reversão. Não usar reset nem push forçado para apagar histórico.