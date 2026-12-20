# Importação de respostas de campistas

Em **Cadastros anteriores → Candidaturas de um evento**, selecione a campanha **Campistas** e uma versão publicada da ficha. Anexe o CSV ou XLSX exportado do Google Forms. Confirme as associações, confira as equivalências e revise as pessoas antes de selecionar as respostas para incorporação.

O assistente sinaliza divergências e possíveis repetições. Abra **Comparar linhas** para ver os campos diferentes lado a lado. É possível descartar respostas repetidas ou associar uma nova resposta a uma inscrição existente depois da revisão. A mesma planilha e campanha retomam o lote existente. A atualização de fichas importadas preserva correções feitas depois da primeira carga.

Fichas com nome, nascimento e celular válidos podem entrar como **Recebidas** com pendências complementares. A ficha apresenta as pendências para correção posterior. A ciência do responsável no Google Forms fica registrada como informação de origem. A assinatura do termo é tratada no fluxo de autorização. As respostas de saúde são copiadas para a área restrita ao incorporar uma ficha nova. Uma atualização de ficha existente preserva os dados de saúde já registrados.

## Comprovantes no Supabase

Depois de incorporar, abra **Resultado da importação → Consultar linhas e origens deste lote** e escolha **Importar comprovantes** na linha correspondente. O arquivo disponível passa a aparecer na ficha, com a mesma prévia, download e auditoria dos anexos enviados pela equipe. É possível tentar novamente se o Drive ou o armazenamento estiver temporariamente indisponível. PDF, JPEG e PNG de até 10 MB seguem os limites do módulo de comprovantes. A cópia do arquivo não registra uma decisão financeira.

O servidor usa o bucket privado existente, configurado em `SUPABASE_PAYMENT_RECEIPTS_BUCKET`. Configure uma credencial OAuth do Google Drive com permissão de leitura dos arquivos privados. O usuário de integração deve ter acesso à pasta da pergunta de envio de arquivo vinculada ao Google Forms. Informe estas variáveis apenas no ambiente da API.

| Variável                              | Valor                                                                                                                     |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `CAMPER_IMPORT_DRIVE_ORGANIZATION_ID` | Identificador interno da paróquia que usa a integração                                                                    |
| `CAMPER_IMPORT_DRIVE_FOLDER_ID`       | ID da pasta que contém diretamente os arquivos da pergunta                                                                |
| `CAMPER_IMPORT_DRIVE_CLIENT_ID`       | Identificador do cliente OAuth                                                                                            |
| `CAMPER_IMPORT_DRIVE_CLIENT_SECRET`   | Segredo do cliente OAuth                                                                                                  |
| `CAMPER_IMPORT_DRIVE_REFRESH_TOKEN`   | Token de renovação de uma conta que possa baixar os arquivos, com escopo `https://www.googleapis.com/auth/drive.readonly` |

A API verifica se o arquivo pertence à pasta autorizada antes de copiar. Se o Drive não liberar um arquivo, a equipe pode enviá-lo pelo botão de anexar da própria ficha. Esta entrega reutiliza as estruturas de dados da importação, da saúde e dos comprovantes do projeto.
