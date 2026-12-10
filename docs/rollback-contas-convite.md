# Retorno do cadastro por convite

Use o ponto de retorno compatível criado para esta publicação. Ele restaura a tela de login e a lista de inscrições anteriores e preserva os vínculos que já foram concluídos. Use o deploy desse ponto ou reverta o commit que publicou o cadastro por convite, mantendo o commit de compatibilidade.

Contas criadas administrativamente pelo convite podem ter a marca `fac_email_verification_pending`. Para essas contas, a API continua exigindo autenticação por senha e impede vínculos fora do convite original. A prova registrada no convite aceito continua válida para a inscrição e a conta correspondentes. O login anterior por e-mail permanece disponível para contas com e-mail verificado.

O retorno pausa a emissão e o uso dos links de cadastro da ficha até que a funcionalidade volte ao ar. Os registros dos convites e os prazos existentes permanecem no banco. A volta é apenas de código. Preserve as configurações de autenticação e os dados já gravados.
