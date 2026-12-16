# Operator registry

Generated with `npm run inventory`. Edit the [registry](../src/operator/registry.ts) and the route declarations, then regenerate this file. CI checks the result against a fresh in-memory server.

## Permission ceilings

All optional grants start disabled. The table gives the highest permitted level for each capability. See the [conditions](operator-permissions.md) and [owner guide](operador.md). A blank command indicates a query, specialized handler or handoff. The model can only request typed lookups, calculations and proposals.

For calculations with named sections, enable at least one section. Each section requires all of its listed reads. The assistant is available by default. Pi calculations still require explicit grants.

| Key | Screen | Action | Ceiling | Owner command | Required reads | Available settings |
| --- | --- | --- | --- | --- | --- | --- |
| `portfolio.read` | portfolio | Consultar Obra selecionada | read |  |  | scheduled, expires, startTime, endTime |
| `summary.read` | summary | Consultar Resumo da obra | read |  |  | scheduled, expires, startTime, endTime |
| `plan.read` | plan | Consultar Ambientes e serviços | read |  |  | scheduled, expires, startTime, endTime |
| `schedule.read` | schedule | Consultar Cronograma | read |  |  | scheduled, expires, startTime, endTime |
| `team.read` | team | Consultar Equipe | read |  |  | scheduled, expires, startTime, endTime |
| `materials.read` | materials | Consultar Materiais | read |  |  | scheduled, expires, startTime, endTime |
| `budget.read` | budget | Consultar Orçamento | read |  |  | scheduled, expires, startTime, endTime |
| `finance.read` | finance | Consultar Financeiro | read |  |  | scheduled, expires, startTime, endTime |
| `changes.read` | changes | Consultar Alterações | read |  |  | scheduled, expires, startTime, endTime |
| `diary.read` | diary | Consultar Diário de obra | read |  |  | scheduled, expires, startTime, endTime |
| `handover.read` | handover | Consultar Entrega | read |  |  | scheduled, expires, startTime, endTime |
| `inbox.read` | inbox | Consultar Caixa de entrada | read |  |  | scheduled, expires, startTime, endTime |
| `assistant.read` | assistant | Consultar Assistente | read |  |  | scheduled, expires, startTime, endTime |
| `reports.read` | reports | Consultar Área do cliente | read |  |  | scheduled, expires, startTime, endTime |
| `history.read` | history | Consultar Histórico | read |  |  | scheduled, expires, startTime, endTime |
| `documents.read` | documents | Consultar Arquivos | read |  |  | scheduled, expires, startTime, endTime |
| `connections.read` | connections | Consultar Integrações | read |  |  | scheduled, expires, startTime, endTime |
| `settings.read` | settings | Consultar Configurações | read |  |  | scheduled, expires, startTime, endTime |
| `suppliers.read` | materials | Consultar fornecedores | read |  |  | scheduled, expires, startTime, endTime |
| `orders.read` | materials | Consultar pedidos | read |  |  | scheduled, expires, startTime, endTime |
| `quotes.read` | materials | Consultar cotações | read |  |  | scheduled, expires, startTime, endTime |
| `workers.read` | team | Consultar profissionais | read |  |  | scheduled, expires, startTime, endTime |
| `bills.read` | finance | Consultar contas | read |  |  | scheduled, expires, startTime, endTime |
| `payments.read` | finance | Consultar pagamentos | read |  |  | scheduled, expires, startTime, endTime |
| `saldo.read` | finance | Consultar movimentos do Saldo | read |  |  | scheduled, expires, startTime, endTime |
| `messages.read` | inbox | Consultar mensagens do WhatsApp | read |  |  | scheduled, expires, startTime, endTime |
| `followups.read` | inbox | Consultar providências | read |  |  | scheduled, expires, startTime, endTime |
| `tasks.read` | plan | Consultar tarefas | read |  |  | scheduled, expires, startTime, endTime |
| `phases.read` | plan | Consultar etapas | read |  |  | scheduled, expires, startTime, endTime |
| `issues.read` | handover | Consultar pendências | read |  |  | scheduled, expires, startTime, endTime |
| `warranties.read` | handover | Consultar garantias | read |  |  | scheduled, expires, startTime, endTime |
| `supplier.create` | materials | Cadastrar fornecedor | auto | `plan.supplier.save` | `suppliers.read` | scheduled, expires, startTime, endTime, dailyLimit, sources |
| `material.create` | materials | Cadastrar material | auto | `plan.material.save` | `materials.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, amountLimit, dailyAmount, filters, maxQuantity |
| `worker.create` | team | Cadastrar profissional | auto | `plan.worker.save` | `workers.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, amountLimit, dailyAmount, filters, maxQuantity |
| `quote.record` | materials | Registrar cotação | auto | `plan.quote.answer` | `quotes.read`, `suppliers.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, amountLimit, dailyAmount, filters |
| `delivery.full` | materials | Registrar entrega total | auto | `plan.material.move` | `orders.read`, `suppliers.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, amountLimit, dailyAmount, filters, maxQuantity |
| `delivery.partial` | materials | Registrar entrega parcial | auto | `plan.material.move` | `orders.read`, `suppliers.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, amountLimit, dailyAmount, filters, maxQuantity |
| `work.day` | team | Registrar diária | auto | `plan.worker.log` | `workers.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, amountLimit, dailyAmount, filters, maxQuantity |
| `issue.create` | handover | Registrar pendência | auto | `site.issue` | `issues.read` | scheduled, expires, startTime, endTime, dailyLimit, sources |
| `warranty.create` | handover | Registrar garantia privada | auto | `site.warranty` | `warranties.read`, `documents.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, filters |
| `expense.create` | finance | Registrar despesa | auto | `finance.bill.add` | `bills.read`, `documents.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, amountLimit, dailyAmount, filters |
| `reconcile.in` | finance | Conciliar entrada do Saldo | auto | `finance.reconcile` | `saldo.read`, `bills.read`, `payments.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, amountLimit, dailyAmount, filters |
| `reconcile.out` | finance | Conciliar saída do Saldo | auto | `finance.reconcile` | `saldo.read`, `bills.read`, `payments.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, amountLimit, dailyAmount, filters |
| `file.archive` | documents | Arquivar anexo privado | auto |  | `documents.read`, `messages.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, filters, maxQuantity |
| `invoice.link` | finance | Vincular nota fiscal | auto | `finance.invoice.link` | `documents.read`, `bills.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, amountLimit, dailyAmount, filters |
| `plan.draft` | assistant | Importar plano como rascunho | auto |  | `documents.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, maxQuantity |
| `contract.draft` | documents | Importar contrato como rascunho | auto |  | `documents.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, maxQuantity |
| `amendment.draft` | changes | Criar aditivo em rascunho | auto | `finance.change.add` | `changes.read`, `documents.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, amountLimit, dailyAmount, maxQuantity |
| `task.create` | plan | Criar tarefa | auto | `plan.task.save` | `tasks.read`, `phases.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, filters, maxQuantity |
| `task.update` | plan | Editar tarefa | auto | `plan.task.save` | `tasks.read`, `phases.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, filters, maxQuantity |
| `task.delay` | schedule | Registrar atraso | auto | `plan.task.delay` | `tasks.read`, `schedule.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, filters, maxQuantity |
| `task.progress.increase` | plan | Aumentar avanço | auto | `plan.task.progress` | `tasks.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, filters, maxQuantity, allowCompletion |
| `diary.private` | diary | Criar registro privado | auto | `site.note` |  | scheduled, expires, startTime, endTime, dailyLimit, sources, maxQuantity |
| `followup.create` | inbox | Criar providência | auto |  | `followups.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, filters |
| `reminder.create` | inbox | Criar lembrete | auto |  | `followups.read` | scheduled, expires, startTime, endTime, dailyLimit, sources, maxQuantity |
| `project.new` | portfolio | Criar obra | review | `project.new` |  | scheduled, expires, startTime, endTime |
| `project.edit` | portfolio | Editar obra | review | `project.edit` |  | scheduled, expires, startTime, endTime |
| `room.create` | plan | Criar ambiente | review | `plan.room.save` |  | scheduled, expires, startTime, endTime |
| `room.edit` | plan | Editar ambiente | review | `plan.room.save` |  | scheduled, expires, startTime, endTime |
| `phase.create` | plan | Criar etapa | review | `plan.phase.save` |  | scheduled, expires, startTime, endTime |
| `phase.edit` | plan | Editar etapa | review | `plan.phase.save` |  | scheduled, expires, startTime, endTime |
| `service.create` | plan | Criar serviço | review | `plan.service.save` |  | scheduled, expires, startTime, endTime |
| `service.edit` | plan | Editar serviço | review | `plan.service.save` |  | scheduled, expires, startTime, endTime |
| `task.progress.decrease` | plan | Reduzir avanço | review | `plan.task.progress` |  | scheduled, expires, startTime, endTime |
| `task.assign` | plan | Alterar alocação da tarefa | review | `plan.task.save` |  | scheduled, expires, startTime, endTime |
| `task.dependencies` | plan | Alterar dependências | review | `plan.task.save` |  | scheduled, expires, startTime, endTime |
| `worker.edit` | team | Editar profissional | review | `plan.worker.save` |  | scheduled, expires, startTime, endTime |
| `worker.hire` | team | Confirmar contratação | review | `plan.worker.save` |  | scheduled, expires, startTime, endTime |
| `work.other` | team | Registrar outras medições | review | `plan.worker.log` |  | scheduled, expires, startTime, endTime |
| `supplier.edit` | materials | Editar fornecedor | review | `plan.supplier.save` |  | scheduled, expires, startTime, endTime |
| `material.edit` | materials | Editar material | review | `plan.material.save` |  | scheduled, expires, startTime, endTime |
| `quote.edit` | materials | Revisar cotação | review | `plan.quote.answer` |  | scheduled, expires, startTime, endTime |
| `plan.quote.request` | materials | Registrar solicitação de cotação | review | `plan.quote.request` |  | scheduled, expires, startTime, endTime |
| `plan.order.create` | materials | Registrar pedido | review | `plan.order.create` |  | scheduled, expires, startTime, endTime |
| `plan.order.reschedule` | materials | Reagendar entrega | review | `plan.order.reschedule` |  | scheduled, expires, startTime, endTime |
| `material.consume` | materials | Registrar consumo | review | `plan.material.move` |  | scheduled, expires, startTime, endTime |
| `material.return` | materials | Registrar devolução | review | `plan.material.move` |  | scheduled, expires, startTime, endTime |
| `finance.line.add` | budget | Criar item do orçamento | review | `finance.line.add` |  | scheduled, expires, startTime, endTime |
| `finance.line.edit` | budget | Editar item do orçamento | review | `finance.line.edit` |  | scheduled, expires, startTime, endTime |
| `finance.line.remove` | budget | Remover item do orçamento | review | `finance.line.remove` |  | scheduled, expires, startTime, endTime |
| `finance.import` | budget | Importar custos | review | `finance.import` |  | scheduled, expires, startTime, endTime |
| `proposal.draft` | budget | Preparar proposta | review |  |  | scheduled, expires, startTime, endTime |
| `finance.bill.incurred` | finance | Marcar despesa realizada | review | `finance.bill.incurred` |  | scheduled, expires, startTime, endTime |
| `finance.bill.cancel` | finance | Cancelar despesa | review | `finance.bill.cancel` |  | scheduled, expires, startTime, endTime |
| `finance.milestone` | finance | Criar parcela | review | `finance.milestone` |  | scheduled, expires, startTime, endTime |
| `finance.milestone.cancel` | finance | Cancelar parcela | review | `finance.milestone.cancel` |  | scheduled, expires, startTime, endTime |
| `payment.in` | finance | Registrar recebimento | review | `finance.payment` |  | scheduled, expires, startTime, endTime |
| `payment.out` | finance | Registrar pagamento | review | `finance.payment` |  | scheduled, expires, startTime, endTime |
| `reconcile.split` | finance | Dividir lançamento | review | `finance.reconcile` |  | scheduled, expires, startTime, endTime |
| `finance.reverse` | finance | Estornar baixa | review | `finance.reverse` |  | scheduled, expires, startTime, endTime |
| `finance.transfer` | finance | Transferir lançamento para outra obra | review | `finance.transfer` |  | scheduled, expires, startTime, endTime |
| `automation.move` | finance | Mover movimento na fila | review | `automation.move` |  | scheduled, expires, startTime, endTime |
| `finance.change.edit` | changes | Editar aditivo | review | `finance.change.edit` |  | scheduled, expires, startTime, endTime |
| `diary.attach` | diary | Registrar diário com anexos | review | `site.note` |  | scheduled, expires, startTime, endTime |
| `site.publish` | diary | Publicar registro | review | `site.publish` |  | scheduled, expires, startTime, endTime |
| `site.unpublish` | diary | Remover publicação | review | `site.publish` |  | scheduled, expires, startTime, endTime |
| `site.resolve` | handover | Resolver pendência | review | `site.resolve` |  | scheduled, expires, startTime, endTime |
| `ai.import` | inbox | Importar seleção | review | `ai.import` |  | scheduled, expires, startTime, endTime |
| `ai.triage` | inbox | Aplicar triagem | review | `ai.triage` |  | scheduled, expires, startTime, endTime |
| `ai.reclassify` | inbox | Reclassificar sugestão | review | `ai.reclassify` |  | scheduled, expires, startTime, endTime |
| `ai.finish` | inbox | Concluir providência | review | `ai.finish` |  | scheduled, expires, startTime, endTime |
| `automation.dismiss` | inbox | Dispensar anexo | review | `automation.dismiss` |  | scheduled, expires, startTime, endTime |
| `automation.skip` | inbox | Ignorar item da fila | review | `automation.skip` |  | scheduled, expires, startTime, endTime |
| `ai.plan` | assistant | Aplicar plano | review | `ai.plan` |  | scheduled, expires, startTime, endTime |
| `contract.apply` | documents | Encaminhar contrato para aplicação | review |  | `documents.read` | expires, startTime, endTime |
| `finance.propose` | budget | Publicar proposta | human | `finance.propose` |  |  |
| `finance.approve` | budget | Aprovar proposta | human | `finance.approve` |  |  |
| `finance.reject` | budget | Recusar proposta | human | `finance.reject` |  |  |
| `contract.accept` | budget | Registrar contrato assinado | human |  |  |  |
| `finance.change.publish` | changes | Publicar aditivo | human | `finance.change.publish` |  |  |
| `finance.change.decide` | changes | Decidir aditivo | human | `finance.change.decide` |  |  |
| `site.handover` | handover | Entregar obra | human | `site.handover` |  |  |
| `ai.confirm` | inbox | Confirmar sugestão | human | `ai.confirm` |  |  |
| `ai.reject` | inbox | Recusar sugestão | human | `ai.reject` |  |  |
| `portal.share` | reports | Administrar link do cliente | human |  |  |  |
| `portal.decide` | reports | Responder como cliente | human |  |  |  |
| `file.upload` | documents | Enviar arquivo local | human |  |  |  |
| `connection.bind` | connections | Vincular conversa | human | `connection.bind` |  |  |
| `connection.remove` | connections | Desvincular conversa | human | `connection.remove` |  |  |
| `connection.account` | connections | Selecionar conta | human | `connection.account` |  |  |
| `automation.rules` | connections | Configurar fontes | human | `automation.rules` |  |  |
| `automation.reset` | connections | Reiniciar coleta | human | `automation.reset` |  |  |
| `operator.settings` | connections | Gerenciar permissões | human |  |  |  |
| `automation.defaults` | settings | Alterar padrões de automação | human | `automation.defaults` |  |  |
| `workspace.edit` | settings | Editar dados da empresa | human | `workspace.edit` |  |  |
| `agent.collect` | settings | Coleta agendada | internal |  |  |  |
| `agent.expire` | settings | Expiração de evidências | internal |  |  |  |
| `agent.audit` | settings | Registro de decisões | internal |  |  |  |
| `assistant.due.read` | assistant | Calcular prazos | read |  | tasks (`tasks.read`), bills (`bills.read`) | scheduled, expires, startTime, endTime |
| `assistant.cashForecast.read` | assistant | Calcular fluxo de caixa | read |  | `finance.read` | scheduled, expires, startTime, endTime |
| `assistant.financialPosition.read` | assistant | Calcular posição financeira | read |  | `finance.read` | scheduled, expires, startTime, endTime |
| `assistant.advances.read` | assistant | Calcular capital adiantado | read |  | `finance.read` | expires, startTime, endTime |
| `assistant.progress.read` | assistant | Calcular avanço físico | read |  | schedule (`schedule.read`), tasks (`tasks.read`) | scheduled, expires, startTime, endTime |
| `assistant.materials.read` | assistant | Calcular materiais e recebimentos | read |  | materials (`materials.read`), orders (`orders.read`) | scheduled, expires, startTime, endTime |
| `assistant.alerts.read` | assistant | Identificar pontos de atenção | read |  | orders (`orders.read`), issues (`issues.read`), warranties (`warranties.read`), followups (`followups.read`), schedule (`tasks.read` + `schedule.read`), finance (`finance.read` + `bills.read` + `budget.read` + `changes.read`), costs (`finance.read` + `workers.read` + `materials.read` + `orders.read`) | scheduled, expires, startTime, endTime |
| `assistant.searchRecords.read` | assistant | Pesquisar registros autorizados | read |  | tasks (`tasks.read`), messages (`messages.read`), saldo (`saldo.read`), documents (`documents.read`), diary (`diary.read`), issues (`issues.read`), followups (`followups.read`), changes (`changes.read`), materials (`materials.read`), orders (`orders.read`), bills (`bills.read`), payments (`payments.read`), finance (`finance.read`) | scheduled, expires, startTime, endTime |
| `assistant.draftPlan.read` | assistant | Preparar plano local | read |  |  | expires, startTime, endTime |
| `assistant.estimatePlan.read` | assistant | Estimar plano local | read |  |  | expires, startTime, endTime |
| `assistant.delayPreview.read` | assistant | Simular atraso de tarefa | read |  | `schedule.read`, `tasks.read` | expires, startTime, endTime |
| `assistant.diaryPreview.read` | assistant | Preparar prévia do diário | read |  | `workers.read`, `materials.read`, `tasks.read`, `inbox.read` | expires, startTime, endTime |
| `assistant.weeklyReport.read` | assistant | Resumir semana do cliente | read |  | `reports.read` | expires, startTime, endTime |
| `assistant.scopePreview.read` | assistant | Comparar escopo de tarefas | read |  | `tasks.read` | expires, startTime, endTime |
| `assistant.enquiryPreview.read` | assistant | Preparar pedido de orçamento | read |  |  | expires, startTime, endTime |
| `assistant.similarProjects.read` | assistant | Pesquisar obras semelhantes | read |  | `portfolio.read` | expires, startTime, endTime |
| `assistant.priceComparison.read` | assistant | Comparar preços entre obras | read |  | `portfolio.read`, `materials.read`, `orders.read`, `quotes.read`, `budget.read` | expires, startTime, endTime |
| `assistant.scheduleBenchmark.read` | assistant | Comparar prazos entre obras | read |  | `portfolio.read`, `schedule.read`, `handover.read`, `budget.read` | expires, startTime, endTime |

## HTTP entry points

These routes are separate from the model tools. GET entries include the corresponding HEAD route when available.

| Route | Access path |
| --- | --- |
| `GET /api/agent` | Owner request and review |
| `GET /api/agent/drafts/:id` | Owner request and review |
| `GET /api/agent/permissions` | Owner permission controls |
| `GET /api/agent/runs/:id` | Owner request and review |
| `GET /api/ai/attachment/:projectId/:token` | Owner intake and analysis |
| `GET /api/ai/chatgpt/open/:id` | Owner connector or provider controls |
| `GET /api/ai/options` | Owner connector or provider controls |
| `GET /api/ai/saldo/accounts` | Owner connector or provider controls |
| `GET /api/ai/saldo/status` | Owner connector or provider controls |
| `GET /api/ai/settings` | Owner connector or provider controls |
| `GET /api/ai/whatsapp/status` | Owner connector or provider controls |
| `GET /api/client/files/:id` | Client link holder |
| `GET /api/client/report` | Client link holder |
| `GET /api/contracts` | Owner contract wizard |
| `GET /api/contracts/:id` | Owner contract wizard |
| `GET /api/contracts/:id/pdf` | Owner contract wizard |
| `GET /api/contracts/progress/:id` | Owner contract wizard |
| `GET /api/files/:project/:id` | Owner workspace, file or link management |
| `GET /api/session` | Session or account holder |
| `GET /api/workspace` | Owner workspace, file or link management |
| `GET /auth/callback` | Session or account holder |
| `GET /auth/finished` | Session or account holder |
| `PATCH /api/agent/drafts/:id` | Owner request and review |
| `POST /api/agent/drafts/:id/apply` | Owner request and review |
| `POST /api/agent/drafts/:id/cancel` | Owner request and review |
| `POST /api/agent/drafts/:id/discard` | Owner request and review |
| `POST /api/agent/drafts/:id/edit` | Owner request and review |
| `POST /api/agent/permissions` | Owner permission controls |
| `POST /api/agent/permissions/:key` | Owner permission controls |
| `POST /api/agent/requests` | Owner request and review |
| `POST /api/agent/runs` | Owner request and review |
| `POST /api/agent/runs/:id/cancel` | Owner request and review |
| `POST /api/agent/runs/:id/import` | Owner request and review |
| `POST /api/agent/settings` | Owner permission controls |
| `POST /api/agent/simulate` | Owner permission controls |
| `POST /api/ai/analyze` | Owner intake and analysis |
| `POST /api/ai/attachment` | Owner intake and analysis |
| `POST /api/ai/chatgpt/cancel` | Owner connector or provider controls |
| `POST /api/ai/chatgpt/manage` | Owner connector or provider controls |
| `POST /api/ai/chatgpt/start` | Owner connector or provider controls |
| `POST /api/ai/chatgpt/status` | Owner connector or provider controls |
| `POST /api/ai/chats` | Owner connector or provider controls |
| `POST /api/ai/collect` | Owner intake and analysis |
| `POST /api/ai/directory` | Owner connector or provider controls |
| `POST /api/ai/enquiry` | Owner intake and analysis |
| `POST /api/ai/extract` | Owner intake and analysis |
| `POST /api/ai/file` | Owner intake and analysis |
| `POST /api/ai/insights` | Owner intake and analysis |
| `POST /api/ai/model` | Owner connector or provider controls |
| `POST /api/ai/read` | Owner intake and analysis |
| `POST /api/ai/saldo/credentials` | Owner connector or provider controls |
| `POST /api/ai/saldo/diagnose` | Owner connector or provider controls |
| `POST /api/ai/saldo/remove` | Owner connector or provider controls |
| `POST /api/ai/saldo/sync` | Owner connector or provider controls |
| `POST /api/ai/settings` | Owner connector or provider controls |
| `POST /api/ai/transcribe` | Owner intake and analysis |
| `POST /api/ai/wa/cancel` | Owner connector or provider controls |
| `POST /api/ai/wa/start` | Owner connector or provider controls |
| `POST /api/ai/wa/status` | Owner connector or provider controls |
| `POST /api/client/decision` | Client link holder |
| `POST /api/command` | Owner command dispatcher |
| `POST /api/contracts/:id/accept` | Owner contract wizard |
| `POST /api/contracts/:id/annex` | Owner contract wizard |
| `POST /api/contracts/:id/apply` | Owner contract wizard |
| `POST /api/contracts/:id/continue` | Owner contract wizard |
| `POST /api/contracts/:id/discard` | Owner contract wizard |
| `POST /api/contracts/:id/preview` | Owner contract wizard |
| `POST /api/contracts/cancel` | Owner contract wizard |
| `POST /api/contracts/extract` | Owner contract wizard |
| `POST /api/contracts/new` | Owner contract wizard |
| `POST /api/files/:project` | Owner workspace, file or link management |
| `POST /api/login` | Session or account holder |
| `POST /api/logout` | Session or account holder |
| `POST /api/share` | Owner workspace, file or link management |
| `PUT /api/agent/permissions/:key` | Owner permission controls |
