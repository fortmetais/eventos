# Histórico de alocações, decisões e respostas

## Alteração

A aba **Histórico de edições** e a ficha passam a reunir trocas de departamento/equipe, decisões administrativas e respostas de participação e espiritualidade, além de correções, fotos e comprovantes. Os filtros **Tipo** e **Responsável** mantêm evento, campanha e seleção na URL.

- Novas alocações guardam origem, destino e indicação/alocação na mesma transação. Repetir a seleção não cria uma troca fictícia e continua permitindo a confirmação automática quando seus requisitos forem satisfeitos.
- Cada decisão aparece uma vez, usando o histórico administrativo original. Recusa ou cancelamento que retira a equipe apresenta esse efeito no mesmo registro, consultável também pelo filtro de alocação.
- Respostas pelo link pessoal têm autoria própria; não são atribuídas ao emissor do convite. Operações automáticas identificam o **Sistema FAC** pelo identificador técnico existente. Ausência de responsável fica explícita.
- Respostas antigas, inclusive de links substituídos, revogados ou vencidos, conservam suas datas. A espiritualidade identifica o encontro respondido. Valores antigos não registrados não são reconstruídos com o estado atual.
- A resposta positiva implícita de uma inscrição avulsa não cria um registro de resposta do participante.
- A gravação das respostas de participação usa UTC explicitamente, inclusive ao incorporar a confirmação anterior ao histórico, independentemente do fuso da sessão PostgreSQL. Os registros antigos permanecem intactos.
- A verificação periódica e ao retornar à tela avisa quando há alterações; atualizar é uma ação explícita que preserva filtros digitados e não troca silenciosamente páginas abertas.

## Compatibilidade e acesso

**Não há SQL, migração, bucket ou variável de ambiente nova.** As fontes reutilizam auditoria, decisões e históricos dos SQLs 18/19. As estruturas opcionais ausentes são omitidas. Não há alteração de decisões, vagas, respostas nem envio de mensagens pela consulta.

O UUID dos registros e os links de auditoria existentes permanecem válidos. `source` diferencia fontes, e `key` combina fonte e UUID. O cursor novo aceita desempates entre fontes; cursores antigos continuam interpretados como auditoria.

Administradores, organizadores e coordenadores gerais conservam os escopos existentes. Secretaria mantém correções/fotos, sem receber as fontes operacionais ou financeiras. Coordenadores de departamento/equipe não ganham consulta adicional ao histórico. Os retornos não incluem tokens, links pessoais, arquivos, caminhos do armazenamento ou dados de saúde.

## Validação

- PostgreSQL descartável: **888 testes da API aprovados**, incluindo isolamento, permissões, filtros, fontes com o mesmo UUID, cursor misto, dados legados, renovação/revogação, respostas e correspondência exata de horários UTC. A suíte encerrou o banco isolado sem usar bases existentes.
- Interface: **804 testes aprovados**, verificações de tipos e compilação aprovadas. **71 testes da verificação de segurança de dependências** aprovados; formatação e diferenças conferidas.
- Chromium: histórico em 1536, 430, 390 e 320 pixels, incluindo filtros na URL, detalhe, retorno da ficha, paginação, atualização explícita e preservação de texto pendente. Regressão da listagem em computador/celular e fluxo de comprovantes com prévia e remoção aprovados.
- WebKit: histórico e comprovantes aprovados em 390 pixels com interação por toque. Os percursos usam exclusivamente pessoas e serviços fictícios. WebKit é uma simulação; iPhone e Android físicos não foram utilizados.

## Publicação e retorno

- Código anterior: `595dac7f2ef2995f37a570b4264d4129bb2c6931`.
- Implantação anterior: `01a26bca-b74b-772b-b259-de5cccc98925`.
- Tag de retorno: `rollback-historico-operacional-20261212`.
- Tag da versão validada: `release-historico-operacional-20261212`.

Publicar a `main` pela integração automática existente e conferir o commit concluído na Hostinger, a integração contínua e a saúde/prontidão da API. Se necessário, restaurar a implantação anterior ou criar commit de reversão, preservando alterações posteriores e sem envio forçado. **Manter todos os dados, anexos e auditorias:** o código anterior ignora os metadados adicionais. Não apagar registros nem executar SQL de reversão para retornar o código.
