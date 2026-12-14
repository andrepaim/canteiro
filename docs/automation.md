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
