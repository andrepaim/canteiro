# Operador da obra e contratos

Para montar o plano a partir de um contrato, comece em **Arquivos → Importar contrato**. O mesmo botão aparece no **Assistente**. Se a obra ainda não existe, escolha **Nova obra por contrato** na lista de obras. A leitura local funciona com o operador desligado e sem contas de WhatsApp, Saldo ou OpenAI.

## Do PDF ao orçamento

1. Instale os [leitores isolados no servidor Linux](extraction.md). Selecione um PDF e confira a obra de destino. Escolha páginas e método. Comece com texto, use OCR para digitalizações ou preencha manualmente. A opção externa pede autorização para enviar o texto das páginas ao provedor e pode consumir créditos.
2. Confira a origem dos dados, as datas completas, as etapas e os preços. Abra a referência de página e compare com o original. Verifique também os anexos. Corrija campos incertos e exclua linhas que não devem entrar. Confira especialmente os números lidos por OCR. O sistema não autentica assinaturas nem interpreta todas as cláusulas.
3. Distinga o preço cobrado do cliente, o teto interno de custo e o custo conhecido. Um custo em aberto deixa a previsão incompleta. Se a soma dos itens divergir do contrato, resolva a diferença antes de aplicar o orçamento. Para trabalhar primeiro nas datas, faça uma prévia sem o orçamento.
4. Use **Conferir alterações** para salvar as correções. Confira o impacto na obra e o que ficará visível na área do cliente. Com um link ativo, confirme separadamente a exposição indicada. **Aplicar alterações** grava o conjunto revisado. Confira as etapas no plano, as datas no cronograma e os valores no orçamento.
5. Em **Importações de contratos**, retome um rascunho ou abra o recibo para comparar o plano com os termos importados. Rascunhos expiram em sete dias. Descartar um rascunho não apaga arquivos que já estão na obra. O PDF de uma obra nova fica em preparação até a aplicação.
6. Se já existe um aceite fora do Canteiro, use **Registrar contrato já assinado** somente após conferir partes, versão, arquivo, assinatura e vencimento. Informe a evidência do aceite. Confira as parcelas separadamente. Um sinal de 20% sobre R$ 80.000,00 corresponde a R$ 16.000,00. Uma condição como “na entrega” precisa de uma data confirmada. Registrar o acordo não registra o recebimento. Trate mudanças posteriores como aditivos.

## Pedir ajuda ao operador

Em uma [instalação privada](deployment.md#agente-opcional), configure o provedor e inicie o servidor com `CANTEIRO_AGENT=1`. Abra a obra e vá a **Integrações → Permissões por ação**. As permissões começam desativadas em cada obra. As quatro [investigações](automation.md#agente-da-obra) têm configuração própria. Na [tela unificada](deployment.md#assistente-unificado), use **Assistente → Usar IA → Preparar alterações** para solicitar ações. Na tela anterior, abra **Assistente → Operador da obra**.

- Para preparar um contrato pelo operador, habilite **Consultar Arquivos** e **Importar contrato como rascunho**. Comece com **Pedir aprovação**. Para retomar um rascunho por pedido, habilite **Encaminhar contrato para aplicação**.
- Selecione o PDF nas evidências e peça “Prepare o contrato selecionado para revisar as etapas e os valores”. Confira a autorização e envie. O operador consulta os dados do arquivo selecionado. A preparação do rascunho usa o leitor local. Para selecionar páginas, usar OCR ou enviar texto ao provedor, abra o importador diretamente.
- Abra **Conferir contrato em Arquivos** para revisar o rascunho. Mesmo com execução automática habilitada, aplicar o contrato e registrar o aceite são decisões suas.
- Para outros pedidos, autorize as leituras necessárias e as ações que deseja usar. O provedor pode receber o pedido, registros selecionados e dados das consultas autorizadas. Evite incluir segredos no texto. O cancelamento interrompe a execução pendente, mas não desfaz envios já realizados.
- Acompanhe propostas no **Assistente** ou na **Caixa de entrada**. Corrija campos, remova ações ou descarte o pedido. Confira a nova prévia antes de aprovar. A proposta expira em 24 horas. Se a obra ou a permissão mudar, faça um novo pedido com as fontes atuais. Consulte o **Histórico** para conferir as decisões.

## Consultar pelo Assistente unificado

Para testar, escolha uma obra com tarefas e contas conhecidas. Em **Integrações → Permissões por ação**, habilite **Consultar tarefas** e **Calcular prazos**. Cada cálculo começa desligado. A permissão para calcular depende das leituras que você autorizou.

1. Em **Assistente → Local**, pergunte “O que vence até sexta?”. Confira as tarefas e os valores a pagar e a receber.
2. Escolha **Continuar com IA** e mantenha **Só consultar**. Confira as ações autorizadas, o provedor, a cota e as evidências. Marque a autorização e use **Enviar pedido**. O modelo pode receber o texto, os registros selecionados e resultados das consultas permitidas. Mesmo uma consulta sem alterações pode consumir créditos.
3. Com acesso apenas às tarefas, o cálculo de prazos do operador mostra **Somente tarefas**. Isso não significa que as contas estejam em dia. Para incluí-las, habilite **Consultar contas** e faça outro pedido. Compare a data, as tarefas em atraso e os saldos em aberto com o resultado local.
4. Para perguntar “Compare os vencimentos até sexta com o caixa dos próximos 30 dias”, habilite também **Consultar Financeiro** e **Calcular fluxo de caixa**. Confira os cartões **Cálculo conferido**, abra os registros e verifique eventuais avisos de escopo parcial ou resultado limitado. Se o cálculo estiver desatualizado ou sem confirmação, refaça a consulta ou confira em **Local**.

O atalho local de adiantamentos da empresa inclui todas as obras. Para comparar obras com o operador, selecione cada uma nas evidências e confira as permissões de consulta, cálculo e fontes necessárias em todas as envolvidas. Confira a seleção antes de usar o total como referência. Desligar um cálculo preserva as consultas que você já autorizou separadamente. Para restringir os dados, revise também essas leituras.

**Só consultar** permite cálculos e prévias. Para testar um plano, autorize **Preparar plano local** ou **Estimar plano local** e descreva o serviço com as medidas. Se o operador apresentar uma prévia, use **Revisar plano** para ajustar quantidades, preços e prazos. **Aplicar plano** continua sendo uma decisão separada. A geração direta em **Criar plano** funciona mesmo sem as permissões do operador. O [importador de PDF](#do-pdf-ao-orçamento) tem controles próprios.

**Preparar alterações** permite propor ações e, quando autorizado, executá-las. Para experimentar com revisão, mantenha o **Modo de teste** ativo e configure **Criar registro privado** para **Pedir aprovação**. Peça “Registre no diário que a pintura começou”. Confira se **Publicar** está marcado como **Não**. Ajuste a proposta ou descarte-a. Para salvar o registro privado, use **Aprovar e aplicar**.

Se a conexão cair durante o envio, consulte o **Histórico** antes de tentar novamente. **Retomar no novo pedido** reaproveita a pergunta na tela unificada. Verifique o texto, a finalidade e as fontes antes de autorizar outro envio.

## Permitir uma ação automática

Procure a ação em **Permissões por ação** e use **Configurar**. As consultas, ações revisadas e 24 ações que admitem execução automática têm controles próprios. Decisões reservadas a pessoas levam à tela correspondente. Veja o [catálogo gerado](operator-registry.md).

1. Habilite as consultas indicadas. Para uma entrega, confira pedidos e fornecedores. Entrega parcial e entrega total têm permissões separadas. Defina as origens, os filtros e os limites apresentados. Os horários seguem São Paulo. O horário final é exclusivo.
2. Use **Simular** com um exemplo. A simulação não envia dados nem faz lançamentos. Dados parciais ou arquivos que exigem leitura podem resultar em revisão. O **Modo de teste** mantém todas as alterações em revisão, inclusive as que seriam automáticas. Os pedidos ao provedor ainda podem ter custo.
3. Compare as sugestões com os fatos e registre erros antes de retirar o modo de teste. A retirada vale para a obra e afeta todas as ações configuradas como automáticas. Revise a lista, confirme a autorização e salve. Uma ação sem evidência suficiente exige revisão ou é recusada. Se uma operação do lote exigir revisão, o lote inteiro fica pendente. Alterações visíveis por um link ativo precisam de confirmação.
4. Para rodar após coletas, habilite também `CANTEIRO_AGENT_SCHEDULED=1`, configure a rotina da obra e autorize o agendamento em cada leitura e ação necessária. A fonte deve estar sincronizada e a fila deve ser elegível. A rotina trabalha com os registros da fila de WhatsApp e Saldo. Não monitora pastas nem assina ou envia mensagens.

## Interromper e recuperar

Pause uma ação, o operador da obra ou a automação da empresa. Revise os recibos antes de corrigir um lançamento pelos controles da área correspondente. Uma pausa preserva o histórico e os lançamentos concluídos. Uma mudança de conta, modelo ou fontes pode exigir nova autorização. Ao desligar o operador no servidor, as permissões são invalidadas.

Antes de atualizar, faça uma [cópia de segurança](deployment.md) e ensaie a restauração em outro diretório. A cópia mantém as importações aplicadas e os arquivos da obra. Descarta sessões, links, permissões, propostas temporárias do operador e contratos ainda em preparação. Para retomar após restaurar, confira o histórico e os arquivos, reautorize ações individualmente e repita o modo de teste.
