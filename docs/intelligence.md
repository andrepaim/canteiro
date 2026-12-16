# Assistente e caixa de entrada

O responsável escolhe a obra, avalia as sugestões e decide quais ações podem ocorrer automaticamente. O acesso do cliente não inclui essas telas. A demonstração funciona com dados inventados e bloqueia os conectores e a OpenAI, mesmo se o servidor tiver credenciais configuradas.

## Primeiro teste

1. Execute `npm run build` e `npm run demo`. Abra o endereço local indicado no terminal.
2. Em **Minhas obras**, cadastre uma obra nova. Em **Assistente → Criar plano**, use o exemplo da cozinha ou escreva “Pintar 36 m² de parede na sala e trocar 3 tomadas”.
3. Clique em **Gerar plano**. Confira medidas, preço por unidade, profissionais, diárias, etapas e dias. Edite as tarefas mantendo uma por linha. Revise as perguntas, ajuste o acréscimo sobre custo e marque a confirmação. **Aplicar plano** cria o planejamento e abre o orçamento.
4. Em **Caixa de entrada → Importar**, mantenha **Exemplos**. Clique em **Ver prévia**, escolha os registros e use **Importar seleção**. A fila permanece separada do financeiro e da execução.
5. Em **Revisar**, corrija um material e confirme. Recuse uma ocorrência. Confirme o PIX fictício. Veja as decisões no **Histórico** da caixa e repita a importação para conferir o bloqueio de duplicatas.
6. Em **Assistente → Perguntar**, consulte “Quanto falta gastar e receber?”, “O que vence até sexta?” ou “Quanto a empresa adiantou?”. Abra os registros de origem para conferir o cálculo.

A confirmação de um exemplo também grava alterações quando feita em uma instalação normal. Use a demonstração para ensaiar. Seus dados desaparecem ao encerrar o servidor de demonstração.

## Assistente unificado

Para experimentar a nova tela com dados fictícios, encerre a demonstração e execute `CANTEIRO_UNIFIED_ASSISTANT=1 npm run demo`. Em uma instalação privada, siga as [instruções de ativação](deployment.md#assistente-unificado). A opção **Usar IA** depende da liberação do agente no servidor privado. A demonstração fica no modo local.

| Quero… | Onde começar |
| --- | --- |
| Ver o que vence até sexta | **Assistente → Perguntar → Local**. Use o atalho ou digite a pergunta. Confira a data em **Cálculo local** e abra **Consultar registros**. |
| Gerar um plano sem enviar a descrição | **Criar plano**. Deixe a geração externa desmarcada e revise as premissas e os valores antes de aplicar. |
| Comparar prazos e previsão de caixa com o Pi | **Continuar com IA → Só consultar**. Confira as permissões, ajuste a pergunta e autorize o envio. |
| Pedir uma mudança ao operador | **Usar IA → Preparar alterações**. Confira se o modo de teste está ativo e quais ações já podem ocorrer automaticamente. |
| Investigar uma mensagem ou um PIX | Abra a [investigação](automation.md#agente-da-obra) no Assistente ou na caixa de entrada. Importar uma conclusão cria uma pendência para revisão. |

As perguntas locais funcionam sem modelo, inclusive quando a conta está indisponível. Uma pergunta sem correspondência fica no computador até você decidir enviá-la. A pesquisa local nas fontes, a consulta a trechos com a OpenAI e o [pedido ao operador](operador.md#consultar-pelo-assistente-unificado) são escolhas separadas.

**Últimas perguntas nesta aba** guarda até cinco perguntas recentes da obra em memória. Escolher uma delas permite editar o texto. Para continuar com IA, inclua na pergunta o que deve ser comparado, selecione novamente as evidências e autorize o pedido. O Assistente volta ao modo local após o envio. As respostas e as fontes da conversa anterior não seguem automaticamente para o modelo. O histórico de pedidos do operador fica separado dessa lista temporária.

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

A prévia sugere a obra a partir de nome, cliente, endereço e correspondências financeiras com a mesma contraparte. Uma indicação de outra obra deixa a linha desmarcada. Para importá-la no destino correto, troque de obra e consulte novamente. A sugestão de vínculo prioriza baixas manuais da mesma data, sentido, valor e contraparte, inclusive em contas já quitadas. Se não houver baixa manual compatível, busca uma conta aberta da mesma contraparte com o mesmo sentido e saldo exato. Confira o vínculo manualmente, especialmente se duas contas tiverem o mesmo valor. Informe a quantidade recebida, inclusive em entregas parciais. Confira a unidade e o saldo do pedido.

O ID bancário vincula o movimento em toda a empresa. Preserve o ID original quando alternar entre importação manual e conector. Alterar esse ID pode fazer um lançamento parecer novo. A revisão mantém valor, sentido, data e identificação do extrato. Uma baixa manual compatível pode receber o vínculo durante a conciliação. Dados incompatíveis devem ser recusados. A recusa fica no histórico e impede reimportação na mesma obra. Uma mensagem de WhatsApp ou comprovante não gera baixa bancária.

## Conectar a empresa e selecionar fontes por obra

Na [instalação privada](deployment.md), abra **Configurações → Integrações e contas** ou **Integrações** no menu. É possível conectar os serviços antes da primeira obra. A conta do WhatsApp, o perfil do Saldo e o acesso à OpenAI servem à empresa. Cada obra guarda seus próprios grupos, contatos e conta padrão. A demonstração oferece contatos e uma conta fictícios para ensaiar os vínculos.

### WhatsApp

1. Disponibilize o executável `wacli` no PATH do servidor. Use uma conta de trabalho. Clique em **Ativar WhatsApp** para verificar o arquivo local. Se a conta já estiver conectada, confira a última sincronização.
2. Para vincular o servidor, escolha **Gerar QR Code** ou o pareamento por telefone. No aplicativo do celular, abra **Aparelhos conectados → Conectar um aparelho**. Escaneie o QR ou insira o código. Mantenha a tela aberta e os códigos em sigilo. Aguarde a sincronização inicial.
3. Use **Sincronizar agora** para atualizar o arquivo local sob demanda. A sincronização do aparelho pode incluir conversas de outras obras. O Canteiro não envia mensagens. Desativar o serviço bloqueia novas consultas. Para revogar o aparelho, use o celular.
4. Selecione a obra e clique em **Vincular conversa**. Pesquise o grupo da obra ou um contato pelo nome ou telefone. A partir de dois caracteres, a busca também consulta a agenda sincronizada. Vincule o grupo à obra. Associe os participantes ao cliente, a um profissional ou a um fornecedor. Há atalhos de WhatsApp em **Visão geral**, **Equipe** e **Materiais**.
5. Confira o identificador além do apelido. A associação exige o mesmo identificador na mensagem. Identificadores diferentes para o mesmo telefone podem exigir uma associação adicional. Um contato sem conversa ajuda a identificar participantes em grupos. Para consultar mensagens diretas, vincule a conversa sincronizada. Uma troca de cliente desfaz seus vínculos para as próximas leituras. O histórico de evidências é preservado.

Ao cadastrar ou editar um profissional em **Equipe** ou um fornecedor em **Materiais**, abra **Vincular WhatsApp (opcional)**. Escolha uma conversa individual ou um contato da agenda, confira o nome e salve o cadastro. O Canteiro sugere o nome e, para fornecedores, o telefone quando disponível. Você pode corrigir os dados ou remover a seleção antes de salvar. O vínculo não importa nem envia mensagens. Para transferir um vínculo já existente, use **Integrações → Grupos e contatos → Editar**.

### Saldo e Pluggy

1. Instale o executável `saldo` no PATH do servidor e clique em **Ativar Saldo**. Se o perfil desse usuário já contém os dados necessários, passe direto para a seleção da conta.
2. Para configurar a conexão, siga **Configurar Pluggy**. Informe Client ID, Client Secret e os Item IDs das conexões autorizadas. Ao atualizar a lista de IDs, inclua todas as conexões desejadas. As credenciais salvas valem para operações iniciadas pelo Canteiro. Remover essas credenciais volta a usar o perfil externo.
3. **Diagnóstico local** verifica o perfil. **Testar conexão** pede autorização para consultar a Pluggy. Se o perfil ainda não existe, o teste fica disponível após a primeira sincronização. **Sincronizar agora** pede confirmação e atualiza o perfil local com uma sincronização incremental de todas as conexões configuradas. O Canteiro não movimenta dinheiro.
4. Em **Conta padrão**, confira o nome e o final do identificador. Clique em **Usar nesta obra**. Uma conta pode atender várias obras. Revise quais linhas pertencem à obra aberta.

### Conferir um período

Em **Caixa de entrada → Conferir período**, marque as conversas e a conta, escolha as datas e use **Ver prévia**. Para uma consulta avulsa, use **Importar**. Para comparar mensagens coladas com movimentos colados, abra **Comparar com extrato do Saldo** no formulário do WhatsApp.

Os conectores do Work Ledger validam as leituras locais com `--json --read-only`. O WhatsApp fornece textos e legendas. A opção de transcrição permite baixar áudios temporariamente. O Saldo fornece movimentos efetivados em reais. Confira a data da última sincronização de cada fonte. A coleta agendada é opcional e requer [regras por obra](automation.md). Use até 31 dias e 100 registros por prévia. Reduza as fontes ou cole trechos se o volume for maior. O filtro do extrato usa as datas do Saldo. Os registros da obra seguem o fuso de São Paulo. Um movimento perto da meia-noite UTC pode aparecer no dia civil anterior.

### Transcrição local

No servidor privado com `uv` e um shell POSIX, execute `npm run setup:voice`. A instalação prepara Python 3.11 e faster-whisper em `~/.local/share/canteiro/whisper-env` e baixa o modelo multilíngue `small` uma vez. O processamento usa a CPU e o modelo local em português. Para uma instalação própria, defina `CANTEIRO_VOICE_PYTHON` com o caminho do interpretador e `CANTEIRO_VOICE_MODEL` com o modelo já disponível localmente. Reinicie o servidor após atualizar o código ou o ambiente.

Em **Conferir período**, marque **Transcrever áudios neste computador** antes da prévia. O wacli pode buscar os arquivos no WhatsApp. O Canteiro apaga as cópias temporárias ao terminar. O limite é de 30 áudios por conversa, 12 MB, dez minutos e 4.000 caracteres por gravação. Áudios expirados, ilegíveis ou sem fala reconhecida ficam sem transcrição. Anexos sem conteúdo legível ficam fora da análise. Confira nomes, valores, medidas e datas na gravação original.

Em **Campo** e **Assistente → Criar plano**, selecione um áudio da obra e use **Transcrever neste computador**. Revise o texto antes de permitir o envio. A transcrição local dispensa chave de API e mantém a gravação fora da consulta ao ChatGPT.

### Configuração pelo servidor

As opções salvas na interface têm prioridade sobre os valores iniciais do ambiente. `WACLI_READONLY=1` impede pareamento e sincronização do WhatsApp. `SALDO_READ_ONLY=1` impede a sincronização bancária.

| Variável | Efeito |
| --- | --- |
| `CANTEIRO_WACLI=1` | Ativa inicialmente o acesso ao wacli. |
| `CANTEIRO_SALDO=1` | Ativa inicialmente o acesso ao Saldo. |

## Entrar com o ChatGPT

1. No computador que executa o Canteiro, inicie a instalação privada com `npm start` e abra [Integrações](http://127.0.0.1:4330/#obra//connections). Use a porta configurada se for diferente. O login requer acesso local, com `CANTEIRO_ORIGIN` vazio. Se a versão anterior ainda estiver aberta, salve os formulários, reinicie o servidor e recarregue a página.
2. Escolha **OpenAI → Continuar com ChatGPT**. Uma aba da OpenAI vai pedir a conta e a autorização para usar o plano. Se o navegador bloquear a aba, clique em **Abrir login**. Mantenha a aba do Canteiro aberta e conclua a autorização em até dez minutos. O retorno usa `127.0.0.1` na mesma porta do Canteiro.
3. Volte a **Integrações**. Confira a conta e escolha o **Modelo do ChatGPT**. O primeiro modelo disponível vem selecionado. **Atualizar modelos** consulta a lista da conta sem enviar dados da obra. Se o acesso ao plano estiver pendente, escolha **Autorizar plano**.
4. A seleção vale para todas as obras. **Adicionar outra conta** cria um vínculo separado. **Usar conta** alterna entre sessões. **Sair do ChatGPT** solicita a revogação e apaga os tokens locais. **Entrar novamente** reutiliza o cadastro da conta. Se a revogação não for confirmada, confira o acesso nas configurações do ChatGPT.

Cada envio exige consentimento por consulta ou uma regra explícita de análise automática e pode consumir o plano ou os créditos da conta. Confira se o material pode ser compartilhado. Em caso de limite, [gerencie o uso](https://chatgpt.com/settings/usage) ou continue com as sugestões locais. A disponibilidade depende da conta, do modelo e das [limitações do plano](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations). Para áudio, use o ditado ou a transcrição local. Imagens e PDFs exigem um modelo compatível.

**Instalações anteriores** podem manter sua configuração existente de API (`CANTEIRO_OPENAI_KEY` e `CANTEIRO_OPENAI_MODEL` ou uma chave já salva) até o primeiro login validado. A partir dele, o Canteiro usa somente a conta ChatGPT para consultas externas. Sair, perder a autorização ou atingir a cota não reativa cobranças pela API. Use **Remover chave anterior** para apagar uma chave salva no Canteiro. A configuração do ambiente do servidor continua sob controle do administrador.

O [agente opcional](automation.md#agente-da-obra) usa a mesma conta selecionada e pede autorização específica para um teste de ferramentas. As opções e os limites das investigações estão no guia de automação.

## Revisar com IA

Quando a prévia inclui WhatsApp, abra **Conferir mensagens e movimentos** e desmarque qualquer conteúdo que não queira salvar ou enviar. Com sua autorização, **Analisar com OpenAI** considera até 100 registros, separa conversas, organiza mensagens e respostas por horário e agrupa evidências de uma mesma providência. Uma conversa pode resultar em zero sugestões. **Revisar sem IA** mantém ocorrências genéricas desmarcadas.

Confira **Ver evidência** e use **Salvar e revisar**. As mensagens selecionadas e suas transcrições ficam em **Conversas do WhatsApp** na obra. Apenas as propostas marcadas entram na fila. Na nova leitura de um período, a opção de substituição remove somente pendências do WhatsApp com todas as evidências disponíveis na seleção. A troca ocorre junto com o salvamento. Decisões anteriores e lançamentos confirmados são preservados.

Para extrato isolado ou exemplos, em **Analisar seleção com OpenAI**, escolha até 20 linhas da prévia. Compare a interpretação com a evidência, confira ambiguidades e selecione o que quer usar. A análise pode apontar mensagens relacionadas a movimentos, propor mudanças em tarefas e sugerir uma conta a conciliar. Os campos originais do movimento permanecem intactos. **Usar na prévia** altera apenas as sugestões. **Importar seleção** cria itens para revisar. Cada alteração da obra ainda depende de confirmação.

| Ação | Dados enviados |
| --- | --- |
| Analisar conversa ou seleção | Textos, transcrições selecionadas, horários, códigos de conversa e autor, relações de resposta, data de referência, nomes de até 80 tarefas e 80 pedidos, prazos, progresso e referências de equipe e cotações. Para movimentos e contas elegíveis, seguem códigos temporários de contraparte e valor, sentido, tipo de conta e datas relativas. Descrições e identificadores do extrato ficam no servidor. O filtro de texto tenta ocultar dados conhecidos, mas pode deixar dados pessoais nas mensagens e nos nomes. |
| Gerar plano com OpenAI | Descrição e data de referência. |
| Consultar com OpenAI | Pergunta, data, até 100 tarefas com datas e progresso, até 100 identificações e nomes de materiais, totais financeiros e previsão de 30 dias. |
| Analisar relato de campo | Texto, data, anexo selecionado, tarefas, materiais, até 80 profissionais e cotações. |
| Transcrever localmente | Nenhum dado enviado à OpenAI durante a transcrição. |
| Transcrever áudio na nuvem (apenas API anterior) | Gravação escolhida. Na análise de campo, a transcrição também segue para interpretação. |

O servidor aceita anexos de até 12 MB. Nas análises convencionais descritas na tabela, o processamento de texto, imagens e PDF usa a Responses API com `store: false`, sem ferramentas e com validação local da resposta. O plano ChatGPT usa respostas em fluxo e exige confirmação de conclusão. Respostas incompletas ou fora do formato previsto são descartadas. Revise o conteúdo mesmo se o formato for válido. A opção local continua disponível em caso de falha externa.

Consulte os guias da OpenAI para [saídas estruturadas](https://developers.openai.com/api/docs/guides/structured-outputs), [arquivos](https://developers.openai.com/api/docs/guides/file-inputs), [imagens](https://developers.openai.com/api/docs/guides/images-vision) e [transcrição](https://developers.openai.com/api/docs/guides/speech-to-text).

## Verificação

Os testes de conexões, pareamento, Saldo e análise em `tests/` usam dados inventados, programas simulados e respostas falsas da API. O cenário `e2e/connections.spec.ts` simula o pareamento, o vínculo de um participante de grupo, a seleção de conta, o login ChatGPT, a escolha de modelo e a revisão com IA em uma instalação privada isolada. O cenário `e2e/intelligence.spec.ts` usa o Chromium em uma demonstração local e cobre uma obra nova até a conciliação. Essas verificações não comprovam acesso, compatibilidade da versão instalada ou qualidade das respostas em contas reais. Valide separadamente, com autorização, em uma amostra pequena antes de adotar na empresa.
