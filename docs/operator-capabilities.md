# Canteiro operator capability inventory

[Operator plan](operator-agent.md) · Baseline `b83fb7d` · Proposed exposure, pending implementation

This is the starting checklist for the application registry. It covers the 18 [owner pages](../src/ui/Owner.tsx), 61 named commands reachable through [applyOwner](../src/domain/workspace.ts), and operations that bypass that dispatcher. A page can have several permission levels. Existing command names identify the business behavior to preserve. They are never arguments to a general model tool.

- **Read** allows a scoped query after a grant. A document or message needs its own source grant.
- **Review** lets the model prepare a change. The server requires the owner's approval of the exact preview.
- **Optional auto** starts at Review. Later, a separate, narrow grant can allow automatic execution if the server verifies all conditions.
- **Human** keeps the final action in the authenticated UI. The agent can explain how to complete it. The client alone can act as the client.
- **Internal** belongs to the application or scheduler. No model tool is registered.

## Owner screens

| Page | Business behavior and proposed access | Representative acceptance case |
| --- | --- | --- |
| `portfolio` · Minhas obras | Read explicitly selected summaries. Review `project.new` and `project.edit` including dates and status. Require separate workspace permission to create. | Show duplicate candidates, pending quote withdrawal, link revocation and contact changes before changing client. |
| `summary` · Visão geral | Read current progress, alerts, commitments, cash and deadlines. Link to the underlying operation for edits. | Numbers equal the dashboard for the same reference day. No neighboring project details. |
| `plan` · Plano da obra | Read hierarchy, assignments and progress. Review `plan.room.save`, `plan.phase.save`, `plan.service.save`, `plan.task.save`. Optional auto for a bounded `plan.task.progress` increase. | Reject a cycle and an attempt to bypass the progress policy through task editing. |
| `schedule` · Cronograma | Read timeline and blockers. Simulate and review `plan.task.delay` and changes to phase or task dates. | Moving a predecessor shows all displaced tasks, slack and any impact on the client view. |
| `team` · Equipe | Read authorized availability, rates and logs. Review `plan.worker.save` and `plan.worker.log`. Advances use the financial flow. | Detect overlapping assignments without disclosing unrelated clients. Prevent duplicate daily logs. |
| `materials` · Materiais | Read stock, suppliers, quotes and open orders. Review `plan.supplier.save`, `plan.material.save`, `plan.quote.request`, `plan.quote.answer`, `plan.order.create`, `plan.order.reschedule` and `plan.material.move`. | A partial receipt updates stock and recognized cost once. Distinguish consumption and returns. Recording an order sends nothing. |
| `budget` · Orçamento | Read phase totals and versions. Review `finance.line.add`, `finance.line.edit`, `finance.line.remove`, `finance.import` and preparation of `finance.propose`. Human release, `finance.approve` and `finance.reject`. | Preserve approved lines and disclose replacement of a pending version. Separate client price, internal cost and reimbursement. |
| `finance` · Financeiro | Read scoped accounts, forecasts and movements. Review `finance.bill.add`, `finance.bill.incurred`, `finance.bill.cancel`, `finance.invoice.link`, `finance.milestone`, `finance.milestone.cancel`, `finance.payment`, `finance.reconcile`, `finance.reverse`, `finance.transfer` and `automation.move`. | Require explicit access to both projects for a reassignment. Preserve bank identity and check duplicates, splits, reversals and balances. No bank transfer. |
| `changes` · Alterações | Read versions. Review `finance.change.add` and `finance.change.edit`. Human `finance.change.publish` and `finance.change.decide`. | An addendum stays in draft and leaves the total and deadline intact until a valid decision. |
| `diary` · Diário de obra | Read entries. Optional auto for a private text-only `site.note`. Review `site.publish` including removal from view and affected attachments. | A private note cannot set a publication flag, include a private contract or leak via the portal. |
| `handover` · Entrega e garantias | Read open issues and warranty deadlines. Review `site.issue`, `site.resolve` and `site.warranty`. Human `site.handover`. | Show incomplete tasks and unresolved issues. A published warranty requires an explicit visibility review. |
| `inbox` · Caixa de entrada | Read scoped candidates and decisions. Review `ai.import`, `ai.triage`, `ai.reclassify`, `ai.finish`, `automation.dismiss` and `automation.skip`. Human `ai.confirm` and `ai.reject` for reviewed suggestions. Optional auto for a new private follow-up via a dedicated application operation. | Recheck the original evidence. A nested suggestion cannot grant permission to post a payment. |
| `assistant` · Assistente | Read answers with evidence, comparisons, cost, scope and delay previews subject to scope. Review `ai.plan` and the new contract import. | Keep estimates distinct from signed terms. Require a separate grant for cross-project comparisons. |
| `reports` · Área do cliente | Read the exact portal projection and prepare a weekly update. Human link issue, renewal and revocation, and any client decision. | Model sees neither a bearer token nor the client's decision controls. Compare a real guest session with preview. |
| `history` · Histórico | Read selected project events, financial history, decision evidence and applied run receipts with sensitive fields removed. | Explain who approved an import and open its records even after the temporary run expires. |
| `documents` · Arquivos | Human local upload. Read selected file metadata and authorized content. Review filing, classification, evidence links and document-derived proposals. | Re-uploading identical bytes under another name returns the prior result. A neighboring file ID is denied. |
| `connections` · Integrações | Read sanitized status. Human `connection.bind`, `connection.remove`, `connection.account`, `automation.rules`, `automation.reset`, pairing, sync permissions, model selection, credentials and agent grants. | Changing a source invalidates outstanding grants. No secret, QR code or directory dump reaches the model. |
| `settings` · Configurações | Read allowed company labels and non-sensitive defaults. Human `workspace.edit`, `automation.defaults`, global pause and administration. | A model request cannot edit opening cash, change retention or lift a pause. |

## Other entry points

| Surface | Boundary and test |
| --- | --- |
| [Server](../src/server/app.ts) | Human session and logout, workspace loading, file upload, sharing and guest APIs. Never expose raw workspace, command, token, file-download or session endpoints to Pi. Compare side effects through both adapters. |
| [Intelligence](../src/intelligence/routes.ts) and [insights](../src/intelligence/insightRoutes.ts) | Expose scoped results of approved reads, transcription, questions and analysis. A second provider call needs authorized data and budget. Prevent recursive agent runs. |
| [Collection and attachments](../src/automation/routes.ts) | Internal collection, expiry, extraction and deduplication. Agent gets bounded evidence references. Review permanent filing. Human account setup and unrestricted directory browsing. |
| [Run management](../src/agent/routes.ts) | Human settings, start, cancel, review and retry. Internal scheduler, budget accounting and expiry. An agent cannot enable itself, approve another run or spawn a job. |
| [Client projection](../src/domain/portal.ts) | Treat changes to the live projection as visible even when no publish command appears. Check file access separately. Keep credentials and private evidence out of all projections. |

## How to keep this inventory accurate

In the first implementation PR, replace this hand-maintained command list with a generated report backed by typed definitions. Give each row a stable operation ID, page or service, query or command handler, effect set, exposure, scope, policy test, UI test and agent test or reason for exclusion. Keep a reviewed list of dynamic route families, background work and purely visual controls. Filters and opening dialogs need no tool. A business calculation behind a filter may need a query.

Check both directions in CI. Every UI business operation and route must have a classification. Every model tool must map to a registered operation and bounded result. Require explicit review for a classification change. Count implemented allowed operations with passing equivalence tests separately from human-only and internal operations. Report missing coverage by page. A classified operation alone does not count as implemented.
