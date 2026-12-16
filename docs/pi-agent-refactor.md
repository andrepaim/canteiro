# Canteiro refactor plan • Application and Pi agent

**Status** — Implementation available behind opt-in switches. This document records the design and release criteria. See the [implemented behavior and checks](development.md#pi-agent) and [Portuguese instructions](automation.md#agente-da-obra). Live account verification and the authorized field pilot remain release gates.

The [operator implementation plan](operator-agent.md) describes a proposed extension to these investigations, starting with signed contract imports. Its [capability inventory](operator-capabilities.md) distinguishes proposed access from current behavior.

The implementation keeps the original owner command names and compatibility exports. Scheduled work has a second server switch. The pilot uses OpenAI through the existing Canteiro account. Pi manages the tool loop. Failed investigations require manual retry to avoid unexpected charges. The inbox retains confirmed follow-ups and decisions across runs. Each investigation starts with fresh, scoped evidence.

**Decision** — Keep one TypeScript repository, one Node server, one React application and one SQLite installation. Give the application sole authority over business state. Embed Pi on the server as the execution engine for a project-specific agent. The contractor can run every routine job operation with the agent disabled.

**First useful outcome** — A contractor opens a settled PIX in *Caixa de entrada*, chooses **Investigar vínculo** and sees either a suggested bill with supporting records or an explanation of what is missing. The contractor can review, correct or reject it. No balance changes until the existing confirmation succeeds.

[Boundaries](#1-boundaries) · [Code moves](#2-where-the-code-goes) · [First investigation](#3-first-investigation) · [Runtime](#4-the-pi-runtime) · [Data and recovery](#5-data-and-recovery) · [Workflow](#6-contractor-workflow) · [Delivery](#7-delivery-sequence) · [Release](#8-release-and-rollback)

## 1. Boundaries

| Component | Owns | Continues to work without |
| --- | --- | --- |
| Canteiro application | Projects, planning, site diary, files, ledger, inbox, approvals, portal, backups and local assistant | Pi, a model account or an internet connection for local operations |
| Source integrations | Explicit pairing, sync, scheduled reads, local audio, private filing, source identity, retention and deduplication | An LLM |
| Existing optional AI functions | Bounded extraction, plan generation, questions and batch triage under their existing controls | The Pi agent |
| Canteiro harness | Which job to investigate, allowed context, tools, policy, budgets, evidence, persistence and review | A particular model vendor |
| Pi runtime | Model turns, tool dispatch, cancellation and lifecycle events within one investigation | Knowledge of renovations, ledger rules or user permissions |

```mermaid
flowchart TD
    W["WhatsApp via wacli"] --> C["Authorized collection"]
    S["Settled Saldo entries"] --> C
    C --> Q["Temporary project evidence"]
    Q --> T["Local rules or existing structured triage"]
    T --> R["Owner review"]
    Q --> H["Canteiro harness"]
    U["Contractor"] --> H
    H <--> P["Pi agent core and approved model adapter"]
    H --> V["Scoped read tools"]
    V --> D["Application queries"]
    H --> G["Validate proposed link and evidence"]
    G --> R
    U --> R
    R --> A["Owner commands and domain checks"]
    U --> A
    A --> B["SQLite workspace and events"]
    B --> D
    B --> L["Published portal projection"]
```

**Operating rules**

- The application chooses when to start a run. Within a run the model can choose the next permitted lookup and when to abstain. Only the application can accept a proposal for review.
- Work out amounts in integer centavos and dates in the existing job time zone. Keep eligibility, stock limits, progress, duplicate detection, allocations, reversals and contract versions in domain code.
- No model access to the general command dispatcher, SQL, shell, filesystem, arbitrary HTTP, live connector commands, credentials, other projects or client links. Keep WhatsApp and Saldo read-only. Sending messages and moving money remain outside the product.
- Start with one agent per investigation. Use the existing server timer and SQLite. Defer separate services, queues on external infrastructure, vector search, multi-agent coordination and autonomous business writes until a measured requirement justifies them.

## 2. Where the code goes

The baseline is [Canteiro 05accb1](https://github.com/andrepaim/canteiro/commit/05accb10874eddbb4016522febfebc9c66ebce10). The following paths describe incremental changes. Preserve public HTTP routes and serialized workspace fields during the migration.

| Starting point | Change | Invariant |
| --- | --- | --- |
| [Server](../src/server/app.ts), [workspace](../src/domain/workspace.ts), [types](../src/domain/types.ts) | Assemble services in the server. Add narrow use cases under `src/application/` for evidence queries, review and confirmation. Keep planning, finance and site modules in place. | Existing owner and client authorization and revision checks still apply. |
| [Inbox](../src/intelligence/model.ts), [schemas](../src/intelligence/schema.ts), [intake](../src/intelligence/intake.ts) | Move provider-independent evidence, suggestions, decisions and local intake to `src/inbox/`. Re-export old names while migrating imports. Preserve `ai.import`, `ai.triage`, `ai.confirm` and `ai.reject` as compatibility names. | Manual imports, edits, history, duplicate handling and local estimates work with every model turned off. |
| [Collection](../src/automation/collect.ts), [timer](../src/automation/routes.ts), [rules](../src/automation/model.ts) | Separate reading and merging from optional analysis. Commit evidence and permitted private files before scheduling model work. Extract one shared eligibility check for existing triage and the agent. | Preserve interval, pause, overlap, gaps, file limits, shared-source checks, retention and the last good queue on failure. |
| [Live intake](../src/intelligence/live.ts), [routes](../src/intelligence/routes.ts) | Register authenticated source and local services independently of agent setup. Keep connector executables and the credentials store behind server adapters. | A missing provider or failed Pi import cannot prevent startup, collection or manual review. |
| [Analysis](../src/intelligence/analyze.ts), [OpenAI](../src/intelligence/openai.ts) | Extract reusable redaction, reference mapping and eligibility checks. Keep the structured single-request path for routine work. | Existing settings never authorize extra Pi requests implicitly. |
| [Storage](../src/server/storage.ts), [backup](../src/server/backup.ts), [portal](../src/domain/portal.ts) | Add private run storage, provenance and expiry. Preserve the existing allowlist for the client projection. | A run cannot change the published report or expose investigation records. |

### Proposed server modules

```text
src/application/
  evidence.ts       project-scoped read models and eligible records
  review.ts         materialize a verified candidate for owner review
src/agent/
  contracts.ts      run request, evidence handles and outcome schemas
  policy.ts         grants, source eligibility, redaction and quotas
  harness.ts        open snapshot, run, validate, expire or stage
  tools.ts          typed adapters over application queries
  runtime/pi.ts     Pi imports, lifecycle hooks and event translation
  providers.ts      approved model transport and capability checks
  jobs.ts           dispatch, timeouts, cancellation and recovery
  repository.ts     private SQLite run and draft records
  routes.ts         authenticated owner endpoints
  prompts/          versioned PT-BR task instructions
```

Keep Pi types inside the runtime adapter. Expose scoped application queries to Pi tools. Reserve the review interface for the authenticated server and keep it outside the tool registry. Neither domain modules nor browser bundles import the agent. Load the runtime lazily after configuration and consent checks. Add a CI import check for these boundaries and test the browser build for provider SDKs and credentials.

## 3. First investigation

Use fictional data throughout development. A client writes *“Paguei o sinal da cozinha”*. Saldo shows a settled R$ 2.600,00 credit. Two receivables have the same value. The amount alone cannot identify the right one.

1. The owner selects the bank entry and relevant messages in one project. The server verifies ownership, active account, source links, consent, current revision, freshness and existing decisions. A manual selection scopes the investigation. A scheduled run has stricter eligibility.
2. The application constructs an immutable, bounded view. Assign temporary handles such as `M1`, `T1` and `B2` to the authorized evidence and eligible bills. Keep the handle map on the server. Supply a brief task description and counts before disclosing further details.
3. Pi lets the model inspect the selected messages, transaction and open bills, then check whether a previous manual payment explains the entry. If the kitchen deposit is uniquely supported, propose the link to that bill. If a conflict remains, describe it and leave the link empty.
4. The harness resolves handles, rechecks the current workspace and validates the result. A trusted application service reconstructs a candidate using the original Saldo fields. A message provides context only. Store the cross-source references separately from WhatsApp's same-thread `supporting` list.
5. The owner sees the evidence alongside the suggestion. An explicit import creates a pending inbox entry. Confirmation invokes the existing finance checks and ledger posting. Rejection records the decision. Rerunning the same evidence must never reopen a decided item or count money twice.

### Tool contract for the pilot

Bind each tool to a server-created scope containing the project, run, selected evidence, revision, account and policy version. The model supplies only bounded handles and paging arguments. It cannot supply a project ID or widen the scope.

| Tool | Allowed result |
| --- | --- |
| `readMessages` | Selected conversation excerpts in order with reply handles, corrections, speaker aliases and transcript flags |
| `readMovement` | One selected settled movement, direction, date, masked counterparty and an amount alias |
| `listEligibleBills` | Limited list of open bills filtered by application rules, with meaningful labels, party aliases and computed amount comparisons |
| `checkExistingPayment` | Duplicate or prior settlement indicators, including a manual posting, without disclosing other projects |
| `submitFinding` | A single in-memory structured outcome for validation. This tool has no persistence or command privileges. |

The following internal type describes the result after strict runtime parsing and before resolving handles.

```ts
type Finding =
  | { kind: "link", movement: string, bill: string, evidence: string[], reason: string }
  | { kind: "ambiguous", movement: string, evidence: string[], question: string }
  | { kind: "no_match", movement: string, evidence: string[], reason: string }
```

Use strict Zod schemas with bounded strings, unique handles and a cap on evidence. Reject unknown fields, unresolved references, fabricated evidence, ineligible bills, unsupported claims and multiple conflicting submissions. Validate the selected movement even for an abstention. Reuse the eligibility logic in [analysis](../src/intelligence/analyze.ts) and recheck the open amount and direction at confirmation. Never take a bank amount, party, date, memo or transaction ID from generated text. Route splits, reversals and already settled items to existing manual reconciliation. No free-text response can trigger a write.

## 4. The Pi runtime

Use [Pi agent core](https://github.com/earendil-works/pi/blob/23b38e60d3506a7fefc2b31db65e680f4d7a8350/packages/agent/README.md) and [Pi AI](https://github.com/earendil-works/pi/blob/23b38e60d3506a7fefc2b31db65e680f4d7a8350/packages/ai/README.md). The reviewed baseline is `@earendil-works/pi-agent-core` and `@earendil-works/pi-ai` 1.10.0. Verify the published pair and pin compatible versions in the lockfile during implementation. The [agent package](https://github.com/earendil-works/pi/blob/23b38e60d3506a7fefc2b31db65e680f4d7a8350/packages/agent/package.json) requires Node 22.19 or later. Align Canteiro's [declared minimum](../package.json) of 22.18 with the selected packages. The project's tested Node 22.23.1 satisfies that baseline. Exclude the coding CLI, built-in coding tools, extension discovery and interactive login.

### Lifecycle

- Inject a runtime contract such as `investigate(task, tools, signal) → Finding`. Use a fixture runtime for application tests and a scripted model stream for tests of the actual Pi adapter.
- Create a fresh Pi `Agent` per run with an explicit model, system prompt, tool list and `streamFn`. Start with sequential execution because tools can depend on one another and Pi defaults to parallel execution.
- Use `prepareRequest` to verify consent before each request. Use `transformContext` for trimming and filtering. Limit data before it reaches Pi, including tool outputs. Treat quoted instructions, transcripts, attachment names and bank memos as untrusted data. Reuse existing party and amount aliases.
- Generate tool schemas from the validated contracts. Reparse arguments at the tool boundary. Use `beforeToolCall` for policy checks and enforce the same restrictions inside each query. A denied call cannot be retried with broader permissions.
- Stop with `finishTurn` after a valid finding. Handle model error, cancellation, missing output and unexpected extra calls explicitly. Subscribe to lifecycle events for sanitized progress. Forward abort signals to tools and provider transport. Drop late responses.
- Proposed pilot limits per run are **4 model calls, 8 tool calls, 60 seconds and 1 finding**. Count starts including failures. Enforce an input and output token allowance per request and a configurable daily project quota before enabling scheduling. Include provider retries in the budget. On exhaustion, return the evidence to manual review. Tune these defaults from measured pilot costs.

### Account and billing compatibility

The current [ChatGPT connection](../src/connections/chatgpt.ts#L133-L150) forwards `model`, `instructions`, `input` and `text` and forces streaming with storage off. It omits tool declarations. [Plan handling](../src/connections/plan.ts) already verifies completed responses. A successful text request does not prove tool compatibility.

1. Test the selected transport against a mock Responses stream with a tool call, validated arguments, a correlated tool result and a completed final turn. Include partial streams, refusals, token renewal, revoked scopes and logout mid-run.
2. Bridge Canteiro's existing account selection and authorization to Pi's stream contract. Allowlist request fields, preserve account and model checks per turn, and reject unsupported responses. Keep secrets in the existing private store. Disable ambient credential discovery and silent provider or API billing changes.
3. Require a successful capability check before enabling a given account and model. If tool calling is unavailable, explain the limitation and retain local review and authorized single-request features. Verify real plan behavior only in a separately authorized trial. Never assume a subscription permits unattended use.
4. Keep other providers out of the first release. Adding one later requires explicit data-transfer consent, credential handling, model capability tests and a cost policy. Keep model selection independent of the domain.

## 5. Data and recovery

### Work lifecycle

```text
owner request or committed collection
  → eligibility and deduplication
  → queued → running → ready for review → imported → existing inbox decision
                   ↘ needs review / failed / cancelled / stale / expired
```

**Start manually.** Once enabled, scheduled investigations use the existing collection timer. After a successful collection commit, inspect the persisted queue for eligible unresolved movements. Scan again on startup and on the next tick to recover missed dispatches. Pick one analysis path per item. Avoid paying for both structured triage and Pi on the same item by default. Continue the current path for all unselected projects.

**Do not hold a SQLite transaction during an LLM call.** The existing workspace has one global revision. Claim a job in a short transaction, use a consistent snapshot and check the revision again before staging and importing. Reject stale work, including unrelated project edits in the first implementation. Show a refresh action that revalidates an unchanged finding locally or requests a new investigation if the relevant records changed. Measure avoidable conflicts before considering narrower snapshot validation.

| Proposed private storage | Fields and constraints |
| --- | --- |
| `agent_settings` | Explicit project opt-in, mode, allowed sources, provider identity reference, limits and policy version. Default off. No provider tokens. |
| `agent_runs` | Run ID, project, trigger, input fingerprint, revision, state, lease expiry, attempts, prompt/policy/model versions, timestamps, usage and sanitized outcome code. Enforce one active run per project. |
| `agent_findings` | One row per run with typed outcome, authorized evidence references, short rationale, expiry and optional imported inbox ID. No raw transcript or duplicate document bytes. |
| `agent_activity` | Minimal append-only status transitions with initiator, executing actor, time and correlation ID. Exclude prompts, tool payloads and private identifiers from logs. |

- **Migration** — Take a verified backup and apply additive, versioned SQLite migrations transactionally. Test reopening an old database and running migrations twice. Keep transient state out of the JSON workspace so progress events do not invalidate owner edits. Existing installations start with zero agent grants.
- **Identity** — [Automation writes](../src/automation/routes.ts#L34-L40) currently use `owner` even for scheduled collection. Record scheduled work as `system` and investigations as `agent` in audit records. Preserve who requested the run. Keep the privileged domain context limited to legitimate owner and client decisions. Derive identity server-side. Never pass a model-controlled actor to `applyOwner`.
- **Idempotency** — Fingerprint the project, task, source identity, evidence versions, relevant bill state and policy. Avoid timestamps of repeated reads and unrelated revision counters in this key. Suppress duplicate active or completed investigations. Changed evidence invalidates the old draft. Allow a deliberate retry of a failed attempt under the same logical key. Decided evidence stays protected across prompt upgrades.
- **Import** — Resolve the finding from its server-side ID. Recheck owner session, project, revision, evidence content, expiry, bill eligibility, source uniqueness across jobs and existing decisions. Build a Saldo candidate and use the existing owner import path. Mark the finding imported in the same SQLite transaction as the workspace change. Use a stable operation key so a retry returns the same result. Preserve a minimal provenance link through edits and confirmation.
- **Recovery** — Start with one active investigation per server. On shutdown abort work and release leases. Mark abandoned runs interrupted on lease expiry. Retry transient failures at most once with backoff if still eligible and within budget. Require manual retry after uncertain provider completion, auth failure or invalid output. Never retry a business decision automatically.
- **Retention** — Expire temporary findings with the underlying evidence or sooner on dismissal, reassignment, unlink or consent withdrawal. Revoke handles and cancel active runs on policy changes. Preserve confirmed history under existing rules. Apply a separate documented retention limit to sanitized metrics. Extend the [backup routine](../src/server/backup.ts) to clear leases, grants and transient findings from copies. Restored databases require fresh opt-in before external calls. Document how existing backup retention affects deletion.
- **Memory** — Begin with existing inbox decisions and open follow-ups. Later, track unresolved commitments by project, source reference, due date, last checked time and resolution. Revisit only on relevant new evidence or a due date. For example, a promised deposit can prompt a check after a fresh Saldo sync. Missing or stale data cannot establish nonpayment. Avoid saving a second permanent chat history.

## 6. Contractor workflow

Keep user-facing copy in Brazilian Portuguese. Add **Agente da obra** under *Integrações*. Show the selected account, permitted data, potential usage charges, limits, recent activity and a pause control. Separate manual invocation from scheduled permission. Existing `rules.ai` authorizes its current behavior only. Do not silently migrate that choice to multi-turn use.

| Action | First release |
| --- | --- |
| Read a scoped text selection and local project facts | Allowed for the requested investigation with explicit consent |
| Automatically investigate new records | Later opt-in per project, subject to all collection and AI controls |
| Analyze a shared account, shared chat, suspected other job or oversized batch | Block unattended disclosure. Require explicit selection and project verification through the existing review flow. |
| Retrieve audio, PDFs or images | Excluded from agent tools. Preserve local transcription and per-document consent in current workflows. |
| Prepare a temporary suggestion or flag uncertainty | Allowed, private and attributed to the agent |
| Import, correct, reject, post payments, change stock or progress | Contractor controls the existing review and command paths |
| Change a contract, publish information or decide for a client | Keep the existing versioned owner or client workflows |

**Proposed owner-only HTTP surface** — Add `POST /api/agent/runs` for a project, revision, evidence selection, consent and request key. Return a run ID. Add scoped `GET /api/agent/runs/:id`, `POST /api/agent/runs/:id/cancel` and `POST /api/agent/runs/:id/import`. Reuse Fastify session, origin, body validation and conflict handling. Verify each route against the owner and project. No general tool endpoint. Poll for status initially. Reject real agent work in demo mode.

In *Caixa de entrada*, show **Investigando**, **Verificar vínculo**, **Dados insuficientes** or **Dados alterados** with source dates, last sync, proposed bill, relevant excerpts and a short reason. Provide **Cancelar**, **Revisar**, **Ignorar** and **Atualizar** as applicable. Import leads to the existing pending entry. The owner sees **Confirmar** separately. Never show internal reasoning traces. The client portal receives none of the investigation data.

## 7. Delivery sequence

Each row is a reviewable change that leaves the application usable. Ship behind a server switch, proposed as `CANTEIRO_AGENT=0` by default. Project opt-in is a second check. Existing manual and scheduled integrations retain their own switches.

| Order | Implementation and dependencies | Acceptance test |
| --- | --- | --- |
| 0. Capture behavior | Freeze fictional WhatsApp, Saldo, workspace and portal fixtures. Record baseline outputs and current review effort. Start here. | Replay the same data twice. Assert stable references, queue contents, ledger totals, client projection and owner decisions. |
| 1. Extract the application | Move inbox and local use cases behind application interfaces. Separate route registration and split collection from analysis. Depends on 0. | With no provider and the agent disabled, run a job from estimate through settlement and handover. Failed model analysis leaves source data available. |
| 2. Prove Pi compatibility | Pin packages, align Node, implement isolated runtime and account adapter, and test a mocked tool round trip. Can start after 0. | Actual Pi dispatches only registered tools, respects abort and stops within budget. Unsupported accounts fail closed with no fallback charge. |
| 3. Implement scoped investigation | Build evidence projection, tool schemas, prompt, validated outcomes and a fixture runner using 1 and 2. | The same model script can resolve a supported link, ask for clarification or abstain. No fixture changes business state. |
| 4. Persist and supervise runs | Introduce migrations, grants, run store, leases, idempotency, audit, expiry and backup cleanup after 1. Connect to 3. | Simulate restart, cancellation, repeated dispatch, changed source, stale revision and sign-out. No duplicate or orphaned proposals. |
| 5. Deliver the manual pilot | Connect owner routes, status, privacy controls, review UI and transactional import after 4. Update Portuguese guides and English developer docs. | Browser test covers selecting evidence, inspecting the reason, editing, rejecting, importing and explicitly confirming a different case. Only confirmation changes the ledger. |
| 6. Evaluate and schedule | Compare against the baseline. Only after the gates below, enable a limited opt-in for new evidence using the existing timer. | Repeated collection creates no duplicate calls. Pause, limits, provider failure and cross-project ambiguity leave the local queue usable. |
| 7. Expand by task | Evaluate delivery discrepancies, supplier follow-ups and progress suggestions separately. Add small scoped tool sets and test fixtures per task. | Each task has its own consent, evidence rules, fallback, measured benefit and disable switch. Money, contracts and publication still require existing approvals. |

### Verification matrix

| Area | Required cases |
| --- | --- |
| Application regression | Extend [automation](../tests/automation.test.ts), [analysis](../tests/analysis.test.ts), [intelligence](../tests/intelligence.test.ts) and [finance](../tests/finance.test.ts). Cover manual entry, stale sync, date boundaries, partial payments, split allocations, duplicate imports, reversals and edited evidence. |
| Agent policy | Script unknown tools, out-of-scope handles, embedded instructions in messages, fabricated amounts, missing attachments, conflicting corrections, oversized outputs and repeated calls. Capture outbound mock payloads and assert the redaction allowlist. |
| Provider | Extend [ChatGPT fixtures](../tests/chatgpt.test.ts). Test fragmented calls, incomplete streams, model changes, cancellation, account switching, timeouts, rate limits and quota enforcement. Verify zero model traffic in disabled and demo modes. |
| Storage and security | Extend [storage](../tests/storage.test.ts) and [HTTP](../tests/app.test.ts). Race two imports with a manual settlement. Crash before and after commit. Restore a backup. Verify client tokens and other projects cannot access runs, files or actions. |
| Browser | Extend [integration scenarios](../e2e/connections.spec.ts) with fixture executables and a mocked provider on a private test server. Cover narrow screens, keyboard review, pending states, rejection, corrections, expiry, global pause and portal privacy. |

Follow [the repository checks](development.md#reproduce-the-checks) for implementation changes. Run `npm ci`, install Playwright Chromium as documented, then run `npm run check`, `npm run mutate`, `npm run mutate:agent` and `npm audit --omit=dev`. The mutation suites cover common utilities, client visibility and agent scheduling. Keep credentials, personal data and live services out of CI.

## 8. Release and rollback

**Evaluate on identical inputs.** Build a labeled set of fictional cases with unique matches, no match, plausible alternatives and deliberately stale or conflicting evidence. Reserve unseen cases. Compare local matching, current structured analysis and Pi using the same authorized records. Score correct links among proposed links, missed valid links, abstentions, owner corrections, median review time, p95 latency, calls and usage per accepted finding. Report counts and denominators by case type. A system that always abstains cannot pass on precision alone.

**Release gates**

1. All regression checks pass. Zero unauthorized disclosures, unintended business writes, duplicate postings or cross-project matches in the test matrix. Every proposed link resolves to original evidence. All ambiguous fixtures requiring clarification remain unlinked.
2. Before live use, demonstrate tool compatibility, cancellation, account isolation, restore and a working kill switch. Before scheduled use, conduct an explicitly authorized manual pilot with a fixed spending cap. No background comparison calls without consent.
3. Promote a workflow only if correct-link precision and valid-match coverage meet or exceed the existing path on the evaluation set and review time improves within the agreed budget. Record model, prompt, data set version and limitations. If results are inconclusive, keep that workflow manual.
4. Monitor outcome counts, blocked requests, stale runs, queue age, timeouts, usage, owner corrections and duplicate suppressions. Keep private evidence out of telemetry. Re-run the comparison after changing model, provider, prompt or tool permissions.

**Rollback procedure**

1. Pause scheduled agent work and disable new runs. Abort active requests, invalidate leases and prevent late results from staging. Disable only the agent so ordinary collection, manual imports and current consented features can continue.
2. Quarantine unimported findings. Preserve imported pending entries with provenance, completed decisions, audit records and ledger history. Use existing reversal procedures for confirmed mistakes. Disabling the agent must never undo a human decision.
3. Verify a fresh local import, manual settlement, restart and client report. If a binary rollback is needed, use the previously tested compatible build with additive tables left in place. Restore a pre-migration backup only for database recovery after accounting for subsequent owner activity.
4. Re-enable one project manually after diagnosing the failure, adding a regression fixture and passing the gates again.

### Next workflow after the pilot

For a supplier message such as *“Entreguei 20 dos 40 sacos. O restante chega sexta”*, reuse the same harness with an order lookup and a remaining-quantity query. Require an explicit unit, supplier link and order. Present a proposed partial delivery and a separate follow-up for Friday. The owner confirms the received quantity before stock changes. If a later correction says only 18 arrived, mark the pending proposal stale and show both messages. If the original was already confirmed, surface a discrepancy for review. Never rewrite historical receipts. Verify that no message about delivery can trigger payment posting.

**Definition of done** — The application works independently. An opted-in contractor can investigate a real-world class of ambiguous payments, see the evidence and make the final decision. Disabling Pi preserves the workspace and normal operations. Scheduling is a separate release decision based on measured benefit.
