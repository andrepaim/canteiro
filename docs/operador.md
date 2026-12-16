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

Em uma [instalação privada](deployment.md#agente-opcional), configure o provedor e inicie o servidor com `CANTEIRO_AGENT=1`. Abra a obra e vá a **Integrações → Permissões por ação**. As permissões começam desativadas em cada obra. A configuração das quatro investigações anteriores é independente.

- Para preparar um contrato pelo operador, habilite **Consultar Arquivos** e **Importar contrato como rascunho**. Comece com **Pedir aprovação**. Para retomar um rascunho por pedido, habilite **Encaminhar contrato para aplicação**.
- Em **Assistente → Operador da obra**, selecione o PDF nas evidências e peça “Prepare o contrato selecionado para revisar as etapas e os valores”. Confira a autorização e envie. O operador consulta os dados do arquivo selecionado. A preparação do rascunho usa o leitor local. Para selecionar páginas, usar OCR ou enviar texto ao provedor, abra o importador diretamente.
- Abra **Conferir contrato em Arquivos** para revisar o rascunho. Mesmo com execução automática habilitada, aplicar o contrato e registrar o aceite são decisões suas.
- Para outros pedidos, autorize as leituras necessárias e as ações que deseja usar. O provedor pode receber o pedido, registros selecionados e dados das consultas autorizadas. Evite incluir segredos no texto. O cancelamento interrompe a execução pendente, mas não desfaz envios já realizados.
- Acompanhe propostas no **Assistente** ou na **Caixa de entrada**. Corrija campos, remova ações ou descarte o pedido. Confira a nova prévia antes de aprovar. A proposta expira em 24 horas. Se a obra ou a permissão mudar, faça um novo pedido com as fontes atuais. Consulte o **Histórico** para conferir as decisões.

## Permitir uma ação automática

Procure a ação em **Permissões por ação** e use **Configurar**. As consultas, ações revisadas e 24 ações que admitem execução automática têm controles próprios. Decisões reservadas a pessoas levam à tela correspondente. Veja o [catálogo gerado](operator-registry.md).

1. Habilite as consultas indicadas. Para uma entrega, confira pedidos e fornecedores. Entrega parcial e entrega total têm permissões separadas. Defina as origens, os filtros e os limites apresentados. Os horários seguem São Paulo. O horário final é exclusivo.
2. Use **Simular** com um exemplo. A simulação não envia dados nem faz lançamentos. Dados parciais ou arquivos que exigem leitura podem resultar em revisão. O **Modo de teste** mantém todas as alterações em revisão, inclusive as que seriam automáticas. Os pedidos ao provedor ainda podem ter custo.
3. Compare as sugestões com os fatos e registre erros antes de retirar o modo de teste. A retirada vale para a obra e afeta todas as ações configuradas como automáticas. Revise a lista, confirme a autorização e salve. Uma ação sem evidência suficiente exige revisão ou é recusada. Se uma operação do lote exigir revisão, o lote inteiro fica pendente. Alterações visíveis por um link ativo precisam de confirmação.
4. Para rodar após coletas, habilite também `CANTEIRO_AGENT_SCHEDULED=1`, configure a rotina da obra e autorize o agendamento em cada leitura e ação necessária. A fonte deve estar sincronizada e a fila deve ser elegível. A rotina trabalha com os registros da fila de WhatsApp e Saldo. Não monitora pastas nem assina ou envia mensagens.

## Interromper e recuperar

Pause uma ação, o operador da obra ou a automação da empresa. Revise os recibos antes de corrigir um lançamento pelos controles da área correspondente. Uma pausa preserva o histórico e os lançamentos concluídos. Uma mudança de conta, modelo ou fontes pode exigir nova autorização. Ao desligar o operador no servidor, as permissões são invalidadas.

Antes de atualizar, faça uma [cópia de segurança](deployment.md) e ensaie a restauração em outro diretório. A cópia mantém as importações aplicadas e os arquivos da obra. Descarta sessões, links, permissões, propostas temporárias do operador e contratos ainda em preparação. Para retomar após restaurar, confira o histórico e os arquivos, reautorize ações individualmente e repita o modo de teste.
