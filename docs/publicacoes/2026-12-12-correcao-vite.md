# Correção de segurança do Vite

## Alteração

- Vite fixado em `8.3.7` no frontend e no override da raiz, incluindo os consumidores do Vitest da API e da interface.
- Rolldown atualizado pelo lockfile para `1.2.19`, incluindo o pacote nativo da plataforma. A versão mínima exigida pelo verificador é `1.2.18`, usada pelo Vite corrigido.
- Verificação de segurança ampliada para bloquear cópias vulneráveis no lockfile, nos consumidores e na instalação física. Seus testes passam a executar na integração contínua.
- Referência: [aviso oficial GHSA-p4f5-76q4-ffq7 / CVE-2026-140097](https://github.com/vitejs/vite/security/advisories/GHSA-p4f5-76q4-ffq7). O aviso trata do servidor de desenvolvimento exposto à rede. A produção continua executando a API compilada e o frontend estático; desenvolvimento e prévia locais continuam restritos a `127.0.0.1`.

Não há SQL, migração, alteração de permissões, regra de negócio ou variável de ambiente nesta entrega. A atualização deve ser publicada pela `main`, usando a integração automática existente com a Hostinger.

## Validação local

- Auditoria npm: zero vulnerabilidades encontradas.
- Verificador de dependências e seus 71 testes aprovados.
- Tipos e compilação da API e da interface aprovados.
- Interface: 777 testes aprovados.
- API sem conexão ao banco: 490 testes aprovados; 378 testes que exigem banco não executados nesta atualização de ferramenta. O banco descartável foi validado na entrega funcional anterior.
- Navegador Chromium com dados fictícios: inscrições em computador/celular e reuniões em 1536, 430, 390 e 320 pixels aprovadas. Dispositivos físicos não foram utilizados.
- Usar npm `11.19.0` ou posterior, conforme os requisitos existentes do projeto.

## Ponto de retorno e publicação

- Código anterior: `20abc15c8d72f2506df300e9d606e233f5014ae3`.
- Implantação anterior concluída: `01a26b6b-b1a4-71ef-b08b-cac34ce5b5b3`.
- Tag de retorno prevista: `rollback-vite-837-20261212`.
- Tag da entrega validada prevista: `release-vite-837-20261212`.

Após o envio, conferir a execução da integração contínua, a conclusão da Hostinger no commit correto e os endpoints públicos de saúde e prontidão. O painel de vulnerabilidades poderá depender de uma nova varredura da Hostinger para atualizar o alerta.

Em emergência, restaurar a implantação anterior pela Hostinger ou preparar uma reversão por novo commit, preservando o histórico e conferindo alterações posteriores. Esse retorno recupera também a dependência vulnerável: preferir uma correção adiante e manter o servidor de desenvolvimento inacessível pela rede. Não remover dados nem reverter os SQLs das entregas funcionais anteriores.
