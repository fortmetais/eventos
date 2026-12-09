# Coordenação de departamento na listagem — 09/12/2026

## Escopo

Checkbox **Coordenador?** abaixo do departamento na listagem de servos, usando os vínculos e a auditoria da Gestão de acessos. Conta vinculada e verificada recebe o acesso; sem conta, o cargo fica reservado para ativação explícita posterior. Desmarcar revoga somente a coordenação do departamento atual. Os dropdowns e botões da lista do computador ficam alinhados no topo; cards e celular mantêm sua disposição.

Não há migração, alteração de variáveis de ambiente ou envio de mensagens nesta entrega. As permissões são revalidadas no servidor e as respostas desatualizadas são rejeitadas.

## Validação anterior à publicação

- PostgreSQL descartável: **697 testes da API e 596 da interface aprovados**. Nenhuma base existente utilizada.
- Tipos, compilação, verificação de dependências e inicialização pelo carregador da Hostinger aprovados.
- Chromium com APIs fictícias: computador em lista/cards, 390 e 320 pixels, concessão, reserva, revogação, conflito e isolamento de campistas aprovados.
- Alinhamento dos controles na lista: diferença máxima de 1 pixel.
- Safari/iPhone e Android físicos ainda exigem homologação. Permanece o aviso conhecido de pacote principal acima de 500 kB.

## Referência anterior e retorno

- Repositório: `fortmetais/eventos`, branch `main`.
- Versão anterior conferida no GitHub e na Hostinger: `fef9e986978abec793b25b7c2390616b86ddb4e6`.
- Tag de retorno desta entrega: `rollback-coordenador-20261209`.
- Cópia local do código anterior: `.local/rollback-coordenador-20261209-fef9e98.zip`.
- Build anterior da Hostinger: `01a25a61-d28e-7f43-ba20-c2889df249b6`.

Para retornar, preferir republicar o build anterior pelo histórico da Hostinger e reverter no GitHub o commit desta entrega com `git revert`, preservando o histórico de `main`. Se houver commits posteriores, revisar a reversão antes de executá-la. Confirmar depois que a página inicial, a prontidão da API e a Gestão de acessos permanecem disponíveis.

O retorno do código não deve apagar tabelas, vínculos ou auditoria. Cargos concedidos após esta entrega continuarão no banco e poderão ser gerenciados pela página Gestão de acessos da versão anterior. Não revogar cargos automaticamente no retorno.
