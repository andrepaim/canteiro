# Assistente e caixa de entrada

O responsável pela empresa escolhe a obra, avalia sugestões e confirma cada ação. O acesso do cliente não inclui essas telas. A demonstração funciona com dados inventados e bloqueia os conectores e a OpenAI, mesmo se o servidor tiver credenciais configuradas.

## Primeiro teste

1. Execute `npm run build` e `npm run demo`. Abra o endereço local indicado no terminal.
2. Em **Minhas obras**, cadastre uma obra nova. Em **Assistente → Criar plano**, use o exemplo da cozinha ou escreva “Pintar 36 m² de parede na sala e trocar 3 tomadas”.
3. Clique em **Gerar plano**. Confira medidas, preço por unidade, profissionais, diárias, etapas e dias. Edite as tarefas mantendo uma por linha. Revise as perguntas, ajuste o acréscimo sobre custo e marque a confirmação. **Aplicar plano** cria o planejamento e abre o orçamento.
4. Em **Caixa de entrada → Importar**, mantenha **Exemplos**. Clique em **Ver prévia**, escolha os registros e use **Importar seleção**. A fila permanece separada do financeiro e da execução.
5. Em **Revisar**, corrija um material e confirme. Recuse uma ocorrência. Confirme o PIX fictício. Veja as decisões no **Histórico** da caixa e repita a importação para conferir o bloqueio de duplicatas.
6. Em **Assistente → Perguntar**, consulte “Quanto falta gastar e receber?”, “O que vence até sexta?” ou “Quanto a empresa adiantou?”. Abra os registros de origem para conferir o cálculo.

A confirmação de um exemplo também grava alterações quando feita em uma instalação normal. Use a demonstração para ensaiar. Seus dados desaparecem ao encerrar o servidor de demonstração.

## Estimativas e respostas locais

A geração local usa regras em português. Reconhece a primeira área em m², alguns ambientes e serviços de remoção, hidráulica, elétrica, revestimento e pintura. Sem medida, parte de 20 m². Um trabalho sem correspondência recebe uma etapa genérica. As quantidades, produtividades, funções e preços são ilustrativos. Confira cada superfície, cotação, perda, prazo, disponibilidade e responsabilidade pelo fornecimento. Renomeie as funções para indicar as pessoas contratadas. O ditado no dispositivo exige um navegador com reconhecimento local de português. Também é possível usar o ditado do teclado seguindo as configurações de privacidade do aparelho.

O acréscimo inicial de 25% incide sobre o custo por unidade. Com custo de R$ 100 e acréscimo de 25%, o preço sugerido é R$ 125 e a margem correspondente é 20%. A aplicação registra descrição, premissas, perguntas, método e plano revisado. As etapas são acrescentadas em sequência a partir do início da obra. Em obra já planejada, confira sobreposições e profissionais repetidos. Com orçamento em aberto, os novos recursos formam linhas de orçamento e uma proposta pendente pode ser substituída. Em contrato aprovado, o plano adiciona tarefas e recursos e cria um aditivo em rascunho. O preço contratado continua intacto até a aprovação da alteração.

As respostas locais consultam tarefas, materiais, alertas e contas da obra selecionada. A pergunta sobre adiantamentos da empresa agrega as obras e mostra reembolsos em aberto. Um dia da semana inclui vencimentos prévios e atrasos até a próxima ocorrência desse dia, incluindo hoje. A previsão de 30 dias vem do mesmo cálculo do financeiro. A classificação por palavras pode falhar em perguntas compostas. Confira os registros antes de tomar decisões.

## Importação manual

- **WhatsApp • colar mensagens** aceita um remetente ou grupo e uma data por lote. Cole uma mensagem por linha. Para evitar repetições, mantenha o mesmo nome, data e texto. Uma mensagem pode sugerir uma ação. Use linhas separadas para ações independentes.
- **Saldo • colar extrato** aceita movimentos efetivados em reais. Use uma linha sem cabeçalho com ID original da transação, data civil, valor, contraparte e descrição, separados por ponto e vírgula. Use sinal negativo para saídas. Não inclua ponto e vírgula dentro dos campos.
- **Campo • relato ou anexo** associa um relato a um arquivo existente da obra. Primeiro envie a imagem, o PDF ou o áudio pela tela **Arquivos**. No modo local, apenas o relato é interpretado e o anexo fica como evidência.

O bloco abaixo contém dois movimentos fictícios.

```text
pix-exemplo-10;2026-04-20;1.250,00;Cliente exemplo;Sinal
compra-exemplo-11;2026-04-20;-89,90;Loja exemplo;Argamassa
```

A prévia sugere a obra a partir de nome, cliente, endereço e correspondências financeiras com a mesma contraparte. Uma indicação de outra obra deixa a linha desmarcada. Para importá-la no destino correto, troque de obra e consulte novamente. A sugestão de vínculo prioriza baixas manuais da mesma data, sentido, valor e contraparte, inclusive em contas já quitadas. Se não houver baixa manual compatível, busca uma conta aberta da mesma contraparte com o mesmo sentido e saldo exato. Confira o vínculo manualmente, especialmente se duas contas tiverem o mesmo valor. Confirme recebimentos de material somente se chegou todo o saldo pendente. Para entrega parcial, use **Materiais**.

O ID bancário vincula o movimento em toda a empresa. Preserve o ID original quando alternar entre importação manual e conector. Alterar esse ID pode fazer um lançamento parecer novo. A revisão mantém valor, sentido, data e identificação do extrato. Uma baixa manual compatível pode receber o vínculo durante a conciliação. Dados incompatíveis devem ser recusados. A recusa fica no histórico e impede reimportação na mesma obra. Uma mensagem de WhatsApp ou comprovante não gera baixa bancária.

## Conectores opcionais no servidor

Ative somente os serviços desejados na instalação privada. Configure o ambiente do processo antes de iniciar o servidor. A instalação, autenticação e sincronização das ferramentas são externas ao Canteiro.

| Variável | Efeito |
| --- | --- |
| `CANTEIRO_WACLI=1` | Mostra a listagem de conversas locais do `wacli` e a leitura de uma conversa escolhida. |
| `CANTEIRO_SALDO=1` | Mostra a leitura de um período do `saldo`. O ID da conta é opcional. Em branco, consulta todas as contas. |
| `CANTEIRO_OPENAI_KEY` | Chave da API OpenAI, mantida no servidor. |
| `CANTEIRO_OPENAI_MODEL` | Modelo disponível na conta com suporte à Responses API e saídas estruturadas. Para imagens e PDFs, escolha um modelo compatível com esses conteúdos. |

Os executáveis `wacli` e `saldo` devem estar no PATH do servidor e ser compatíveis com `--json --read-only`. Os conectores do Work Ledger validam a leitura antes de liberar a prévia. O Canteiro não faz sincronização, envio de mensagens ou movimentação bancária. No WhatsApp, a leitura usa texto e legendas, sem baixar anexos. No Saldo, previsões, autorizações pendentes e outras moedas ficam de fora. Confira a última sincronização antes da revisão.

Use intervalos de até 31 dias encerrados até hoje e lotes de até 100 registros. O filtro do extrato usa as datas do Saldo. Horários e dias registrados na obra seguem São Paulo. Um movimento perto da meia-noite UTC pode aparecer no dia civil anterior. Para uma conversa com mais de 100 mensagens no mesmo dia, cole as mensagens relevantes manualmente. Nenhuma consulta em segundo plano lê conversas ou extratos.

## Uso opcional da OpenAI

As duas variáveis da OpenAI precisam estar definidas. Restringir as credenciais ao ambiente privado do servidor evita expô-las no código ou no navegador. O envio depende de uma ação explícita. Pode haver cobrança. Antes de autorizar, confira se o texto e os arquivos podem ser compartilhados com esse serviço.

| Ação | Dados enviados |
| --- | --- |
| Gerar plano com OpenAI | Descrição e data de referência. |
| Consultar com OpenAI | Pergunta, data, até 100 tarefas com datas e progresso, até 100 identificações e nomes de materiais, totais financeiros e previsão de 30 dias. |
| Analisar relato de campo | Texto, data, anexo selecionado e o mesmo recorte de tarefas e materiais, sem o resumo financeiro. |
| Transcrever áudio | Gravação escolhida. Na análise de campo, a transcrição também segue para interpretação. |

O servidor aceita anexos de até 12 MB. O processamento de texto, imagens e PDF usa a Responses API com `store: false`, sem ferramentas e com validação local da resposta. A transcrição usa `gpt-transcribe`. Respostas incompletas ou fora do formato previsto são descartadas. Revise o conteúdo mesmo se o formato for válido. A opção local continua disponível em caso de falha externa.

Consulte os guias da OpenAI para [saídas estruturadas](https://developers.openai.com/api/docs/guides/structured-outputs), [arquivos](https://developers.openai.com/api/docs/guides/file-inputs), [imagens](https://developers.openai.com/api/docs/guides/images-vision) e [transcrição](https://developers.openai.com/api/docs/guides/speech-to-text).

## Verificação

Os testes em `tests/intelligence*.test.ts` usam dados inventados, programas simulados e respostas falsas da API. O cenário `e2e/intelligence.spec.ts` usa o Chromium em uma demonstração local e cobre uma obra nova até a conciliação. Essas verificações não comprovam acesso, compatibilidade da versão instalada ou qualidade das respostas em contas reais. Valide separadamente, com autorização, em uma amostra pequena antes de adotar na empresa.
