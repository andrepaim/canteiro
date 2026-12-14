# Orçamento, adicionais e caixa

## Um acerto na demonstração

Em **Reforma em Pinheiros**, abra **Financeiro**. A entrada de R$ 52.108,56 e as saídas de R$ 42.242,00 deixam R$ 9.866,56 na obra. A caçamba já foi paga pela empresa. Os R$ 2.600,00 a reembolsar fazem parte dos R$ 80.762,84 a receber. Somar os dois campos contaria o reembolso em dobro.

1. Em **Acerto de sexta**, confira Rafael Martins. Ele tem R$ 3.510,00 de serviço medido a receber e R$ 10.710,00 de saldo total contratado. Clique em **Pagar** para ver o valor medido sugerido.
2. Confirme uma baixa fictícia de R$ 4.000,00. Os R$ 490,00 além da medição aparecem como adiantamento à equipe. O custo realizado permanece igual.
3. Na conta **Reembolso · Caçamba de entulho**, registre R$ 600,00 recebidos. Restam R$ 2.000,00 a reembolsar. A margem do contrato permanece igual.
4. Em **Extrato**, estorne o último recebimento com uma justificativa. A cobrança retorna a R$ 2.600,00. O registro original continua visível.
5. Em **Alterações**, confira o nicho iluminado. A aprovação da versão publicada acrescenta R$ 2.850,00 ao preço, R$ 1.740,00 ao custo orçado e três dias ao término da obra. A proposta original continua disponível em **Orçamento**.

A demonstração usa dados inventados. Nenhuma baixa movimenta dinheiro.

## Da estimativa à proposta

Em uma obra nova, use **Orçamento → Novo item** ou **Trazer do planejamento**. A importação lê os recursos ainda sem vínculo e aplica um acréscimo sobre o custo unitário. Um acréscimo de 25% sobre R$ 100,00 resulta em preço de R$ 125,00 e margem de 20%. Confira o arredondamento e as quantidades antes de publicar.

| Forma de cobrança | Preenchimento |
| --- | --- |
| Empreitada | Use quantidade 1 para o valor fechado. |
| Só mão de obra | Descreva a atividade e indique o que o cliente fornecerá nas condições. |
| Diária ou preço unitário | A quantidade multiplica o preço unitário. Informe a unidade usada na medição. |
| Administração | Informe a base por unidade e a taxa. O preço é a taxa aplicada sobre a base total. |
| Reembolso a custo | O nome aparece à parte na proposta. A cobrança depende da despesa marcada como reembolsável e paga pela empresa. |

Os valores são armazenados em centavos inteiros. Aceitam-se até três casas decimais nas quantidades e duas casas percentuais na taxa de administração. Os totais por linha são arredondados ao centavo, com meio centavo arredondado para cima.

Use **Publicar proposta** para guardar a versão, as condições e o vencimento. A publicação habilita a decisão no portal da obra. O responsável também pode registrar uma decisão externa com comprovação interna. Alterar um item durante a análise retira a versão anterior do portal. Uma decisão sobre versão vencida é recusada. Depois do aceite, use **Alterações de escopo**. Cada revisão começa como rascunho interno e precisa ser publicada novamente.

A aprovação de um adicional altera a data prevista de término uma única vez. Revise as tarefas e dependências no cronograma. Os vencimentos das contas e as datas das tarefas ficam preservados. Use **Ver proposta → Imprimir ou salvar PDF** para entregar o orçamento sem custos internos, margem, evidências ou arquivos privados. O documento mantém os dados e datas da obra registrados na publicação.

## O que cada saldo mede

| Indicador | Cálculo |
| --- | --- |
| Contrato atual | Proposta aceita mais adicionais aprovados. |
| Orçado | Custo dos itens e adicionais aprovados. Antes da proposta, usa o rascunho ou os recursos previstos. |
| Comprometido | Pedidos, contratações e contas manuais. Cada recurso conta pelo maior valor entre compromisso e realização. |
| Realizado | Entregas líquidas de devoluções, trabalho apontado e despesas marcadas como realizadas. |
| Custo final previsto | Em cada recurso orçado com vínculo, mantém o maior entre provisão e custo projetado. Para a parte sem vínculo, usa o maior entre orçamento restante e soma das projeções sem vínculo. Na entrega, usa os compromissos e realizações registrados. |
| Margem prevista | Diferença entre preço e custo final previsto, dividida pelo preço. Os reembolsos ficam fora da margem, dos custos próprios e do preço. |
| A gastar | Custo final previsto menos saídas próprias já pagas, com mínimo zero. |
| A pagar | Compromissos integrais em aberto, incluindo adiantamentos futuros previstos no contrato e compras reembolsáveis. |
| A receber | Parcelas e saldo livre do contrato em aberto, mais reembolsos devidos. |
| Saldo da obra | Todas as entradas menos todas as saídas confirmadas, inclusive repasses. |

**Agendar parcela** separa parte do saldo livre do contrato para outro vencimento. Um sinal recebido antes da aprovação vira crédito e é abatido do contrato assim que houver aceite. Para pagar material ou profissional já cadastrado, selecione sua conta. **Nova despesa** atende custos avulsos, como frete. Na baixa é possível vincular um arquivo interno da obra.

O pagamento de uma despesa reembolsável abre a cobrança no mesmo vínculo e vencimento. Uma devolução diminui o limite cobrável. Saldos credores exigem conferência com quem recebeu a mais. Para estornar uma saída já reembolsada, estorne primeiro a entrada correspondente. O estorno é integral por baixa. Para corrigir parte de um valor, estorne e refaça a baixa com o valor correto.

O módulo usa o núcleo de `vendor/work-ledger` para validar centavos, obrigações, pagamentos, alocações, reembolsos e estornos. Cada baixa confere o saldo atual do vínculo. A identificação de um movimento bancário já conciliado fica reservada em toda a empresa, inclusive após estorno. A prévia procura primeiro uma baixa manual sem estorno e sem origem bancária na mesma obra, inclusive em contas quitadas. Data, valor, sentido e contraparte precisam coincidir. A comparação do nome ignora acentos, diferenças de caixa e espaços repetidos. Se houver uma conta selecionada, o vínculo também precisa ser idêntico. Ao confirmar uma correspondência única, a conciliação associa a origem à baixa existente.

Se duas contas abertas forem compatíveis, escolha a conta na revisão. Se várias baixas manuais ainda coincidirem, a confirmação fica bloqueada. Confira os comprovantes antes de continuar. Uma contraparte diferente ou sem identificação impede a associação automática. Ao confirmar uma saída como despesa avulsa, verifique se ela já foi paga sob outro nome.

## Previsões e referências

A aba **Caixa da empresa** agrega o saldo inicial e todas as obras. A projeção considera contas abertas até o dia de hoje mais 30 dias, inclusive. Os vencidos entram no primeiro dia. O gráfico mostra o saldo ao fim de cada dia. Compromissos e recebimentos em aberto podem mudar. Itens sem contratação, adicionais em análise e compras sem pedido não entram na curva.

**Histórico** usa as obras entregues. A duração inclui os dias de início e entrega. Os custos unitários agrupam nomes e unidades iguais, calculam uma média ponderada pelas quantidades em cada obra e depois dão o mesmo peso a cada obra. A coluna **Obras** informa o tamanho da amostra. Compare escopos, especificações e datas antes de usar uma referência como preço.

## Verificação automatizada

```sh
npx vitest run tests/finance.test.ts
npm run build
npx playwright test e2e/finance.spec.ts
```
