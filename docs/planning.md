# Planejamento, equipe e materiais

## Uma obra do início ao acerto

1. Em **Equipe**, inclua a pessoa ou empresa responsável. Selecione o regime, o preço, a quantidade prevista e o vencimento. Marque **Contratação confirmada** quando houver acordo.
2. Em **Plano da obra**, cadastre um ambiente, como Cozinha, e uma etapa, como Instalações. O ambiente é opcional. Use **Serviço** para agrupar tarefas semelhantes na etapa.
3. Crie a tarefa **Passar tubulação**. Crie **Fechar parede** e marque **Passar tubulação** em **Depende de**. A segunda tarefa permanece bloqueada até a primeira chegar a 100%. Atribua o profissional na própria tarefa.
4. Em **Cronograma**, clique na primeira tarefa e aumente a duração. Confira o deslocamento da segunda. Altere o percentual no formulário ou conclua a tarefa pelo botão de confirmação no plano.
5. Em **Materiais**, registre um fornecedor e um lote de tubos. Use **Solicitar cotação** para anotar a consulta feita ao fornecedor. Informe o preço por unidade e a entrega prevista. Repita com outra loja para comparar o total e o prazo. Em **Pedir**, confira a resposta escolhida e o vencimento antes de confirmar.
6. Registre os recebimentos parciais com a data real. Use **Registrar consumo** para baixar o material aplicado e **Devolver** para registrar a devolução ao fornecedor. Em **Pedido e movimentações**, confira as datas, os volumes e o valor realizado.
7. Em **Equipe**, use **Registrar trabalho** para a diária, horas, produção ou fração da empreitada. Use **Pagamento ou adiantamento** para lançar uma saída de dinheiro já ocorrida. Essa baixa aparece também no financeiro. Confira a conta antes de lançar outro pagamento.

O Canteiro mantém o registro interno. O contato com o fornecedor, o pedido efetivo e a transferência de dinheiro são feitos fora do aplicativo.

## Datas, avanço e disponibilidade

Os prazos usam dias corridos, incluindo o primeiro e o último dia. Uma tarefa de um dia começa e termina na mesma data. Cada dependência impõe início a partir do dia seguinte ao término da tarefa anterior. Um atraso propaga apenas os deslocamentos necessários. A duração das tarefas seguintes é preservada. Antecipar o término mantém as folgas já planejadas. O sistema recusa ciclos e impede reabrir uma tarefa enquanto uma sucessora estiver iniciada.

Mover o início de uma etapa desloca as tarefas dela. A janela da etapa se expande para incluir as tarefas. Quando a data final ultrapassa o prazo da obra, a empresa recebe um alerta e pode revisar as datas. A entrega da obra encerra o cronograma. Recebimentos pendentes e acertos financeiros continuam disponíveis.

O avanço físico considera apenas as tarefas. Multiplique o percentual de cada tarefa pelos respectivos dias e divida a soma pelo total de dias das tarefas. Por exemplo, uma tarefa concluída de dois dias e uma tarefa de seis dias pela metade representam 62,5%, exibidos como 63%. Tarefas simultâneas contam separadamente. O sistema só exibe 100% após a conclusão de todas. Alterar custos e pagamentos preserva esse indicador.

O conflito de agenda considera tarefas em aberto em obras ainda não entregues. Há alerta quando uma mesma pessoa foi alocada em dias coincidentes, inclusive no primeiro e no último dia. A comparação usa o nome, ignorando acentos, maiúsculas e espaços repetidos. Use nomes completos para distinguir homônimos e a mesma grafia entre obras. A agenda não separa turnos no mesmo dia.

## Como ler os valores

| Registro | Previsto | Comprometido | Realizado |
| --- | --- | --- | --- |
| Material | Quantidade prevista × preço estimado | Quantidade pedida, descontadas as devoluções, × preço confirmado | Quantidade recebida, descontadas as devoluções, × preço confirmado |
| Profissional | Quantidade prevista × preço vigente | Maior entre valor contratado e trabalho realizado | Soma dos apontamentos pelo preço registrado em cada lançamento |

- Um recurso corresponde a uma única conta financeira. O material é reconhecido no recebimento. O consumo reduz o estoque sem gerar outra despesa. Uma devolução após pagamento pode gerar crédito com o fornecedor.
- Cada lote admite uma resposta por fornecedor, revisável até o pedido. Quantidade e unidade ficam vinculadas às cotações. Novas compras usam outro lote. A devolução é ao fornecedor pelo preço do pedido, sem reposição automática.
- O valor de um adiantamento em aberto é a parte do pagamento que excede o trabalho registrado. O saldo do compromisso considera o contratado, incluindo serviço ainda por fazer. Pagamentos e estornos são registrados no financeiro.
- Registre no máximo um apontamento por profissional por dia. Some as horas ou unidades do dia. Para 50% de uma empreitada, informe 0,5. O arredondamento cumulativo garante que o total das medições a 100% coincida com os centavos do contrato.
- Os totais nas telas operacionais incluem reembolsáveis. Marque a opção antes da compra, contratação ou apontamento para que o financeiro acompanhe o reembolso separadamente.
- Os preços são registrados em reais e armazenados em centavos inteiros. As quantidades aceitam até três casas decimais.

## Assistente e demonstração

Um plano revisado distribui as tarefas pelos dias de cada etapa a partir do início da obra. Etapas consecutivas são dependentes, e tarefas da mesma etapa podem ocorrer em paralelo. Revise as datas, atribuições e vínculos de serviço após aplicar o plano. A sugestão de um profissional avulso cria a previsão de uma diária. Uma sugestão de entrega indica o recebimento de todo o saldo do pedido. Para recebimentos parciais, informe a quantidade em **Materiais**.

A demonstração usa dados fictícios. Em Pinheiros há seis etapas, doze tarefas e avanço inicial de 42%. Consulte **A receber** para localizar o porcelanato em atraso. **Cotações** mostra as propostas para a tinta. A obra anterior está entregue e tem avanço de 100%.

## Verificação local

Com as dependências instaladas, use `npx vitest run tests/planning*.test.ts` para testar o domínio, incluindo a integração com contas e as propriedades do cálculo. Depois de `npm run build`, use `npx playwright test e2e/planning.spec.ts` para percorrer o fluxo em Chromium com uma obra fictícia. O teste começa em tela grande e conclui as compras com largura de 360 px.
