# One Assistente for Canteiro

**Implementation and release plan** · Based on [main at 6d0a7cd](https://github.com/andrepaim/canteiro/tree/6d0a7cd17221bba1b8f4716f79881152690a6b40) · [Current behavior map](specs/index.md) · [Current permissions](operator-registry.md)

## Implementation status

The eight changes below are implemented on one branch. The unified screen is opt-in while the live pilot is pending. The rest of this document preserves the original proposal, examples and baseline. For the shipped behavior, see the [owner walkthrough](intelligence.md#assistente-unificado), [deployment and rollback instructions](deployment.md#assistente-unificado), [effective grants](operator-registry.md) and [AST-001 through AST-009](specs/unified-assistant.md).

- **Local use.** After building, run `CANTEIRO_UNIFIED_ASSISTANT=1 npm run demo`. No credentials are required. The six shortcuts, source search and plan editor remain available independently of Pi.
- **Private pilot.** Use `CANTEIRO_UNIFIED_ASSISTANT=1 CANTEIRO_AGENT=1 npm start` with a configured provider. Enable only the required calculation and underlying reads for one project. The [18 calculation permissions](../src/operator/calculationGrants.ts) begin off. Choose **Só consultar** for the first turn. A follow-up reuses the question text and requires fresh consent.
- **Results.** The actual [tool response](../src/operator/computations.ts) uses a bounded `items` array, per-operation facts, `sections`, `partial`, `total` and an optional `next` offset. The server validates result handles, then rebuilds cards under the same business date, revision and effective grants. Links open the relevant project page. Review drafts in the owner editor before applying them.
- **Rollback.** Pause the operator and restart with `CANTEIRO_UNIFIED_ASSISTANT=0`. The previous layout returns and new calculation grants are cleared. Re-enabling the unified path requires granting the calculations again. Confirmed business records remain available.

### Rehearsal with fictional records

| Check | Observation |
| --- | --- |
| Local Friday question | In Node 22.23.1 on the seeded fixture, median per call across 21 batches of 1,000 calls was 105 µs at the planning baseline and 41 µs on the candidate. This measures the helper, excludes browser rendering and is sensitive to concurrent load. No model requests. |
| Scripted deadline request | Two provider attempts, with 4,404 and 4,863 UTF-8 request bytes. Reload and repeat retrieval caused no further attempts or workspace revisions. The provider's invented amount was absent from the answer. |
| Follow-up in Chromium | A local Friday question followed by an authorized comparison produced two cards for deadlines and 30-day cash flow. The fixture showed R$ 1.250,00 outgoing and a negative net of the same amount. Both cards survived reload with no project mutation. |
| All grants enabled | The first provider request for the full-catalog test fixture used 13,598 of 32,768 bytes. Longer inputs and later calls are still subject to the limit. |
| Deliberate regressions | In a disposable copy, bypassing section prerequisites, exposing withheld bills and permitting proposals in a question caused four focused tests to fail. |
| Backup and rollback | A disposable SQLite backup reopened with the original workspace and no operator grants or pending calculation runs. The original still returned its card. Disabling and re-enabling the feature invalidated the previous results. |
| Coverage | 146 capabilities, 75 HTTP entry points, 19 workflows, 204 transitions and 70 rules. The new workflow has 24 transitions and 75 test bindings. |

No live account was used. Real-model accuracy, cost, latency and unnecessary reviews still require a separately approved, spending-limited pilot. Keep the flag and legacy layout available until that pilot is complete.

## 1. The decision

Give contractors one place to ask questions, check evidence, prepare work and review changes. Let them use the same calculations directly or ask the Pi agent to combine them. Keep the direct path available in the demo, with AI disabled, without credentials and during provider failures. Canteiro continues to own calculations, authorization and writes.

**First proof.** On Friday an owner asks *O que vence até sexta?* The local answer includes overdue items and today's open tasks and accounts. No data leaves the application. The owner then asks Pi *Compare isso com as entradas previstas nos próximos 30 dias*. The owner selects the previous question as context. Pi calls the same deadline calculation and the cash forecast, subject to grants. Canteiro displays the figures and links to the records. An earlier answer is never permission to share its contents.

### The proposed screen

```text
Assistente                                      Reforma em Pinheiros
[Até sexta]  [Caixa em 30 dias]  [Avanço]  [Criar plano]  [Contrato]

O que vence até sexta?                                     [Perguntar]
[Local ✓]  [Usar IA]                         [Selecionar fontes · 0]

Cálculo local  ·  até sexta, incluindo atrasos
Tarefas em aberto                         [Abrir cronograma]
Contas a pagar e a receber                 [Abrir financeiro]
[Comparar com a previsão de caixa usando IA]

Para revisar       1 proposta  ·  1 investigação      [Caixa de entrada]
```

This is a sketch. Keep Portuguese labels, keyboard navigation, visible focus, screen-reader status updates and a single-column layout at 360 px. Restore the last project page on return from a record. Never carry an unsent message or evidence across projects.

| User intent | Default behavior | What the owner sees |
| --- | --- | --- |
| Ask a supported question, tap a shortcut or generate a local plan | Run the deterministic function immediately | **Cálculo local**, data date, scope, underlying records and editable inputs |
| Ask something unrecognized locally | Show examples and preserve the text | Offer **Usar IA** only when available. Never send on a failed local match |
| Explicitly choose the agent | Show selected sources, permitted categories, provider, possible cost and confirmation | **Com IA**, tool results, limitations and any proposed changes |
| Investigate a payment, delivery, progress report or follow-up | Open the existing constrained investigation with the relevant selection | Evidence, rationale, **Importar para revisão**, then the separate inbox decision |
| Prepare a plan, contract or change | Open the appropriate editor with a preview | Source, assumptions, affected records, client visibility and a separate apply action |
| AI is off, unavailable, paused or over quota | Continue locally. Never queue a paid retry | A specific reason, local alternatives and a link to the relevant setting when useful |

After an explicit AI turn, return to local by default. Keep a short, in-memory conversation for this project and tab. For a follow-up, show a selectable prior question or result reference, resolve it against the current permissions and revision, and request consent for the new turn. Keep the existing persisted run and review histories. Do not send an entire transcript or introduce permanent chat storage.

## 2. Current boundaries to preserve

| Today | Consequence for the refactor |
| --- | --- |
| [Owner.tsx](../src/ui/Owner.tsx) renders [Assistant](../src/intelligence/Assistant.tsx), the [operator](../src/operator/Operator.tsx) and [contract wizard](../src/operator/Contracts.tsx) as separate components. | Replace duplicate composers on the assistant page. Keep inbox, history, project settings and document deep links. |
| [Local helpers](../src/inbox/local.ts) run in the browser via [a compatibility export](../src/intelligence/local.ts). The question recognizer returns formatted Portuguese strings and a page. | Separate intent detection, calculation and formatting. Preserve all six shortcuts and typed questions beyond those shortcuts. |
| [Source search](../src/intelligence/EvidenceQuestions.tsx) combines local ranking, optional OpenAI answers and an owner-initiated follow-up. [The existing AI routes](../src/intelligence/routes.ts) also serve non-Pi features. | Preserve direct source selection, transcription, plan generation and cited answers. A Pi flag alone does not describe all provider access. |
| [Investigations](../src/agent/routes.ts) and [operator requests](../src/operator/routes.ts) use the same [Pi adapter](../src/agent/runtime/pi.ts) with different tools, permissions and outcomes. | Reuse the adapter and existing endpoints. One interface must preserve both authorization models. |
| [Operator lookups](../src/operator/lookups.ts) already calculate progress, summary and forecast. `assistant.read` returns prior brief metadata. | Reuse those calculations and projections. Never silently expand an existing grant to include new data. |
| [Owner plan application](../src/inbox/model.ts) uses `ai.plan`. [Operator execution](../src/operator/execute.ts) treats `plan.draft` as a selected file import. | A generated text plan, PDF draft, owner application, commercial acceptance and payment are separate operations. |

## 3. Target architecture

```mermaid
flowchart TB
    ui["Assistente · one composer"] -->|Local| local["Browser · intent and shortcuts"]
    ui -->|Explicit consent| request["Operator request"]
    ui -->|Selected evidence| investigation["Four investigation workflows"]
    request --> pi["Pi · server only"]
    investigation --> pi
    pi <-->|Authorized context| model["Configured model"]
    pi -->|Operator tools| scope["Grant checks and scoped inputs"]
    scope --> calc["Shared TypeScript calculations"]
    local --> calc
    calc -->|Facts and previews| cards["Source-linked result cards"]
    pi -->|Investigation finding| inbox["Inbox review"]
    pi -->|Operator proposal| review["Policy and preview"]
    cards -->|Owner chooses an action| review
    review -->|Authorized| app["Application handlers and SQLite"]
    inbox -->|Owner confirms| app
```

**One implementation per calculation.** Put browser-safe functions in a proposed `src/application/assistant/` directory. Delegate to the existing finance, planning, inbox and site functions. Accept only the data each operation needs, plus an explicit business date. Return structured facts. Keep the existing `answer()` wrapper as a compatibility adapter while callers migrate. Enforce dependency boundaries in [the import tests](../tests/agent-core-boundaries.test.ts).

**Two adapters.** The owner UI can use its authorized workspace directly. Server-side Pi tools construct a narrower input from the current project, selected references and effective grants. Share the computation, never the owner's unrestricted input. No loopback HTTP, second database, new model SDK, coding tools or agent process.

**One review experience.** Use a discriminated view model for local results, tool results, investigation findings, operator drafts and wizard handoffs. Keep the originating ID and state machine. Dispatch each button to its original owner route. A local answer has no execution authority.

## 4. Deterministic tool inventory

The proposed names below are logical operations of a new Pi tool, `compute`. The existing `consult` remains the way to read records. Reuse its handles, field filters and pagination. The listed grants are minimum data requirements for Pi. The direct owner path remains independent.

| Operation | Existing logic | Pi access and result |
| --- | --- | --- |
| `due` | [answer](../src/inbox/local.ts), task and account selectors | `tasks.read` for tasks and `bills.read` for open accounts. Return authorized sections, overdue items, direction, amount and date. Omit owner names unless already permitted. |
| `cashForecast` | [forecast](../src/finance/insights.ts) and the existing 30-day lookup | `finance.read`. Return incoming, outgoing and net in centavos. Match existing overdue handling. |
| `financialPosition` | [summary](../src/finance/accounting.ts) | `finance.read`. Keep contracted, received, payable, actual, committed and projected costs distinct. Unknown cost suppresses derived margin. |
| `advances` | Capital advanced branch in `answer` | Current project with `finance.read`. For a selected group, require explicit project selection and live portfolio and finance grants on every included project. Label the subset. Keep full-company totals local unless every project is explicitly in scope. |
| `progress` | Planning progress and task rows | `schedule.read` for headline, `tasks.read` for details. Apply the existing worker projection. |
| `materials` | Materials, orders and receipts | `materials.read` for quantities, `orders.read` for order detail. Respect supplier and cost field restrictions. |
| `alerts` | Planning, finance and site alert builders | Build separate authorized categories. Require each underlying read, including issue, order or warranty access as applicable. Exclude cross-project conflicts without full selection and grants. |
| `searchRecords` | [records and relevant](../src/intelligence/insights.ts) | Rank only authorized rows. Require selected message, bank and document references plus their specific reads. Return bounded snippets and temporary handles. |
| `draftPlan`, `estimatePlan` | [localDraft and estimate](../src/inbox/local.ts) | Use only the approved brief or a validated draft handle. Return assumptions, tasks, quantities, crew, costs and markup. No project mutation. |
| `delayPreview`, `diaryPreview` | [previewDelay and diaryDraft](../src/intelligence/operations.ts) | Require schedule and task reads for delay. Check team and selected-project permission before conflicts. For diary, authorize each log, stock and progress input. Exclude raw messages and photos by default. |
| `weeklyReport`, `scopePreview` | [weekly and localScope](../src/intelligence/insights.ts) | Use `reports.read` with the published projection for the first. Filter scope inputs by the underlying grants for the second. No publication or commercial decision. |
| `enquiryPreview`, `similarProjects`, `priceComparison`, `scheduleBenchmark` | [Enquiry, comparison and benchmarks](../src/intelligence/insights.ts) | Parse consented brief text directly. Comparisons require a selected set with explicit grants on every contributing project. Keep the pre-project owner workflow available without an operator session. |

**Exposure rule.** Give each new operation an individually configurable, default-off read or preview permission under **Integrações → Permissões por ação**. Use the registry as the single source for UI, prerequisites and tool construction. Preserve `assistant.read`, `plan.draft`, `ai.plan` and existing grants exactly. A computation switch alone grants no record access. If an existing lookup already returns the exact result, share the selector and keep its existing access intact. Do not treat disabling a new calculation as revoking a previously authorized lookup. Explain both in the UI.

**How to represent partial permissions.** Use keys such as `assistant.due.read`, with the existing `read` ceiling and no write command. The current registry's `requires` means *all* prerequisites. Keep it for unconditional reads. For composite results declare each section's read requirements once in typed metadata and derive the UI, schema and runtime checks from it. For example, with the new due grant and only `tasks.read`, expose just the tasks section. With neither source grant, hide the operation. Validate references and cycles in the checker. Do not expand the meaning of `requires` for existing capabilities.

**Scope before calculation.** Do not call `answer(question, project, workspace, today)` or build the full `records()` list on behalf of Pi and then redact prose. A question containing “empresa” can select the entire workspace. Counts, ordering, totals, availability, conflicts and rankings can all reveal hidden data. Build authorized inputs first. If a result would be misleading when partial, withhold it. Offer the owner a direct local view instead.

Keep formatting, normalization and validation helpers internal. File reading, voice transcription, connector sync, PDF import, inbox triage, payment and publication continue through their existing dedicated flows. The agent may point to those workflows or use an already permitted proposal. No general-purpose command tool.

## 5. Pi contract and request lifecycle

Add a [tool builder](../src/operator/model.ts) beside `consult` and `submitFinding`. Proposed implementation files are `src/operator/computations.ts` for permission checks and input projection, and `src/application/assistant/` for pure calculation contracts and presenters. Keep the Pi adapter generic. Keep the four investigation tool sets unchanged. Their evidence and import requirements are narrower.

Example with both deadline sections authorized, using a fictional date and amounts.

```json
{
  "name": "compute",
  "arguments": { "operation": "due", "through": "friday", "sections": ["tasks", "bills"] }
}
```

```json
{
  "result": "r1",
  "operation": "due",
  "asOf": "2026-09-02",
  "through": "2026-09-04",
  "complete": true,
  "tasks": [{ "ref": "t1", "due": "2026-09-03", "progress": 75 }],
  "bills": [{ "ref": "b1", "due": "2026-09-04", "direction": "out", "openCentavos": 125000 }]
}
```

1. **Prepare.** Keep `POST /api/agent/requests` for operator turns. Reuse the owner session, project, revision, rule version, consent, UUID, goal and selected references. Add a validated request purpose. The default for the unified question box is read-only. Omit proposal tools and require an empty operations array for questions. Require an intentional action request for proposals. Preserve the existing contracted behavior for older callers during migration.
2. **Constrain.** Build the schema from enabled operations for this run. Omit `compute` completely if no operation qualifies. Use strict Zod validation on the original arguments, reject unknown keys and reject unsupported sections. Never accept a caller-supplied workspace, clock, permission list, arbitrary selector or raw database ID. Use the server's São Paulo business date and the same date in the UI. Detect day rollover on resume.
3. **Execute.** Check effective grants, selected evidence, source freshness, project membership, revision and cancellation before and after each call. Validate every contributing project again before returning cross-project data. Return integer centavos, ISO dates, explicit units, known/unknown flags and opaque references. Distinguish an empty authorized section from withheld data. A partial view must say what it covers and cannot imply “nothing is due” globally.
4. **Bound.** Preserve the existing 60-second, four-provider-attempt, eight-tool-call, 32 KiB request and 2,048-output-token limits. Reserve space for the final call. Paginate bounded rows, compute totals over the full authorized set, mark truncation and never silently drop records. Large plans stay in the local editor with a compact summary for Pi. Send the least data required, including in replayed tool outputs. Test the largest valid tool schema with all grants enabled.
5. **Present.** Keep `submitFinding` as the sole terminal call, separate from other calls. Extend its validated payload with optional result handles scoped to this run. The server resolves handles and supplies trusted result cards. The UI renders money, dates, totals, assumptions and citations from those cards. A model explanation is secondary. A requested deterministic answer without a successful matching computation is unverified. Suppress unsupported numerical claims and offer a local calculation. Reject forged handles. A result handle is never evidence for a write.
6. **Apply.** Pass changes through the existing [batch executor](../src/operator/execute.ts) and [authorization checks](../src/operator/authorization.ts). Recompute effects inside the transaction. Reject stale versions and replayed evidence. If one operation requires approval, hold the whole batch. Test mode and changes visible through a live link still require review. A read-only success may record usage and audit metadata but cannot modify the workspace, publish a diary entry or consume a payment reference.

### First implementation slice

For `due`, extract the existing weekday and relative-date logic into a typed selector. Preserve the current matching order for free text. Use explicit intents for shortcuts so changing the button copy cannot change the answer. The same selector drives both adapters.

| Situation | Expected outcome for “Até sexta” |
| --- | --- |
| Owner clicks the shortcut | Compute tasks and accounts in the browser. No Pi run, provider call or quota use. |
| Pi has only the new computation permission | No usable section. Omit the tool operation and show the missing prerequisites in settings. |
| Pi also has `tasks.read` | Return authorized task data and label it **Somente tarefas**. The absence of the bills section says nothing about bill count. |
| Pi also has `bills.read` | Return both sections. Verify the same due dates, directions, progress and open amounts as the local answer at the same revision. |
| A grant changes during the turn | Stop the run before sending another tool result. Hide stale cards and offer the local view. |

A request authorizes a specific purpose and selection. Display **Só consultar** and **Preparar alterações** before agent submission. Do not infer authority from a verb in the message. Ensure the read-only path cannot smuggle an action through a prior result, a contract handoff or a forged terminal call.

### State, compatibility and recovery

- Extend the [operator draft response](../src/operator/types.ts) with optional, versioned result descriptors. Retain only the minimum recipe and metadata necessary for owner display under existing private retention rules. Rehydrate authorized projections from current records only at a matching revision. Otherwise show a dated stale marker and **Recalcular**. Never relabel fresh data as historical. No raw model transcript, duplicated message bodies or PDF bytes in the new descriptors.
- Keep local plan edits in browser state. For assisted plans, bind the draft to the explicitly approved brief and validated inputs. Rebuild the editable form locally from those inputs. Recalculate after edits and require **Aplicar plano**. Never substitute the model's totals. Preserve the approved-proposal branch that creates a draft change and the normal budget import branch in [the plan handler](../src/inbox/model.ts).
- Maintain one active submission per request key. On a lost response, query the original run before attempting new work. On cancel, timeout, stale state, invalid output or provider outage, preserve unsent local input and show the true status. No automatic provider retry after an uncertain completion. Cancellation cannot retract a completed provider request.
- Preserve `/api/agent/runs` for investigations, their import endpoints, and `/api/ai/*` for explicitly selected conventional OpenAI features. When Pi is disabled, the owner may still have conventional OpenAI enabled. In a fully local installation, hide every remote submit control. Prove zero provider traffic independently of button visibility.
- Keep current scheduling priority, reservations, quotas and deduplication for investigations, operator requests and conventional triage. Start new computation tools as manual-only. In a later step of this plan enable only single-project reads backed by an eligible queued event, with server, project, operation and every prerequisite scheduled grant enabled. No scheduled conversations, cross-project queries, generated plans or new automatic write classes.

## 6. Implementation sequence

Ship small independently reviewable changes. Update authored requirements, negative tests, browser evidence and generated reports in the same change as each behavior. Names and identifiers below are proposals for implementation.

| PR | Work and primary files | Exit test |
| --- | --- | --- |
| 1 · Baseline | Capture local outputs, navigation, current grants, provider traffic and plan side effects. Add independent fixtures in `tests/assistant-parity.test.ts` and `e2e/audit/assistant.spec.ts`. Extend [boundary tests](../tests/agent-core-boundaries.test.ts). | All six shortcuts, free-text materials, unknown questions, record search and local plan application work with no model credentials. |
| 2 · Shared calculations | Extract typed intents, selectors and Portuguese presenters from [local.ts](../src/inbox/local.ts). Adapt existing lookups for progress and forecast. Keep compatibility exports and the current UI. | Independent fixtures agree on facts, dates, centavos, navigation and unknowns. No writes, model traffic or new browser dependencies. |
| 3 · First Pi tool | Implement only `due` end to end through the [registry](../src/operator/registry.ts), [permissions UI](../src/operator/OperatorPermissions.tsx), operator schema, projection, typed response and receipt-free question mode. Use the existing private-server provider fixture. | A real Pi loop calls `compute` then `submitFinding`. Owner and fully granted Pi see identical deadlines. Tasks-only access cannot reveal bill existence, counts, totals or names. No domain mutation. |
| 4 · Single interface | Compose one assistant in [Owner](../src/ui/Owner.tsx) and [Assistant](../src/intelligence/Assistant.tsx). Extract reusable request, review and cancellation controls from [Operator](../src/operator/Operator.tsx). Preserve [investigation entry points](../src/ui/Agent.tsx), history, inbox and document handoffs. | One composer works in both modes. A follow-up requires explicit consent. Refresh, navigation, switch, keyboard, mobile, demo and disabled paths all pass. |
| 5 · Questions and sources | Add finance, advances, alerts, materials, progress and authorized [record search](../src/intelligence/insights.ts). Reuse the [source picker](../src/intelligence/EvidenceQuestions.tsx). Require independent project checks for comparisons. | Full-scope parity and restricted-scope non-disclosure tests pass. Every shown fact opens the right record. Unselected evidence never reaches provider requests. |
| 6 · Drafts and previews | Add brief and estimate tools, then delay, diary, weekly, scope, enquiry and benchmark operations. Route results into existing editors. Preserve the PDF wizard, manual entry, voice and conventional model options. | A draft has zero business effects. Applying once produces the expected budget or draft change. No automatic application, PDF acceptance, publication or payment. |
| 7 · Lifecycle and automation | Finish rehydration, expiry, revocation, backup, concurrent sessions and eligible scheduled reads. Exercise interactions with existing jobs and pending approvals. | Lost responses and replay cannot duplicate a chargeable request or business effect. Restart and rollback leave records usable. One event cannot be processed by competing workflows. |
| 8 · Release | Complete workflow maps, update README diagrams, Portuguese walkthrough, deployment instructions and screenshots. Run clean CI, isolated browser tests and the pilot below. Retire only the redundant assistant-page composer. | All release gates pass. Existing owner paths, inbox decisions, contract wizard and external controls remain reachable. |

**Pilot checkpoint after PR 3.** Stop expansion if the tool requires broad access, the fully granted schema exceeds the request budget, or the direct and agent calculations disagree. Resolve the underlying issue before adding more operations. PR 4 and PR 5 can proceed in parallel once the result contract is stable. PR 6 depends on both. PR 7 and PR 8 close the release.

## 7. Test and release contract

Create stable `AST-001` through `AST-009` requirements in the [workflow declarations](../spec/workflows) during implementation. Link each to concrete Vitest success and refusal cases and an executed Playwright case per the [authoring guide](../spec/brief.md). Cross-reference existing inbox, operator, investigation and contract rules. Add coverage for tool names and granted operations in contract tests because the HTTP inventory alone cannot see an added Pi tool.

| Rule | Positive case | Refusal or recovery case |
| --- | --- | --- |
| AST-001 · Direct use | Demo and private owner complete local questions, search, plan edits and application. | No credentials, missing Pi flag, offline provider, quota exhausted, all grants off and unrecognized text cause zero provider requests on the local path. |
| AST-002 · Parity | With business date 2 Sep 2026, include an overdue item and a 4 Sep bill of R$ 1.250,00. Exclude 5 Sep, completed tasks and closed bills. Friday includes today. | Weekend, month boundary, partial payment, missing cost, no price and centavo rounding agree with independent expected values. |
| AST-003 · Scope | Enable only task deadlines, then add account reads. Verify authorized facts and UI disclosures. | Seed a second project, hidden bill, private message, attachment and client-only field with distinct markers. Changing hidden data must leave authorized output unchanged, including totals and ranking. Inspect actual outbound requests. |
| AST-004 · Tool contract | Exercise Pi with a scripted Responses provider, tool pagination, valid citations, a follow-up and a terminal result. | Reject forged arguments, unsupported sections, expired handles, malicious source instructions, duplicate submissions, oversized context and a claimed amount contrary to the computed card. |
| AST-005 · Plans | Generate a local and assisted kitchen plan, edit quantities, compare markup and apply once, with and without an approved proposal. | Cancel, stale revision, excessive duration, invalid costs, duplicate apply and PDF handoff leave protected state unchanged. |
| AST-006 · Authority | Approve a private diary proposal and verify the client view stays private. Recheck an eligible existing automatic action. | Revocation between calls, mixed batches, test mode, live-link exposure, forged human actions and read-only requests cannot bypass review. |
| AST-007 · Recovery | Reopen a pending request through history, review from inbox, retry status safely and switch projects on mobile. | Restart, cancellation, failed provider, interrupted connection, simultaneous tabs, link expiry and restore cannot leak drafts or cause implicit resubmission. |
| AST-008 · Scheduling | Run one eligible scheduled read with all grants and source sync current. | Pause, stale evidence, manual-only tool, disabled prerequisite, exhausted quota and competing investigation leave no duplicate processing. |
| AST-009 · Existing workflows | All four investigation types, local source search, opt-in conventional AI features and PDF review remain accessible. | A Pi grant cannot turn on conventional analysis. A conventional account cannot turn on Pi. Investigation import alone cannot confirm a payment or delivery. |

### Validation loop

Use the [pinned environment and PDF prerequisites](development.md#reproduce-the-checks). Run focused cases during each PR, then the complete loop from a clean checkout. Regenerate reports only after reviewing intended changes.

```bash
npm ci
npx playwright install --with-deps --only-shell chromium
npm run inventory -- --check
npm run specs:check
npm run check
npm run mutate
npm run mutate:agent
npm audit --omit=dev
```

- Keep the existing mutation thresholds. Add mutation coverage for the new permission and projection predicates. Demonstrate that removing a prerequisite, including a hidden record or allowing an unapproved write fails a specific test in an isolated copy.
- Exercise supported desktop and phone widths, keyboard-only navigation and both owner and guest sessions. Use synthetic WhatsApp, Saldo, PDF and model fixtures. Compare tool outputs with independently calculated expectations. Never derive expected values by calling the implementation under test.
- Record baseline and candidate local latency, provider attempts, input bytes, successful task completion, cost when available, incorrect facts and unnecessary reviews. Require zero unauthorized disclosure, zero duplicate effects, zero unintended provider calls, full fixture parity at equal scope and no missing required cases.
- A live pilot needs separate consent and a spending limit. Start with manual questions on one project, then reviewed drafts in test mode. Compare results with the same closed week of owner records before considering scheduled reads. CI does not measure real-model accuracy.

### Rollout and rollback

Release behind a temporary server-controlled feature flag for the new assistant interface and tool exposure. Existing installations begin with new grants off. During the pilot keep the old screens available by disabling that flag. The server must honor the same flag when constructing tools and handling in-flight work. Keep local shortcuts independent of the flag.

On any unauthorized output, stale commit, duplicate effect or unexpected provider traffic, disable the new path, stop pending calls and invalidate new result handles. Preserve confirmed records and existing review history. Require fresh consent after restoring access. Keep payload additions backward-compatible and rehearse rollback against a disposable backup before release. Only retire the temporary flag and old composer after the pilot and a successful restore exercise.

### Baseline and completion

At the planning baseline the inventory and specification checks pass with 128 capabilities, 75 HTTP entry points, 18 workflows, 180 transitions, 61 rules and no unmapped surfaces. A focused baseline run passed 78 tests across eight existing files covering local intelligence, insights, import boundaries, operator model and routes, authorization, agent tools and Pi runtime. These numbers describe the starting point. Adding computation grants and evidence will change the registry and rule counts.

**Done means** an owner can complete the job locally, ask Pi to use the same calculations with narrower permissions, trace every result to its sources, and review or decline any action that requires a human. Turning AI off must leave the direct workflows usable.
