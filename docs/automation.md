# Automação por obra

A instalação privada começa com buscas sob demanda. Vincular uma conta ou uma conversa não ativa coleta, arquivamento de PDFs nem análise externa. A demonstração bloqueia conectores e modelos reais.

## Primeira busca

1. No servidor atualizado, execute `npm run build` e reinicie com `npm start`. Para transcrever áudios localmente, prepare o [Whisper](intelligence.md#transcrição-local).
2. Abra a obra e acesse **Integrações**. Vincule as conversas e a conta do Saldo. No fim da página, abra **Automação desta obra**. Selecione as fontes e os tipos de anexo. Para testar, mantenha **Somente ao pedir** e deixe as opções adicionais desmarcadas.
3. Use **Salvar regras da obra**. Em **Visão geral**, **Caixa de entrada** ou **Arquivos**, clique em **Buscar novidades**. Compare a hora da leitura com a última sincronização de cada fonte. Uma leitura local bem-sucedida pode incluir dados antigos.
4. Em **Revisar fila**, confira os dados antes de analisar ou salvar. Desmarque o que for de outra obra. Em contas compartilhadas, confira também **Minhas obras** e a distribuição da fila. Movimentos só podem ser remanejados na fila entre obras com a mesma conta configurada. **Ignorar lote temporário** descarta o lote exibido.
5. Para conferir datas específicas, use **Conferir período** na caixa de entrada. Antes de salvar, verifique a seleção e a obra. Uma mensagem sem legenda pode ser salva como contexto mesmo quando a IA não encontra uma ação.

## O que cada permissão faz

| Controle | Efeito |
| --- | --- |
| Frequência | Manual, a cada hora, a cada seis horas ou diariamente. O servidor verifica as agendas a cada minuto enquanto estiver em execução. |
| Sincronizar antes da leitura | Atualiza pelo wacli ou pelo Saldo as fontes escolhidas. A sincronização local do dispositivo ou do perfil pode abranger outras conversas e contas. Os modos de somente leitura bloqueiam essa atualização. |
| Áudio local | Baixa temporariamente as gravações e tenta transcrever em português no servidor. Salvar o áudio original é uma escolha separada. |
| Análise automática | Autoriza consultas de texto à OpenAI para preparar sugestões. Usa o plano ou os créditos da conta ativa. Revise a [descrição dos dados](intelligence.md#revisar-com-ia). O envio de imagens e PDFs exige autorização por documento. Fontes compartilhadas ou indícios de outra obra exigem seleção manual. |
| PDFs privados | Opcional, para uma conversa direta vinculada a um fornecedor exclusivo da obra. Processa até cinco PDFs recebidos por busca. Inclui qualquer PDF recebido nessa conversa, por isso escolha um canal profissional. Não publica arquivos nem registra despesas. |

Em **Configurações**, pause todos os agendamentos ou escolha padrões para novas regras. A fila temporária guarda dados por 14 dias por padrão, com limite configurável de 1 a 90 dias desde a origem. A limpeza ocorre com o servidor em execução. Alterar as fontes, os tipos de anexo ou a transcrição limpa a fila temporária da obra. As decisões, mensagens já importadas, arquivos salvos e cópias de segurança têm retenção independente.

A primeira coleta cobre até sete dias. As seguintes retomam a última leitura com sobreposição. O limite de recuperação automática é de 31 dias, respeitando a retenção. Em caso de lacuna, leia as datas faltantes manualmente antes de reiniciar. O servidor divide consultas grandes em períodos menores. Um único dia acima do limite do conector exige revisão manual. A fila comporta até 500 registros por obra e a revisão exibe até 100 por vez. Uma falha na leitura mantém o lote anterior. Se apenas a análise externa falhar, confira a fila local.

## Agente da obra

Use o agente em uma [instalação privada habilitada](deployment.md#agente-opcional). A análise convencional de um lote e a investigação com o Pi têm autorizações separadas. Para testar uma investigação manual, deixe a busca sob demanda e a análise automática desmarcada.

1. Em **Integrações**, confira a conta e o modelo da OpenAI. Escolha a obra, vincule as fontes e salve **Automação desta obra**. Use **Buscar novidades** para montar a fila.
2. Em **Agente da obra**, escolha os tipos de investigação e um limite diário de 1 a 50 por obra, incluindo pedidos manuais. A opção de salvar pede autorização para testar as ferramentas. São duas consultas com dados fictícios que consomem o plano ou créditos, separadas da cota de investigações. Se o modelo não completar o teste, use a revisão habitual.
3. Abra **Caixa de entrada** ou, com a [tela unificada](intelligence.md#assistente-unificado) ativa no servidor privado, abra **Assistente**. Em **Investigar vínculo**, selecione um movimento efetivado e, se necessário, até dez mensagens de uma conversa. Para entregas, avanço ou acompanhamento, selecione uma mensagem principal e até nove relacionadas. Confira autoria, data, transcrição e última sincronização. Em fontes compartilhadas, verifique a obra de cada registro.
4. Confira o que será enviado e autorize a seleção. O agente pode consultar várias vezes a OpenAI. O servidor envia os trechos selecionados e dados pertinentes da obra, como nomes de contas, prazos, quantidades ou percentuais. Usa códigos para comparar valores e contrapartes. A filtragem de texto não garante anonimato. Arquivos originais, credenciais, extrato integral e conversas não selecionadas ficam fora das ferramentas. Você pode cancelar uma investigação em andamento. A cobrança de consultas já enviadas depende do provedor.
5. Confira a justificativa e as evidências. **Dados insuficientes** indica que a investigação precisa de revisão manual. **Importar para revisão** cria uma pendência. Abra **Revisar** para corrigir, confirmar ou recusar. Um PIX de mesmo valor pode corresponder a mais de uma conta. Para valores parciais, divisões ou estornos, use **Financeiro → Conciliação**.
6. Para uma entrega, selecione a conversa direta vinculada ao fornecedor do pedido. Se a mensagem indicar uma entrega parcial e um restante, você pode importar também um acompanhamento. Confirme cada pendência separadamente. Confira a data prometida antes de preencher o vencimento. Uma resposta posterior na fila pode indicar uma correção. A resposta não altera o recebimento anterior.

### Investigação agendada

O agendamento requer liberação do servidor, frequência configurada, análise automática e autorização expressa no agente da obra. Ele pode examinar a fila atual após a busca manual, ao reiniciar e na verificação a cada minuto. A leitura de novos registros continua na frequência escolhida. Cada rodada inicia no máximo uma investigação por obra e o servidor executa uma por vez. Na conciliação, pode incluir mensagens sobre pagamentos do mesmo dia se pertencerem a uma só conversa. Nos demais casos, usa a classificação local, o tipo de tarefa autorizado e respostas vinculadas.

Fontes compartilhadas, suspeita de outra obra, mais de 100 registros, falha de leitura, obra pausada ou entregue e sincronizações ausentes ou com mais de 48 horas impedem a investigação automática. O limite diário usa a data de São Paulo. A análise convencional tem controles próprios e pode continuar analisando itens fora da cota do agente. Para tentar novamente após uma falha, confira o histórico e selecione os registros manualmente. Uma mensagem informando pagamento nunca substitui a confirmação no extrato.

### Cálculos do operador após a coleta

A coleta, a investigação, o operador e a análise convencional têm controles próprios. Na mesma fila, as investigações têm prioridade para reservar evidências. O operador pode usar os registros elegíveis restantes antes da triagem convencional. Uma pergunta local ou um rascunho da conversa não cria um agendamento.

Comece com a [consulta manual de prazos](operador.md#consultar-pelo-assistente-unificado). Para liberar o cálculo em uma rotina, confira a [configuração do servidor](deployment.md#assistente-unificado), a frequência da obra e as permissões em **Integrações → Permissões por ação**. Marque **Permitir em buscas agendadas** no cálculo, nas leituras necessárias e na fonte da fila. Por exemplo, para consultar prazos de tarefas a partir de uma mensagem, confira **Calcular prazos**, **Consultar tarefas** e a leitura das mensagens do WhatsApp. Se também precisar dos vencimentos financeiros, confira **Consultar contas**.

A rotina depende de um registro elegível da própria obra e de uma fonte sincronizada. O operador precisa consultar a evidência antes do cálculo. Autorizar essa consulta não concede permissão para alterar uma tarefa, pagar uma conta ou publicar no portal. Comparações entre obras e geração de planos ficam nos pedidos manuais. Revise o **Histórico** para conferir o que foi executado e pause o operador ao investigar uma divergência.

## Arquivos e compras

- Abra **Arquivos → Do WhatsApp** para conferir anexos, inclusive os sem legenda. **Abrir prévia** consulta novamente a conversa vinculada e baixa uma cópia temporária. A prévia é restrita à sessão e à obra e expira em dez minutos. O servidor mantém até 12 prévias ou 64 MB e pode liberar as mais antigas antes. Renove a prévia se necessário.
- Confira o original, o nome, o tipo, o fornecedor, o valor e o vínculo. **Ler com OpenAI** permite extrair do PDF ou da imagem itens, quantidades, preços unitários, frete, entrega e validade. Confira os valores no documento antes de salvar. Os anexos aceitos pela biblioteca incluem PDF, JPEG, PNG, WebP e formatos de áudio suportados, até 12 MB. Para um arquivo expirado, peça outra cópia ou faça o envio manual.
- **Salvar seleção privada** preserva o arquivo na obra. Uma cópia idêntica adiciona a origem ao registro existente. Outro conteúdo com o mesmo nome de origem recebe uma nova versão. Confira a identidade do fornecedor, pois o nome do arquivo sozinho pode coincidir. Um original que já estava publicado mantém sua visibilidade. Metadados de importação, vínculos internos e valores extraídos ficam privados.
- Na cotação salva, associe uma linha extraída a uma solicitação existente e envie o preço para revisão. Confira a unidade manualmente quando houver divergência. **Materiais → Conferir compras por material** reúne documentos vinculados, quantidades, sugestões e possíveis movimentos. O material só entra no estoque após confirmação da quantidade recebida. Uma devolução é um movimento separado.
- Em **Financeiro**, vincule a nota fiscal a um compromisso existente ou prepare uma despesa. Em **Conciliação**, compare o movimento efetivado com mensagens, arquivos e baixas manuais. Revise a distribuição entre contas. O total precisa coincidir com o extrato. Um estorno de movimento dividido abrange todas as partes. Nenhuma dessas operações transfere dinheiro.

## Da conversa à entrega

- **Minhas obras** permite preparar uma nova obra a partir de uma conversa selecionada ou texto colado. Confira possíveis duplicatas. Em **Plano da obra**, compare um pedido com tarefas existentes. Pedidos de retirada viram decisões para revisão.
- **Caixa de entrada** mostra apontamentos, cotações, entregas, devoluções e alterações de prazo. Confira unidade, trabalhador, data e conflitos no cronograma. Revise os pagamentos separadamente. Para uma cotação ou decisão pendente, use **Acompanhamento**. É possível reclassificar ocorrências antigas sem apagar o histórico. Defeitos não resolvidos continuam bloqueando a entrega.
- **Visão geral** resume novidades e pendências. **Assistente** responde com referências aos trechos selecionados. Para valores históricos, confira período, comparabilidade e amostra antes de adotar um preço ou ajustar uma duração.
- Em **Diário de obra**, prepare o registro privado com fatos confirmados e escolha relatos e fotos. O aviso de semelhança visual é uma aproximação local, sem exclusão automática. Revise anexos antes de publicar.
- Em **Área do cliente**, prepare uma mensagem semanal a partir dos dados permitidos no portal. Copiar o texto mantém o envio sob seu controle. Aprovação de proposta ou alteração continua vinculada à versão apresentada. **Entrega e garantias** reúne defeitos, acompanhamentos e documentos de garantia. Confira as datas no original.
