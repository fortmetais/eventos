# Meus encontros — navegação por evento e acesso

Os cards em **Minha área → Meus encontros** são links: participantes abrem a página pública do evento; quem possui acesso administrativo ou de coordenação àquele evento abre **Visão geral** da organização com o evento selecionado. Endereços personalizados são usados quando disponíveis, com alternativa por UUID. Nome de função, equipe ou respostas da ficha não concedem acesso. A situação da inscrição não cancela um acesso de coordenação que continue válido.

Coordenações de equipe e departamento permanecem na Visão geral existente. Resumos e inscrições continuam limitados pelo servidor ao alcance autorizado, e as opções administrativas preservam suas verificações de permissão. A funcionalidade não cria vínculos nem lista novos encontros a partir de permissões: os cards continuam sendo as inscrições vinculadas à conta.

`GET /me/registrations` acrescenta o endereço do evento e o identificador/endereço da organização às informações já retornadas. O filtro por conta e os registros anteriores são preservados. Sem nova migration, variável de ambiente ou mudança de permissões.

Validação: **1.739 testes passaram** (900 da API e 839 da interface), verificação de tipos e compilação aprovadas. O script `scripts/browser-profile-meetings-check.mjs` conferiu 16 fluxos em computador/celular, incluindo inscrição cancelada com coordenação ativa, organizações/eventos diferentes, navegação por teclado, slugs e opções disponíveis. Todos os dados de autenticação, inscrições e contagem de acessos usados no navegador são simulados. Evidências locais: `.local/profile-meetings-tests.log`, `.local/profile-meetings-types.log` e `.local/screenshots/profile-meetings-*.png`.
