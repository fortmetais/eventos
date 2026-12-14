# Correções de segurança do Nodemailer

## Alteração

Atualização restrita do Nodemailer de **10.6.5 para 10.6.7**, com versão exata no manifesto da API e no lockfile. Nenhum outro pacote foi atualizado.

Os dois alertas informados pela Hostinger afetam versões até 10.6.6:

| Alerta                                                                                                  | Gravidade | Correção                                                                                  |
| ------------------------------------------------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------- |
| [GHSA-2rr7-3r8j-j22f](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-2rr7-3r8j-j22f) | Alta      | Rejeitar endereços ambíguos com outro domínio após a caixa postal.                        |
| [GHSA-7j7x-qp4q-rwj3](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-7j7x-qp4q-rwj3) | Moderada  | Preservar o destinatário completo em endereços com espaços ou comentários junto ao ponto. |

A versão corrigida foi conferida no registro npm e nas [notas oficiais da versão 10.6.7](https://github.com/nodemailer/nodemailer/releases/tag/v10.6.7).

## Proteção contra regressões

- Piso da verificação automática elevado para 10.6.7, inclusive nas cópias aninhadas do lockfile e da instalação.
- Testes impedem a aprovação de 10.6.5 e 10.6.6 mesmo quando a dependência principal já estiver corrigida.
- Testes com o Nodemailer instalado usam transporte em memória para conferir o destinatário dos dois casos de segurança, endereços comuns, nomes de exibição e listas separadas por vírgula.
- Nenhuma mensagem é enviada por SMTP nos testes.

## Compatibilidade

Convites e cadastros continuam com as validações existentes. A recuperação de senha permanece no Supabase Auth. As configurações SMTP, as políticas de envio, os contratos da API e as regras de negócio não foram modificados.

Endereços antigos malformados podem passar a registrar falha de envio em vez de serem entregues para uma caixa interpretada de forma diferente. O histórico e as respostas dos convites permanecem preservados.

Não há SQL, alteração de bucket ou nova variável de ambiente.

## Validação

- 82 testes de segurança aprovados, incluindo os casos reais em memória dos dois advisories.
- 500 testes da API aprovados; 396 testes dependentes de ambiente de integração ficaram ignorados nesta execução. Não foi utilizado banco real ou descartável nesta atualização de dependência.
- 829 testes da interface aprovados na execução final, com 77 arquivos de teste.
- Tipos, compilação da API e da interface, verificação das dependências e formatação dos arquivos alterados aprovados.
- Auditoria npm: zero vulnerabilidades em todas as gravidades.

Na primeira execução da interface, um teste existente de rolagem contínua excedeu os 5 segundos enquanto outras verificações pesadas rodavam em paralelo. O caso passou isoladamente e a suíte completa passou ao ser repetida sem essas tarefas concorrentes, sem modificar o teste ou o código da interface.

A auditoria npm é complementar aos testes locais, pois os bancos públicos de alertas podem demorar a incorporar um advisory recém-publicado.

## Publicação e retorno

- Versão anterior: `ed9e1c1f150e893d64e907934b03ab2637e75e13`.
- Implantação anterior na Hostinger: `01a26cfb-fee2-7d22-8ba7-b064048122b2`.
- Tag de retorno: `rollback-nodemailer-20261214`.
- Tag da versão validada: `release-nodemailer-20261214`.

O retorno restaura somente o código, sem reverter dados. Como a versão anterior contém a dependência vulnerável, utilizá-la apenas como medida temporária em caso de regressão, priorizando uma nova correção.

O painel de vulnerabilidades da Hostinger usa varreduras periódicas e pode manter o resultado anterior até a próxima análise. Conferir a versão implantada e a data da varredura antes de interpretar um alerta remanescente.
