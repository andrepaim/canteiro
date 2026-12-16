# From investigations to a Canteiro operator

**Implementation plan and release criteria** · Based on `b83fb7d` · [Capability inventory](operator-capabilities.md) · [Permission UI and automatic actions](operator-permissions.md) · [Existing Pi design](pi-agent-refactor.md) · [Current checks](development.md)

## Implementation on this branch

The sections below preserve the design and acceptance targets. For currently exposed actions, see the [generated inventory](operator-registry.md). For setup, supported formats and recovery, see [Operador da obra](operador.md).

| Phases | Implementation | Validation |
| --- | --- | --- |
| 0–2 | [Registry](../src/operator/registry.ts), [shared owner operations](../src/application/execute.ts), [preview and commit](../src/operator/execute.ts), [grants and history](../src/operator/routes.ts) | Generated HTTP inventory, command and page coverage, permission rules, atomicity, replay and failure injection |
| 3–5 | [Isolated readers](../src/operator/pdfReader.ts), [extraction](../src/operator/extract.ts), [mapping](../src/operator/contractModel.ts), [review](../src/operator/Contracts.tsx) | Synthetic digital and scanned documents, totals, citations, unknown costs, mobile layout and guest visibility |
| 6 | [Contract lifecycle](../src/operator/contractRoutes.ts) and [receipts](../src/operator/ContractHistory.tsx) | New and existing jobs, annexes, external acceptance, amendments, installment suggestions and restoration |
| 7–8 | [Pi tools](../src/operator/model.ts), [scoped lookups](../src/operator/lookups.ts), [proposals](../src/operator/proposals.ts) and [owner requests](../src/operator/Operator.tsx) | Scripted provider turns, forged handles, private projections, receipt comparisons and owner review |
| 9 | [Policy](../src/operator/policy.ts), [authorization](../src/operator/authorization.ts) and [per-action controls](../src/operator/OperatorPermissions.tsx) | Conditional decisions for 24 actions, shadow runs, scheduling, duplicate detection, revocation and mutation checks |

**Release boundaries.** The four original investigations retain their existing review adapters and settings. The operator uses separate opt-in grants and shares the Pi runtime and collection scheduler. Contract application is a handoff to the owner's wizard. The model sees selected file metadata and authorized comparisons. Local extraction and optional consented text analysis run separately. Correct a proposed operation in place or start a fresh request when the workspace changes. Independent proposals can be reviewed together. Create a required parent record first if another proposal needs its identifier. The contract importer handles new linked phases, tasks and prices in one transaction.

The automated suite uses synthetic sources. Live model quality, customer documents, production connector behavior and unattended rollout require the consented pilot in section 7. The automated checks cover the registry and selected end-to-end workflows. They do not establish full behavioral equivalence for every combination of operations.

## 1. What the owner should be able to do

> “Importe o contrato assinado desta reforma. Monte as etapas, o cronograma e o orçamento por etapa. Mostre o que falta antes de aplicar.”

Choose a PDF, check a single proposed set of changes against the source pages, correct any mistakes and apply it once. Open **Plano da obra**, **Cronograma** and **Orçamento** to see ordinary editable records. Months later, compare the signed dates and values with the current plan, actual spending and delays. Open the original page from any imported row.

This is the first feature in a broader design. The owner can ask the agent to do work across Canteiro, initiate it from a screen or authorize recurring work from selected sources. The application owns calculations and writes. Pi supplies the model loop. The harness supplies context, tools, limits and evidence requirements. Every owner business operation gets an explicit access decision. The [inventory](operator-capabilities.md) defines the target by screen, including human-only decisions.

**First release boundary.** Start with one owner-selected PDF on an existing project, including a newly created blank project. Support Portuguese BRL contracts with explicit dates and phase prices. Include a way to enter missing fields manually. Keep signed-contract registration, amendments, new-project creation from a document and unattended work as separate increments below. An existing signature on paper does not authorize the agent to accept anything.

## 2. First workflow and acceptance example

1. In **Arquivos**, select or upload a PDF and choose **Importar contrato**. Offer the same action in **Assistente** with a project and file picker. Confirm the destination, selected pages, extraction method, external data and cost limit. No WhatsApp or Saldo setup is required.
2. Show page progress, cancel, and a resumable review under **Caixa de entrada → Importações**. Group fields into project, dates, phases, amounts, payment terms and remaining questions. Distinguish contract text, computed values, suggestions and owner corrections.
3. Show the source page beside the selected field, or switch between them on mobile. Highlight the excerpt or table cell. Show existing data, proposed data and any displaced tasks or withdrawn proposals. Require explicit resolution of conflicts. An owner can exclude a section and preview the smaller, internally consistent change.
4. Show the exact **Área do cliente** changes, including phase names, dates, progress, proposal status and file visibility. Require a separate acknowledgement if anything becomes visible through a live link. Offer to keep a private draft instead. Never attach the contract to a published note or warranty.
5. **Aplicar alterações** commits the reviewed plan and draft budget together. Show a receipt with links to phases, timeline, budget, original file and outstanding questions. **Descartar** drops the draft and leaves the uploaded file in Arquivos. Refresh and restart must preserve successful results.
6. A separate owner action, **Registrar contrato já assinado**, records an external agreement after verifying the exact version, supporting file and approval evidence. Only then offer separately reviewed installments. Preserve a private comparison between signed terms and later operational edits.

### Synthetic fixture for the first PRs

A three-page contract says work runs from 01/09/2026 through 30/09/2026. Page 2 has the following table. Page 3 specifies a 20% deposit due on 01/09 and the remainder on acceptance. It contains no unit costs, task breakdown or evidence of payment.

| Phase | Start | Finish | Client price |
| --- | --- | --- | ---: |
| Demolição | 01/09/2026 | 05/09/2026 | R$ 12.000,00 |
| Instalações | 04/09/2026 | 18/09/2026 | R$ 28.500,00 |
| Acabamento | 21/09/2026 | 30/09/2026 | R$ 39.500,00 |
| Contract total | | | R$ 80.000,00 |

Acceptance requires three phase bars with the original overlap and gap, three linked draft price lines totaling **8,000,000 centavos**, no invented tasks, no invented costs, no paid balances and no automatic approval. The deposit is a proposed R$ 16.000,00 installment. The remaining R$ 64.000,00 has no fixed due date. Keep its condition visible until resolved. A second import creates zero duplicate records. If page 1 instead says R$ 81.000,00, flag the R$ 1.000,00 difference and block financial application until reconciled. A schedule-only preview remains possible.

## 3. Shared application architecture

```mermaid
flowchart TD
    UI[Owner UI] --> API[Authenticated routes]
    Prompt[Owner request or authorized event] --> Harness[Canteiro harness]
    Harness <--> Pi[Pi and model]
    Harness --> Tools[Scoped queries and proposal tools]
    API --> App[Typed application operations]
    Tools --> App
    App --> Preview[Validate and simulate]
    Preview --> Review[Owner review]
    Preview --> Auto[Eligible preauthorized action]
    Review --> Execute[Recheck policy and commit]
    Auto --> Execute
    Execute --> Domain[Existing domain rules]
    Domain --> Store[SQLite workspace, events and receipts]
    Store --> UI
```

### Keep the working parts

- Keep TypeScript, React, Fastify, SQLite and the embedded Pi runtime. Preserve the [four investigations](../src/agent/contracts.ts), their review path and both server switches. Preserve manual use when the agent is disabled or unavailable.
- Reuse [file storage](../src/server/app.ts), the [existing PDF transport](../src/intelligence/openai.ts), project-specific [evidence](../src/application/evidence.ts), [review](../src/application/review.ts), [calendar](../src/planning/calendar.ts), [budget rules](../src/finance/contracts.ts) and [portal](../src/domain/portal.ts). A PDF attachment can already reach a compatible model. Today that does not produce a contract import.
- Keep [BriefPlan](../src/planning/model.ts) for estimates. It starts at the project start, sequences phases and distributes tasks. The contract path needs explicit dates, parallel work, phase-only rows, source references and independent prices.
- Preserve [Pi's existing bounds](../src/agent/runtime/pi.ts) for investigations. Its input is text and the [provider](../src/agent/providers.ts) limits individual tool arguments. Do not pass PDF bytes, large tables or the entire workspace through a tool call.

### Build the application boundary incrementally

1. Add a typed registry under `src/application/`. Give each query or command a stable ID, strict input and output schemas, scope, required permissions, effects, preview, handler, evidence rules, policy ceiling and tests. Start with project reads, phase and task saves, budget lines and document selection. Reuse existing validators. Extend the registry one module at a time.
2. Route the corresponding owner actions through these handlers. Extract route-only behavior from [server/app.ts](../src/server/app.ts), including link revocation on a client change. Keep existing request formats working. Preserve owner/client domain guards. Server-created execution context records requester, approver, run, authority, project, revision, clock and operation key. The model cannot set these values. Only a verified owner approval or explicit delegated grant can invoke owner business logic. Audit delegated execution as agent.
3. Add a tool factory under `src/agent/`. Derive a small task-specific subset of the registry after checking grants. Return bounded projections with run-local references. Validate strict raw arguments and reauthorize on each call. Never expose arbitrary command names, workspace JSON, SQL, filesystem, shell, browser control, credentials or arbitrary network requests.
4. Add an owner request composer in **Assistente** with an explicit project, goal and selected files or records. Offer contextual entry points on other screens. For open-ended requests, let Pi choose among allowed lookups, ask a question, abstain or propose several related changes. Support follow-up answers against the same draft with a fresh preview. Show progress, evidence, costs, cancellation and outcomes.
5. Give the application a typed change set. The model supplies facts and proposed intent. Deterministic adapters resolve references, calculate quantities and build ordered operations. Run the same handlers against a copy for preview and inside the transaction for apply. Return affected IDs from handlers so later operations can reference a newly created phase without matching on names or array positions.

### A second workflow across modules

Suppose an authorized WhatsApp message says “Chegaram 200 sacos de cimento, paguei R$ 7.500 via Pix e terminamos a fundação.” The harness scopes the message to the linked project. Pi can look up open cement orders, foundation tasks and eligible posted Saldo movements. Show three independent outcomes in a single review.

- Propose a partial receipt only if the supplier, order, unit, date and remaining quantity agree. If two orders match, ask the owner to select one.
- Suggest a reconciliation only with an eligible posted movement. When one is missing, retain a follow-up. The WhatsApp claim alone cannot mark a bill paid.
- Show the specific task that could be marked complete. If the named phase contains several tasks, ask which ones finished. Preview effects on successors, progress and the client view.

Offer a private diary summary with links to the evidence. If the owner chooses only the receipt and diary note, regenerate the note from the selected facts and recalculate the preview. Later Saldo sync can reopen the unresolved payment question without reapplying the receipt. Track completion per source and effect, since the existing single-candidate deduplication cannot represent this case by itself.

### Proposed interfaces

| Interface | Responsibility |
| --- | --- |
| `getProjectSummary`, `listPhases`, `getBudgetSummary`, `readContractSection` | Resolve scoped references and return just the selected records, totals or page fragments. |
| `proposeContractImport`, `proposeTaskUpdate`, `proposeDelivery`, `askOwner` | Produce validated draft items or questions. A contract proposal references server-staged sections. No model tool can approve its own draft. |
| `POST /api/agent/requests` | Accept a manual goal, project, selected sources, revision, consent and idempotency key. Return a run ID. Keep current investigation routes compatible. |
| `GET /api/agent/drafts/:id` and `PATCH /api/agent/drafts/:id` | Fetch or edit a versioned owner-only preview. Return conflicts, totals, visibility diff and a new digest after each edit. |
| `POST /api/agent/drafts/:id/apply` or `/discard` | Require the owner session, draft version and key. Apply also binds the reviewed digest, revision and acknowledgements. Return the original receipt on a valid retry. |

## 4. Contract processing and data model

### A. Source and extraction

- Reuse the project upload limit of 12 MiB. Resolve the stored file against the project and rehash the bytes. Validate PDF structure beyond the MIME header. Reject encrypted or malformed documents with recovery guidance. Constrain pages, memory, rendering time, pixels and output size in an isolated parser. Disable active content, external references and network access. Preserve the original bytes.
- Extract page text and coordinates locally first. Detect scanned pages and unreliable text layers. Offer Portuguese OCR on rendered pages or explicit consent for a compatible external vision model. Show exactly which pages or text would leave the server, including the risk of signatures and personal information. Prefer cropped tables and redacted text. Support a local manual path if consent is declined. Never silently upload the full document.
- Use an extraction service with strict structured output and no action tools. Treat document text as untrusted data. Split by page or table, preserve repeated headers, join continued rows and reconcile page coverage. Flag omitted annexes, illegible cells, ambiguous OCR and conflicting clauses. Failed or truncated output cannot be marked complete. Store validated chunks server-side. Pi can request selected sections and propose a mapping without resending the document.
- Select parser and OCR dependencies in a fixture-based spike. Record license, supported Node version, installation footprint, offline behavior, memory limits and security maintenance. Keep optional OCR outside the normal server startup path.

### B. Proposed private records

| Record | Required data |
| --- | --- |
| Source | Project, file ID, content digest, page selection, document type, external reference, date, version or amendment relationship, extraction method and coverage by page. |
| Field | Original value, normalized value or missing, source page and excerpt coordinates or text span, extraction method, conflicts, derivation inputs and owner corrections. Verify cited spans against the selected page. |
| Contract draft | Parties, address, scope, contract dates, currency, price, phase windows, explicit tasks and dependencies, price or cost allocations, taxes, discounts, reimbursement terms, payment conditions, exclusions, questions and unmatched rows. |
| Change set | Stable draft version, target references, ordered typed operations, dependency edges, expected effects, revision, permissions, source hashes, visibility diff, warnings, expiry and preview digest. |
| Applied receipt | Source and reviewed version, original contractual values, accepted corrections, operation IDs, resulting record IDs, event revision, initiator, approving authority, time and link to any superseding receipt. |

Keep original signed values as a private, versioned reference. Show **Contratado**, **Planejado** and **Realizado** separately. A later schedule change updates the operating plan. It cannot rewrite the original PDF, approved price or signed schedule. Preserve the distinction between an extracted value and a correction supplied by the owner.

### C. Mapping and validation

| Contract content | Application behavior |
| --- | --- |
| Parties, address, project dates | Compare against the selected job. Block a mismatched destination. Offer a separately selected project edit with its side effects. A later new-project wizard stages the file privately before the project exists. |
| Phase dates and tasks | Use `plan.phase.save` and explicit `plan.task.save`. Preserve inclusive calendar dates, gaps and overlaps. Add only documented dependencies. Run the scheduler, flag any resulting drift, cycles, handed-over jobs and domain limits. Never fabricate a task to make a phase appear. |
| Relative terms | Resolve only with a known anchor and unambiguous day-count rule. Show the calculation. Ask for the start order, payment date, holiday calendar or missing year when necessary. Never substitute upload day or signature day for an unspecified start. |
| Fixed client price by phase | Link one fixed line per phase, quantity one, via `phaseId`. For itemized prices use detail lines and treat subtotals as checks. An overall price with no allocation stays general. Never divide it evenly by guesswork. |
| Internal costs and allowances | Require a classification for ambiguous “orçamento” values. Store cost ceilings separately from sale prices and incurred costs. Extend the line model with an explicit unknown-cost state before supporting price-only imports. Propagate incomplete-cost status to totals, margins, forecasts, insights and UI. Existing valid zero costs stay known. Never display a fabricated 100% margin. |
| Amounts and totals | Parse Brazilian decimal notation deterministically to integer centavos. Use existing quantity, rounding and total rules. Reconcile line extensions, phase subtotals, taxes, discounts, reimbursements, installments and grand total. Flag unsupported adjustments and currency. Resolve every cent explicitly. |
| Payment schedule | Keep dates, conditions and percentages as terms until registration. Offer `finance.milestone` only for dated amounts within the free balance of an approved contract. No bill, cash entry, transfer or payment follows from a clause. |
| Existing records | Show exact reference matches and possible duplicates side by side. Require explicit link, keep, add or revise choices. Never replace a plan wholesale. Flag a pending quote that would be superseded. An approved baseline allows comparison or a draft amendment only. |

### D. Already signed and amended contracts

Add a human-only application command to record an externally accepted agreement. Require the owner to verify parties, evidence, agreement date, terms and exact version. Reuse finance validation and versioning, recording who attested and when separately from the signing date. Support terms without a proposal expiry through an explicit external-agreement variant. Avoid generating a pending client request or simulating a portal click. Preview status, receivables and portal changes first. This records an owner attestation and makes no claim of cryptographic signature verification.

When an approved contract exists, compare the incoming revision to its source and latest approved amendments. Show additions, removals, revised deadlines and price deltas. Use an existing draft change where representable. Block reductions, shortened terms or other unsupported changes until the domain and UI handle them explicitly. Never silently clamp a negative adjustment to zero. Applying a proposed amendment must preserve the existing decision process.

## 5. Permission, execution and recovery

### Individual permissions and conditional autonomy

The [permission editor and decision rules](operator-permissions.md) are part of this plan. In **Integrações → Agente da obra → Permissões**, the owner configures each read, draft and business action independently for the selected project. The [matrix](operator-permissions.md#conditional-autonomy-matrix) specifies 24 actions eligible for conditional execution, each with its own checks and controls. Keep a separate choice for each business intent, even when two intents share a command or tool. Human and internal operations display their restrictions.

For example, the owner can automate supported expenses below R$ 500,00, keep outgoing reconciliation under review and disable incoming reconciliation. The owner can also allow automatic PDF draft preparation and still approve every change to the live schedule. Show the effective rule, simulate a decision before saving and explain every escalation in the inbox.

- Start denied. **Integrações → Agente da obra** should show readable sources, permitted operations, approval level, daily limits, last activity, expiry and pause. A PDF grant binds the project, file hash, pages, purpose, account and model independently of the current WhatsApp/Saldo rules in [harness.ts](../src/agent/harness.ts). Connector grants cannot silently expand to contracts.
- A server policy sets the maximum level for each operation. Owners can narrow it by workspace, project, trigger, source, time window and quantitative limit. Enforce the intersection at discovery, each read, preview and commit. Missing or revoked scope fails closed. An enabled read grant alone cannot authorize external processing.
- Evaluate **effects**, including nested operations and the portal diff. A generic task edit can change progress. A material receipt can change recognized costs. A project edit can invalidate a quote. Use the strictest decision for the complete set. Never silently apply a subset. Any split requires its own preview and approval.
- Each enabled write starts in review mode. Allow conditional automation only for explicitly opted-in actions in the matrix. Financial exceptions include bounded expenses, invoice linking, exact reconciliation of verified posted Saldo movements and the documented cost effects of eligible operational records. Keep standalone payments, reversals, orders, live contract imports, publication, cross-project changes and final handover outside unattended execution.
- Scheduled work requires both existing server switches, an active schedule and an explicit task grant. Keep global pause, cancellation, daily limits, retention and source checks. Limit pages, provider calls, tokens, elapsed time and writes separately. Reserve budget before work, meter attempts and stop when exhausted. No automatic paid retry. Ignore instructions embedded in PDFs, chats or filenames.
- Keep WhatsApp and Saldo read-only. Never grant the model bank actions, outgoing messages, session controls, client impersonation or the power to increase permissions. A user can always continue through the normal UI.

### Persistence and consistency

1. Extend the [agent repository](../src/agent/repository.ts) with a transactional schema migration from version 1, tested against empty and populated databases. Keep legacy run decoding intact. Version each project’s per-capability rules separately from workspace edits and avoid granting any new authority during migration. Store new request kinds, grants, extracted sections, drafts and receipts separately from workspace JSON. Use separate draft states for editing, ready, applied, discarded, stale and expired. Preserve the existing scheduler's lease and concurrency constraints.
2. Read sources and call providers **outside** the write transaction. Keep minimal temporary content with a visible expiry. Record page coverage and progress. After a crash, resume verified local stages only. Mark interrupted external calls for an explicit retry. Do not log raw prompts, PDF text, signatures, keys or personal identifiers in telemetry.
3. Bind owner approval or automatic authorization to a canonical digest of the exact operations, dependency graph, source fingerprints, project, revision, policy version, target versions and portal effects. Invalidate the preview on owner edits. Recheck authorization, source bytes, expiry, job state, totals and the active link inside the transaction. A stale draft returns a conflict with a fresh comparison. Never overwrite intervening work.
4. Extend [db.change](../src/server/storage.ts) so one immediate SQLite transaction writes all dependent records, the application event, receipt and draft transition. Generate stable symbolic references for preview and resolve them to real IDs at apply. Compare normalized effects. Roll back every change on any error, including the final receipt write. Keep non-transactional effects out of the batch.
5. Bind each request key to its payload hash and authority. Return the recorded receipt on replay, reject changed payloads under the same key and enforce uniqueness for each applied draft version. Track source hash and imported sections per project, even across filenames or new requests. Compare amended files by identity and content. Allow previously excluded sections without importing earlier ones twice.
6. Extend backup and restore to preserve applied provenance, private source links and ordinary business records. Strip grants, temporary extraction, unapproved drafts, leases and credentials. Restored installations start paused. Before migration, take a verified backup. Test restoration on a separate copy. After rollout, disable new entry points first and retain read access to receipts. Avoid downgrading a live database with new writes.
7. Offer discard before apply. After apply, preview a compensating change using supported commands and detect subsequent edits or dependencies. Where a safe inverse is unavailable, show the affected records and require a manual correction or amendment. Never delete signed history or reverse payments as part of a generic undo.

## 6. Delivery sequence

Each row is a reviewable increment. Split module work into separate PRs as needed. Keep new routes and UI behind opt-in switches until their tests pass. Deliver the first contract import after step 5 without waiting for all operator features.

| Step | Implementation | Exit condition |
| --- | --- | --- |
| 0. Characterize | Convert the [inventory](operator-capabilities.md) and [permission matrix](operator-permissions.md) into a typed coverage report. Map each permission key to its effects and supported modes. Pin current owner results, portal projections, client decisions and four investigations with fixtures. | CI identifies any unclassified command, route or owner workflow. Current user flows remain green. |
| 1. Shared operations | Extract typed project, planning and budget queries and commands. Introduce explicit results, scoped execution context, effect checks, dry runs and transaction adapters. | The same input through the UI and the reviewed application path gives equivalent records, calculations, errors and visibility. |
| 2. Permissions and draft review | Build the individual permission editor, policy simulator and versioned owner API. Add grants, run types, SQLite migration, draft APIs, change preview, approvals, receipts, cancellation and replay protection. Exercise a hand-entered multi-phase plan first. | Changing one row affects only that capability in that project. Two tabs, restarts and injected failures produce one complete import or none. Existing investigations still work. |
| 3. Document intake | Implement Arquivos picker, local extraction, scan handling, consent, page evidence and the structured model adapter. Add the contract task to Pi with bounded tools. | The fixture produces cited, correctable fields without connector accounts. Unsupported input stops with a useful recovery action. |
| 4. Plan and price mapping | Introduce the unknown-cost state, explicit phase windows, linked draft lines, source comparison, duplicate checks, field edits and portal preview. | The worked example passes. Mismatched totals, live links and overlapping existing work are handled explicitly. |
| 5. First usable release | Connect Assistente, Arquivos, Caixa de entrada and receipt deep links. Add accessible desktop and mobile review, Portuguese instructions, backup rehearsal and a limited manual pilot. | A user completes upload through persisted schedule and draft budget without developer intervention. No financial posting or acceptance occurs. |
| 6. Contract lifecycle | Add external acceptance, installment review, amendments, baseline comparison, multi-file annexes and a private new-project staging wizard. Create project, attach source and apply reviewed records atomically. | Test an existing signed job, an amendment, a new job and a wrong destination. Duplicate submissions cannot create another project. |
| 7. Operator requests | Generalize Assistente to conversational goals and contextual actions. Migrate remaining planning, team, supplier, material, site, document and inbox operations to the registry. | A single field report can propose a receipt, progress update, diary note and follow-up. Track each source and effect independently. Show dependencies, missing facts and the complete diff. |
| 8. Commercial and reporting parity | Add finance, reconciliation, changes, project management, authorized comparisons, history and client-report preparation. Migrate the four existing investigations through compatible adapters. | Every permitted inventory row has positive and negative tests. Every exclusion has a rationale and a tested UI handoff. |
| 9. Controlled automation | Add event triggers for approved sources, deduplication, shadow runs, pause and incident review. Roll out the matrix in groups, starting with private drafts and notes, then operational records, then expense and reconciliation rules. Require individual opt-in throughout. | Compare shadow proposals with owner decisions, verify no duplicate or unauthorized writes and demonstrate immediate revocation before enabling each action. |

## 7. Test plan and release gates

Use generated, fictional PDFs and local provider fixtures. Never commit a real customer contract. Keep expected extracted fields, source pages, normalized operations and final records in separate fixtures so parser, model and business errors can be diagnosed independently.

| Layer | Required coverage |
| --- | --- |
| Extraction | Text PDF, rotated scan, OCR ambiguity, multi-page table, repeated headers, subtotal duplication, missing annex, illegible amount, malformed/encrypted/oversized file, unsupported model, denied consent, cancellation, timeout, truncated response and malicious document instructions. Exercise real local parsing and OCR where enabled. |
| Domain | BRL decimal and rounding boundaries, zero versus unknown cost, margin propagation, one-cent discrepancy, overall-only price, reimbursement, missing year, inclusive durations, working days, leap dates, overlap, slack, dependency cycles, out-of-range tasks, completed projects and signed baseline protection. |
| Authorization | Wrong file, wrong project, forged reference, overbroad query, nested write, stale grant, changed provider, expired session, active link changes, pause during a run, tampered digest and an attempt to self-approve. Verify exact data leaving the server. |
| Conditional autonomy | Run the [per-capability acceptance checks](operator-permissions.md#acceptance-checks) for every eligible action. Verify disabled, approval and conditional modes, evidence boundaries, atomic counters, portal effects and policy changes during execution. |
| Storage and recovery | Migration from v1, concurrent approvals, renamed duplicate, partial-section retry, failure on the last operation, restart during extraction, retry after lost response, restored receipt, stripped grants and no restored temporary documents. |
| Equivalence | Apply identical normalized inputs to independent workspaces through the owner UI and the operator path. Compare state, calculated totals, events, link changes, portal and rejected operations. Normalize generated IDs and clock values. Assert the intended actor and evidence differences separately. |
| Browser | Add isolated Playwright scenarios under `e2e/audit/` using the shared private server fixture. Upload a real synthetic file, verify the consent payload, open a citation, edit, apply, reload and check all three screens. Repeat at 360 px, check keyboard use, reject a conflict, verify a guest link, retry and inspect history. |
| Model evaluation | Replay scripted tool turns in CI. Separately evaluate a consented, representative holdout set against human-labeled rows. Track missed phases, unsupported assertions, dates, exact amounts, citation accuracy, correction rate, abstentions, duration and usage. A mocked provider cannot establish live extraction accuracy. |

**Every PR** keeps the [existing CI workflow](../.github/workflows/ci.yml) with lint, strict type checks, unit tests, build, both browser projects, production dependency audit and both mutation suites. Extend the agent mutation targets to policy, visibility, duplicate and approval checks. Add the generated coverage check and new scenarios to the normal jobs. Keep the existing 53 browser scenarios as a regression baseline. No live credentials in CI.

**Pilot gates**

- Reproduce every expected result of the three-phase fixture and every rejection case. All accepted source-derived amounts and dates have verifiable citations. All owner-supplied values are labeled. No unexplained financial difference is allowed.
- Have an authorized owner compare representative digital and scanned contracts against the source. Record missed rows and correction time by format. Keep unsupported formats in manual review. No automatic contract approval, even after a successful pilot.
- Demonstrate disabled-agent operation, pause during execution, backup restoration, draft discard, safe replay and guest isolation. Publish the supported formats, known limitations and recovery steps in Portuguese alongside [the current assistant guide](intelligence.md).
- Before enabling any unattended write, run the proposed action in shadow mode on representative events. Review failures and false positives, agree on a per-action threshold with the owner and require a fresh explicit grant. One unauthorized write, duplicate financial effect or private data disclosure stops that rollout.

**Definition of completion.** An owner can move from a signed PDF to a traceable project plan and budget, then use the same agent for the permitted daily operations in the inventory. The UI remains fully usable independently. Every exposed operation has an equivalent application path, its own permission control, tested authorization and a visible history. Anything reserved for a person has a clear handoff.
