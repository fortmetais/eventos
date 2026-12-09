# Inscrições avulsas — entrega de 09/12/2026

## Alteração

Pré-inscrição para servos e campistas criada por administrador/organizador, com nome, destino e telefone opcional. O participante completa a ficha por link próprio, sem conta obrigatória, e conclui como **Aceita e alocada**. O fluxo individual permite pausa/período público encerrado, mas não evento cancelado/concluído. Vaga é validada e ocupada somente ao concluir.

Link com validade de 15 dias, renovação com invalidação da credencial anterior, revogação, retomada, progresso e origem `ADMIN_INVITE`. Não altera inscrições importadas existentes nem cria cargos/contas. Não envia mensagens automaticamente. Lista/grid e ações das linhas existentes foram preservadas.

## Validação

- 746 testes da API em 57 arquivos e 662 da interface em 66 arquivos aprovados, usando PostgreSQL descartável.
- Instalação Prisma, atualização gradual e reaplicação do SQL 25 aprovadas, com isolamento e capacidade concorrente.
- Tipos, compilação, verificação de dependências e carregador da Hostinger aprovados.
- Seis percursos locais: servos e campistas em 1536, 390 e 320 pixels, sem rolagem horizontal. Capturas em `.local/screenshots/registration-invitations-*`.
- Permanece aviso anterior de tamanho do pacote principal. Safari/iPhone e Android físicos não foram homologados nesta execução; WhatsApp real não recebeu mensagens de teste.

## Banco e ativação

SQL 25 aplicado ao projeto `eventos-beta` (`tdtlkhfbdxrxbwrwumum`) antes da publicação da API. Conferência somente leitura: tabela `inscricoes.convites_inscricao`, RLS habilitada, zero privilégios diretos de PUBLIC/anon/authenticated, oito índices, gatilho de escopo ativo e zero convites inicialmente. Restrição de origem ampliada para `ADMIN_INVITE`, preservando PUBLIC_FORM/IMPORT e seus requisitos.

Não é necessária nova variável. `REGISTRATION_LINK_SECRET` existente deve ser preservada. Exigir `registrationInvitationsReady:true` em `/api/v1/readiness` e `/api/v1/config`, mantendo os demais serviços prontos. Conferir a página inicial, login, rota pública, APIs protegidas e nova página sem criar registros fictícios em produção.

## Retorno

- Tag no GitHub: `rollback-avulsas-20261209`.
- Código anterior: `f7d16dde830e0f594d3876f59cf58394502b878c`.
- Build anterior observado: `01a25c66-d4be-7f9d-8d53-d90638d2d62d`.
- Cópia local anterior: `.local/rollback-avulsas-20261209-f7d16dd.zip`.

Antes de voltar a um código que desconheça convites avulsos, revogar os convites ainda não concluídos na gestão atual, invalidando seus tokens de rascunho sem apagar as respostas. Restaurar o código por um commit de reversão revisado/deployment anterior, preservando a sincronização de `main`, sem force-push. Manter SQL 25, inscrições, arquivos e auditoria. Não excluir dados para retornar.

O SHA publicado, build efetivo e verificações finais ficam em `.local/publicacao-avulsas-20261209.json`, sem credenciais. Guia: [Inscrições avulsas](../docs/inscricoes-avulsas.md).
