# Da primeira obra à entrega

Para conhecer o Canteiro, execute `npm run demo` depois da [instalação](deployment.md). O servidor de demonstração usa exemplos fictícios e descarta os dados quando o processo termina. Para trabalhar de verdade, use `npm start`.

## Abrir uma obra

Em **Configurações**, informe a empresa e o saldo anterior a todos os lançamentos. Em **Minhas obras**, escolha **Nova obra**. Informe o cliente, o endereço, o prazo e os serviços desejados. Comece em **Orçamento** ou **Em andamento**. Use o lápis no resumo para editar ou pausar a obra.

A faixa superior troca a obra selecionada. A seta circular atualiza os dados depois de uma alteração feita em outro navegador. No celular, **Mais** abre o menu completo. Se houver um conflito de revisões, confira os valores atualizados antes de reenviar.

## Conectar o WhatsApp e o Saldo

Em **Integrações**, conecte o WhatsApp e o Saldo da empresa. Vincule o grupo à obra, associe cada contato ao cliente, profissional ou fornecedor e escolha a conta padrão. Em **Caixa de entrada → Conferir período**, escolha as fontes e revise a prévia. Para a análise conjunta, escolha **Integrações → OpenAI → Continuar com ChatGPT** e selecione o modelo da conta. Veja o [passo a passo de configuração e revisão](intelligence.md#conectar-a-empresa-e-selecionar-fontes-por-obra).

## Montar o plano e combinar o preço

1. Selecione **Criar com o assistente** e descreva os ambientes. Por exemplo, “Cozinha de 12 m², retirar o revestimento antigo, trocar tomadas, assentar piso e pintar”.
2. Confira cada medida e cotação, os dias de trabalho e as exclusões. A estimativa local usa referências ilustrativas. Ajuste as premissas antes de **Aplicar plano**.
3. Em **Plano da obra**, organize ambientes, etapas, serviços e tarefas. Defina responsáveis, dependências e datas. Também é possível começar pelo plano manual. O avanço físico pondera as tarefas pela duração.
4. Em **Equipe** e **Materiais**, confira a distribuição por etapa. Use **Orçamento** para revisar os itens vinculados, os preços unitários, a margem e os reembolsos. Recursos sem etapa aparecem em **Geral**. Confira os itens do orçamento se alterar o planejamento depois da importação.
5. Publique a proposta, confira a prévia em **Área do cliente** e gere o acesso. Se o aceite ocorrer fora do sistema, registre a comprovação. Mudar os dados do cabeçalho retira de análise uma proposta ainda pendente. Publique a nova versão.

## Acompanhar a semana

- Compare cotações, escolha o fornecedor, anote os pedidos e registre as entregas parciais. Registre presença, adiantamentos, consumo e devoluções. O [guia de planejamento](planning.md) detalha essas operações.
- Use **Diário de obra → Novo registro** para registrar uma visita. Tire uma foto ou escolha um anexo. Sem marcar a publicação, o registro fica privado. Um arquivo anexado a mais de uma publicação permanece acessível enquanto qualquer uma delas estiver publicada. Verifique nomes, conteúdo e metadados das fotos antes de compartilhar.
- Abra **Caixa de entrada → Importar**. Comece com **Exemplos** na demonstração. Revise o texto original e a obra, corrija os vínculos e confirme ou recuse cada sugestão. Em caso de dúvida, deixe pendente. Consulte o [guia de importação](intelligence.md).
- Em **Alterações**, registre o serviço adicional com preço, custo interno, dias e evidência. Publique a versão desejada. A aprovação ajusta o valor e o término. Revise as datas das tarefas no cronograma.
- No **Financeiro**, confira recebimentos, adiantamentos, reembolsos e valores devidos à equipe. Para corrigir uma baixa, use o estorno com justificativa. Veja o [exemplo de acerto](finance.md). No **Assistente**, pergunte “O que vence até sexta?”.

## Apresentar o resultado e encerrar

Em **Área do cliente**, marque **Diário semanal** e escolha a data final. O filtro seleciona sete dias de diário. O contrato, os saldos e o avanço mostram o estado atual. Salve a versão desejada em PDF para manter uma cópia datada. Se o navegador incluir o endereço da página na impressão, desative cabeçalhos e rodapés para não expor o link de acesso.

Abra a área do cliente em outro navegador e confira os dados antes de enviar o link. Propostas e alterações publicadas ficam disponíveis para decisão. Verifique pessoalmente quem recebeu o acesso. O registro identifica a origem da ação como cliente ou empresa. Ele não autentica a identidade civil do portador do link.

Em **Entrega e garantias**, registre e resolva pendências. Ao concluir todas as tarefas e pendências, registre a data e a comprovação do aceite. Inclua garantias e manuais, defina lembretes e registre os retornos como pendências de pós-obra. Consulte **Histórico** para comparar obras entregues e preços observados. Os alertas aparecem dentro do aplicativo.

## Piloto

Antes de usar em uma obra real, faça um ensaio autorizado com uma semana encerrada.

1. Registre os saldos iniciais, compromissos, dias de trabalho e materiais entregues. Guarde o fechamento original para comparação independente.
2. Confira os arquivos e o intervalo de importação. Conte sugestões corretas, incorretas, repetidas e ausentes. Reimporte o mesmo período e verifique se os saldos permanecem iguais.
3. Compare o caixa, os adiantamentos, os reembolsos e o saldo contratual com os registros de origem. Investigue cada diferença.
4. Valide o relatório com o destinatário, revogue o link e teste a restauração de um backup. Anote o tempo de fechamento e o que ainda exigiu conferência manual.
