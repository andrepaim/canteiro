# Individual agent permissions and conditional autonomy

**Permission design** · [Current keys and available fields](operator-registry.md) · [Owner instructions](operador.md) · [Operator plan](operator-agent.md) · [Full screen and command inventory](operator-capabilities.md)

An owner can let Canteiro record a delivery, require approval for linking that supplier's invoices and disable outgoing reconciliation independently. A grant belongs to one capability on one project. The same model, source, screen or underlying command may serve several capabilities.

The matrix specifies the policy targets. The [generated registry](operator-registry.md) lists the controls exposed for each action. Some checks, including evidence uniqueness, supported file types and the requirement to review changes visible on a live client link, are enforced by the application. Select pages and extraction method in the contract wizard. The operator prepares private drafts from the selected PDF and can direct the owner to review a pending import.

## Assistant calculations

With the [unified screen](deployment.md#assistente-unificado) enabled, each of the 18 `assistant.<operation>.read` grants controls one Pi calculation. All start disabled. The existing `assistant.read` only exposes its previous information. It cannot authorize calculations. Granting a calculation does not grant its underlying records.

For example, enable `assistant.due.read` and `tasks.read` for deadlines on tasks. Add `bills.read` to include accounts. The [registry](operator-registry.md) lists each section and its prerequisites. A scheduled run needs scheduled permission on each contributing read, including the source. Owner calculations in the browser remain available independently.

## What the owner sees

Open **Integrações → Permissões por ação**. Keep the project name visible. Group rows by the 18 owner screens, support search and filters for effective mode, pending reviews and recently used permissions. Show the same operation once even when several screens use it. Link contextual shortcuts back to that row.

An example configuration for one project follows. These are choices a user could save after opt-in.

| Ação | Modo efetivo | Condições | Última decisão |
| --- | --- | --- | --- |
| Consultar pedidos | Permitido | Materiais desta obra | Consulta permitida |
| Registrar entrega parcial | Automático com condições | Fornecedor identificado, pedido único, dentro do saldo | 20 de 50 sacos registrados |
| Registrar entrega total | Pedir aprovação | Sempre revisar | Aguardando aprovação |
| Registrar despesa | Automático com condições | Com comprovante, menos de R$ 500,00 | R$ 500,00 enviado para revisão |
| Conciliar saída do Saldo | Desativado | Nenhuma ação permitida | Desativado pelo responsável |
| Importar contrato como rascunho | Automático com condições | PDF autorizado, somente rascunho privado | Rascunho criado |
| Aplicar contrato ao planejamento | Pedir aprovação | Conferir etapas, valores e datas | Aguardando aprovação |
| Aprovar contrato | Somente pessoa | Decisão reservada ao responsável | — |

### Controls for every capability

| Registry classification | Choices in the UI | Initial behavior |
| --- | --- | --- |
| Read | **Desativado** or **Permitido**, with scope and source limits | Off until granted |
| Review | **Desativado** or **Pedir aprovação** | Off until granted, then approval on each change |
| Conditional auto | **Desativado**, **Pedir aprovação** or **Automático com condições** | Off until granted, then approval until individually switched to automatic |
| Human | **Somente pessoa**, with reason and link to the relevant owner or client workflow | Locked |
| Internal | List separately under **Funcionamento do sistema** with purpose and status | No model grant |

- Give **every** query, draft and business action its own stable permission key, including the read and review operations outside the automatic matrix. Split shared handlers by intent, including create versus edit, partial versus full receipt, increase versus decrease and draft versus apply. Never infer permissions from a module switch. Disabling a model capability leaves the regular UI available.
- **Configurar** opens the selected row. Show the action, consequences, prerequisite reads, immutable checks, permitted sources and filters, manual or scheduled triggers, time window, expiry and optional daily limits. Show only applicable typed controls, with BRL, units and dates localized. No free-form policy code. Missing prerequisites link to their own rows and remain unchanged.
- Show configured and effective modes together whenever they differ. Explain blocks such as **Automação pausada**, **Acesso ao Saldo desativado** or **Limite diário atingido**. **Simular** tests the proposed rule against a selected example using the same server evaluator without sending data, charging a provider or writing records. Show each check and the resulting action, review or refusal.
- **Salvar** shows the exact change and its scope before enabling automatic execution. Confirm the selected capability only. Show **Histórico**, **Pausar** and **Voltar a pedir aprovação** per row. Keep project and global pause controls. Resuming never upgrades a row or replays old work. Use labels alongside color, full keyboard navigation and stacked rows at 360 px.
- Do not copy grants into a new project. Preserve existing investigation settings during migration without granting any new writes. New and unknown keys start disabled. An account change, disconnected source or broader policy definition requires fresh consent before affected automatic work can resume.

## Conditional autonomy matrix

Each row below is separately configurable. These permission keys are independent of command names. **All rows default to approval once enabled.** The server enforces the evidence and effect requirements below. Owners can narrow scopes and choose limits. The suggested expense threshold is an editable starting value. A missing required limit never means unlimited.

| Proposed key | Automatic action | Required evidence and boundary | Owner can configure |
| --- | --- | --- | --- |
| `supplier.create` | Register supplier | Trusted source identifies one new supplier. No duplicate, contact binding or existing record edit. | Sources, daily count |
| `material.create` | Register planned material | Explicit name, unit, quantity and estimated cost. No duplicate lot, order or purchase. | Units, phases, maximum estimated value |
| `worker.create` | Register professional | Unique identity, documented role, basis, rate, quantity and due date. No hiring commitment or account binding. | Roles, allowed rate per basis, maximum estimate |
| `quote.record` | Record supplier quotation | Identified supplier and material, one unanswered request, matching unit, explicit price and valid delivery date. Revisions and orders require review. | Suppliers, materials, maximum quoted total |
| `delivery.full` | Record full receipt | Verified supplier, one open order, explicit delivery date, matching unit and quantity equal to the remainder. | Suppliers, materials, quantity and recognized cost limits |
| `delivery.partial` | Record partial receipt | Same checks as full receipt, with a positive quantity strictly below the remainder. Recheck remaining stock commitment at commit. | Suppliers, materials, quantity and recognized cost limits |
| `work.day` | Log worked days | Identified professional on a daily rate, explicit past or current date, no duplicate, valid quantity up to one day and unchanged agreed rate. | Workers, maximum days per entry and daily cost |
| `issue.create` | Register construction issue | Clear, dated report attributable to this job. No duplicate, resolution, acceptance or external publication. | Sources, daily count |
| `warranty.create` | Register private warranty | Selected proof identifies item, provider and valid expiry. Check any reminder date. No publication. | File categories, providers, reminder window |
| `expense.create` | Register expense | Evidence identifies this project's supplier, amount, date and due terms. Check existing bills and resource costs. Require positive amount **below** the configured threshold. No settlement. | Exclusive per-expense threshold, suggested R$ 500,00, daily total, suppliers and evidence types |
| `reconcile.out` | Reconcile one posted outgoing movement | Verified Saldo source, unique exact outgoing match under the reconciliation rules below. | Accounts, payees, amount and daily total limits |
| `reconcile.in` | Reconcile one posted incoming movement | Verified Saldo source, unique exact incoming match under the same rules. | Accounts, payers, amount and daily total limits |
| `file.archive` | File a private attachment | Authorized source, unambiguous project and category, allowed file type and unique content digest. No publishing or external processing. | Sources, categories, file size and daily count |
| `invoice.link` | Associate invoice with an expense | One unlinked invoice, exact supplier and value, exactly one eligible existing obligation. No new bill or payment. | Suppliers, evidence types, amount limit |
| `plan.draft` | Import a construction plan into a private draft | Authorized plan source, cited phases and dates. Flag unresolved terms. No live calendar or budget changes. | Sources, page and row limits |
| `contract.draft` | Import a signed contract into a private draft | Authorized PDF and page scope. Cite extracted fields, keep uncertain terms unresolved and preserve the original. No application, acceptance or installments. | Selected documents, pages, extraction method and usage limit |
| `amendment.draft` | Create draft contract amendment | One identified baseline and supported, evidenced scope, price and time deltas. No superseding, publishing, approval or live contract change. | Sources, price and duration limits |
| `task.create` | Create a construction task | One existing phase, explicit task and valid dates within it, no duplicate, zero progress and no inferred dependencies. | Phases, duration, daily count |
| `task.update` | Update an existing task | Unique, unstarted task and evidence for the changed fields. Restrict to name and dates inside its phase. No reassignment, new dependencies, progress changes or delay through this route. | Allowed fields, phases and maximum date shift |
| `task.delay` | Record an evidenced delay | Identified open task, dated evidence of a later finish and simulated schedule. Escalate a displaced successor, contract deadline breach or resource conflict. | Sources, phases and maximum delay in days |
| `task.progress.increase` | Increase task progress | Explicit percentage for one unblocked task. No conflicting correction, decrease or inferred phase completion. | Allowed reporters, maximum percentage-point increase, allow completion |
| `diary.private` | Create a private diary entry | Evidence for the day and recorded facts. Text only, unpublished and free of private document contents. | Sources, days to look back, daily count |
| `followup.create` | Create a private follow-up | One supported, unresolved action. Check for a prior open item. No message or commitment to another person. | Sources, categories, daily count |
| `reminder.create` | Create a private reminder | Identified subject and explicit or deterministically derived due date. No external notification. | Sources, lead time, daily count |

### Financial and document boundaries

- Store limits in centavos. With the suggested exclusive threshold, R$ 499,99 may qualify, while R$ 500,00 requires approval. Aggregate lines belonging to the same obligation before comparing. Two R$ 300,00 lines from one invoice must go to review. Check the daily total atomically across concurrent runs in the project's time zone. Do not count a retry twice.
- For reconciliation, bind the original settled Saldo ID, account, direction, date, counterparty and amount. Require a single eligible obligation with exactly that open balance and a verified counterparty match. Check for prior postings across the workspace, potential reversals, overlapping manual entries and competing project matches. A pasted statement, WhatsApp claim, split, partial amount or ambiguous match cannot trigger automatic posting. Keep the original source authoritative.
- Reuse [reconciliation](../src/finance/reconcile.ts) and record the ledger effect and decision in the same transaction. An automatic reconciliation may record the payment represented by that bank movement exactly once. It grants no standalone payment, reversal, transfer, generic inbox confirmation or authority to move money. Never create a matching expense and use it as independent evidence to reconcile the same event.
- Filing, reading, external processing, drafting, applying and accepting a contract are independent permissions or human decisions. Automatic draft preparation never creates live phases or budget lines, even if individual task creation is allowed. A PDF cannot grant consent. Preserve review for applying the plan, and human control over acceptance and release.

## Decision and enforcement

1. An authenticated owner edits one rule at a time. The proposed `GET /api/agent/permissions` returns project-scoped definitions, settings, effective decisions and reasons. `PUT /api/agent/permissions/:key` accepts the project, expected policy version, mode and typed conditions. Reject stale edits with a conflict, unsupported fields, unknown keys, invalid limits and attempts to exceed the allowed mode. A separate read-only simulation endpoint accepts the candidate rule and authorized example. None are model tools.
2. Store a versioned rule per project and capability. Bind grants to the owner-authorized scope and source identities. Intersect server policy, workspace restrictions, project settings, trigger and source consent. Verify at tool selection, evidence access, preview and commit. A disabled or unauthorized capability is blocked. A missing source grant cannot be bypassed by requesting review.
3. For a permitted action, evaluate fresh evidence, numeric limits, affected records and every side effect in application code. Model confidence alone never satisfies a condition. Include normal effects such as stock and recognized cost on delivery, calculated wages on a day log and ledger posting on reconciliation in the preview and limits. Any additional operation needs its own grant.
4. A valid proposal outside an automatic threshold, with ambiguous evidence or with a change visible through a live client link goes to **Caixa de entrada → Revisar** with the reason. Missing facts require correction before approval. Invalid operations, stale state, revoked access, paused work and exhausted hard budgets stop execution. Human-only actions stay in their existing workflows. No silent partial execution of mixed batches.
5. Bind every run and preview to the policy version. Recheck under the write transaction, reserve usage and record the receipt once. A policy change invalidates affected queued and in-flight work before it can commit. Never execute an old review item merely because a permission was broadened. Keep decisions visible under **Histórico** with the action, source references, rule version, checked values, reason, resulting IDs and actor. Omit credentials, raw messages and document contents.

## Acceptance checks

- Generate allow, review and deny tests for every eligible row. Check the adjacent unsupported variant, including supplier edits, quotation revisions, material returns, progress decreases and published warranties. Assert that no alternate handler can bypass a rule.
- In Playwright, change only partial deliveries to automatic. Reload, restart and switch projects. Full deliveries still require approval, another project is unaffected and disabling the source blocks the action. Verify keyboard operation, mobile layout, localized values and an accessible reason for every locked choice.
- Simulate and execute the same examples. Verify identical decisions and zero simulation writes or provider calls. Race two rule editors and two expense imports near the daily limit. Revoke permission after preview and before commit. Verify audit, cancellation, replay and restore behavior.
- Cover the exact BRL boundary, split invoice, ambiguous Saldo match, existing manual payment, reversed movement, repeated bank ID, wrong supplier, over-delivery, changed order balance, duplicate time log, task cascade and portal exposure. Verify a contract draft leaves the live plan, budget, ledger and guest report unchanged.
- Generate a coverage report comparing the registry, permission UI, tool adapters and policy tests. Missing, duplicate or bundled controls for independently configurable actions fail CI. Confirm newly introduced capabilities remain disabled for existing projects.
