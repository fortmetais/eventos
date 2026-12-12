# Publicação e retorno das fotos dos participantes

## Versão anterior preservada

- Site: `facnsaloanda.com.br`.
- Commit anterior: `fb8c4aa79952fbf7cbce09409049c9b6e35adbe8`.
- Tag anterior: `rollback-fotos-participantes-20261212`.
- Publicação anterior da Hostinger: `01a26a86-f4e1-7ad9-a7b5-a1d3df181914`.
- A atualização das fotos será identificada por `release-fotos-participantes-20261212`.

Não há migração, alteração de variáveis de ambiente ou de bucket nesta publicação.

## Retorno pelo GitHub e pela implantação automática

Com o diretório de trabalho limpo, conferir se existem publicações posteriores que também precisem ser consideradas. Para desfazer somente esta atualização na branch principal:

```powershell
git switch main
git pull --ff-only origin main
git revert --no-edit release-fotos-participantes-20261212
git push origin main
```

O envio inicia uma nova publicação pelo fluxo automático existente. Aguardar a conclusão da Hostinger, conferir o commit publicado e verificar `/api/v1/health`, `/api/v1/readiness` e as páginas de inscrições e reuniões. Se houver conflito no revert, revisar os arquivos antes de continuar; não usar envio forçado ou descartar mudanças posteriores.

## Preservação dos dados

O retorno é apenas do código. Manter as fotos, metadados e auditoria gravados no Supabase; não excluir arquivos, restaurar o banco ou desfazer os SQLs existentes.

A versão anterior não inclui as novas miniaturas e pode não apresentar na ficha as fotos adicionadas ou substituídas pelo novo fluxo administrativo. As imagens e seus vínculos permanecem preservados para a retomada de uma versão compatível. Presenças, observações, candidaturas e permissões não são revertidas.
