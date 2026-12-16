# Phase 1 · Make Canteiro’s behavior checkable

Planning baseline · `docs/pi-agent-refactor-plan` at `c16ef4f` · [Operator implementation](operator-agent.md) · [Current permission inventory](operator-registry.md) · [Development checks](development.md)

## Implementation record

The [behavior map](specs/index.md) and [maintenance guide](../spec/brief.md) accompany the seven changes on this branch. The sections below retain the original scope and acceptance criteria. The final scope covers 18 workflows, 180 transitions and 61 rules. All 128 capabilities, 75 HTTP entries, 61 commands and 18 owner pages have a mapping. Rules can share examples. Each rule requires positive, refusal or recovery, and browser evidence.

**Pilot decision.** Keep the checks. In an isolated copy, bypassing owner authorization and accepting a stale contract preview produced two incorrect HTTP 200 responses. The guest and concurrency tests failed as expected, requiring 401 and 409 respectively. The production handlers are unchanged. The structural checker also rejected a hand-edited contract report and the evidence checker rejected a missing browser report. The additional scenarios cover consent, scheduling, invoicing, individual bank permissions and settlement review.

**Measured validation cost.** On a clean install with Node 22.23.1, the local `npm run check` took 3 minutes 58 seconds with another mutation job running. All 369 Vitest tests and 66 Chromium scenarios passed. The reporters matched 245 distinct examples across the 61 requirements, including 50 browser cases. The other tests still run in full. Separate timings on the same machine totaled about 7.2 seconds for inventory, structural checks, session creation and evidence verification, below the 30-second target. These are local measurements. Hosted CI time and ongoing review effort remain to be measured.

**Mutation testing.** Both existing thresholds passed at 100%. Scheduling and authorization took 44 seconds and killed all 125 mutations. The currency, date and client visibility job took 14 minutes 34 seconds. It killed 78 mutations with no survivors or timeouts. Stryker excluded 17 compile errors and two initialization failures caused by invalid locale and currency values.

**Evidence checks.** In a disposable copy of the run, marking the contract wizard case as skipped failed CON-001. Returning the original report passed. The consumed session could not be reused, and starting a new session rejected the old results. All 18 diagrams rendered locally in Chromium with Mermaid 11.12.2.

**Follow-up.** The most useful next experiment is to generate sequences of edits, retries and link changes around contract preview. Measure whether they catch defects beyond the current stale-approval and replay tests. Keep the existing decision that a payment with newly visible client effects requires review. Reconsider that rule only with a separate product decision. No additional agent permissions or runtime dependency are part of this phase.

## Decision and scope

Adopt three ideas from [Pronto’s specification methodology](https://github.com/bonisoft3/pronto#the-specification-ladder) in the current application. Give requirements stable identities, describe workflows as explicit transitions, and require evidence for consequential rules. A developer or coding agent should be able to answer “who can do this, when, what changes, and which test would fail if we broke it?” from one workflow page.

Keep React, Fastify, SQLite, TypeScript, Zod and Pi. Use locally authored, data-only TypeScript declarations, checked in CI using the pinned Node runtime. These declarations are a Canteiro format. They do not implement the Pronto language or inherit its guarantees. Defer CUE, Mecha, Omnishell, automatic test generation and any migration decision. No production schema changes, additional provider calls, new permissions or changes to owner, client or operator behavior belong in this phase.

**First milestone.** Make one workflow checkable from PDF selection through owner review and signed agreement registration. Then cover operator authorization and two contrasting examples of automation, a WhatsApp delivery and a Saldo reconciliation. Finally extend the inventory and workflow coverage to the rest of the application. The contract milestone alone does not finish Phase 1.

## 1. Preserve clear ownership

| Question | Authoritative source | What Phase 1 adds |
| --- | --- | --- |
| Which objects, fields and payloads exist? | [Workspace and project types](../src/domain/types.ts), domain modules and Zod schemas | Reference those types. Describe identity, relationships, lifetime, sensitivity and ownership. Avoid copying every property. |
| Which capabilities, modes and prerequisites exist? | [Registry](../src/operator/registry.ts) and [policy](../src/operator/policy.ts) | Reference keys, verify relationships and document independent safety requirements. Never declare a second grant table. |
| What can Pi actually see or request? | [Lookups](../src/operator/lookups.ts), [proposals](../src/operator/proposals.ts) and [tool construction](../src/operator/model.ts) | Compare the exposed tools and accepted inputs under selected grants with the intended boundaries. |
| What happens on a write? | [Owner operations](../src/application/execute.ts), [operator batches](../src/operator/execute.ts), specialized routes and [SQLite transactions](../src/server/storage.ts) | Specify required outcomes and forbidden effects. Observe real handlers on isolated data. |
| What can clients see? | [Public projection](../src/domain/portal.ts), link and file routes | Assert response contents and download access independently, including after a rollback. |
| What should remain true? | Reviewed requirements, each with a stable ID and concrete example | Human-readable rule, affected transitions, evidence and expected result. A failing example triggers investigation before anyone revises the requirement. |

The data flows one way. A checker reads declarations, runtime inventories and test evidence to build a report. Production code never imports the specification runner. Tests can observe the real application, but the expected result must come from an independently stated rule or fixture. Calling the same policy function to obtain both actual and expected results would conceal regressions.

Keep separate the person initiating a request, the permissions granted to the operator, the party authorizing a change and the actor stored in history. A model proposal cannot grant its own authority. Owner actions remain available with the agent disabled.

## 2. Deliverables and conventions

Selected implementation files, relative to the repository root.

```text
spec/
  brief.md                 Product boundaries, glossary and decisions
  schema.ts                Data-only declaration types and runtime validation
  catalog.ts               Stable domain, entity, relation and effect IDs
  workflows/
    contracts.ts           First complete example
    operator.ts            Requests, approvals, cancellation and replay
    field.ts               Delivery, inventory, team and planning
    finance.ts             Saldo evidence, accounting and settlement
    commercial.ts          Agreements, guest access, installation and connectors
  index.ts                 Explicit list of declarations
scripts/
  check-specs.ts           Read-only validation, reports and explicit write mode
  spec-check.ts            Structural and authorization checks
  spec-docs.ts             Deterministic Markdown and diagrams
  spec-evidence.ts         Check runner reports against the declared cases
  inventory.ts             Shared collection logic for both inventory commands
tests/spec/
  checker.test.ts          Intentionally broken declarations
  contracts.test.ts        Assertions missing from existing route tests
docs/specs/
  index.md                 Generated map, scope and unresolved gaps
  contracts.md             Generated diagram, decisions and evidence links
```

Keep existing tests in place when they already exercise a rule. Add stable references to those cases. New test files are for uncovered requirements. The existing [inventory command](../scripts/operator-inventory.ts) keeps producing its current report. Share its underlying data with the new checker, including exact HTTP method and route template. Avoid parsing the generated Markdown or using a route prefix as proof of authorization.

Use a short domain prefix and permanent identifier, such as `CON-004`. Rename the title freely. Retire obsolete identifiers with a reason and a successor where applicable. Separate identifiers for requirements, transitions and test cases allow one case to cover several rules. Do not use line numbers or translated labels as identities.

Each workflow declares the following information.

| Element | Required information |
| --- | --- |
| Entity | Type reference, stable key, parent or project scope, persistence, visibility and lifecycle |
| Transition | From state, event, initiating actor, authorizer, trigger, applicable capability or explicit owner path, handler, conditions, outcome and failure behavior |
| Invariant | Stable requirement ID, plain statement, observable assertion, affected transitions and independent test cases |
| Effect | Read, temporary work, private draft, workspace write, client exposure or external call. Allow several effects per transition. Record destination, consent, deduplication, retry and recovery where applicable. |
| UI | Page, entry action, role, visible outcome, blocked or recovery state, relevant browser case and guest implications |
| Evidence | Stable case ID, runner, positive or negative outcome, source and applicable requirement IDs |

Keep authorization and effects separate. A private read can still send personal information to a provider. An authorized workspace write can still require client visibility acknowledgement. Model these independently.

## 3. First workflow · signed PDF to working plan

Use the existing [contract data types](../src/operator/contractTypes.ts), [wizard routes](../src/operator/contractRoutes.ts), [mapping rules](../src/operator/contractModel.ts) and [storage](../src/operator/contractStorage.ts). Distinguish an operator request, a temporary extraction job, a contract draft, an applied import receipt, an accepted commercial version and a later change order. They have different clocks and permissions.

The following states are labels derived for testing. They do not require new database columns. A stale preview can still be stored. Revalidation determines whether it can be used.

| From and event | Who can act | Outcome to observe | Rejection or recovery |
| --- | --- | --- | --- |
| File selected → read | Owner wizard, or authorized operator preparation | Private draft and citations. A new job remains staged. | Cancel or fail without applying a plan. Keep any previously uploaded project file. |
| Draft → preview | Owner | Save corrections and a new version. Report validation errors or a reviewable digest. | Financial mismatch blocks budget application. Owner can request a schedule-only preview. |
| Draft → add annex | Owner | Attach the correct source and invalidate the prior preview. | Reject stale versions, repeated files and unrelated project files. |
| Selected draft → open review | Pi with the document read grant and review handoff | Open the correct wizard. Leave the schedule, budget and acceptance untouched. | Reject an unavailable, unselected or already applied draft. |
| Reviewable → apply | Owner with current version, digest and required acknowledgement | Save the reviewed records and receipt atomically. No payment or acceptance. | Reject conflicting revision, evidence or link. Repeat the same valid request safely after a lost response. |
| Schedule-only receipt → continue | Owner | Create a linked draft to add missing prices. Preserve earlier phases and tasks. | Reject a second budget or an ineligible receipt. |
| Eligible receipt → register signed agreement | Owner with proof, signature date, due date and required visibility acknowledgement | Store a versioned external agreement. Installment scheduling remains a separate action. | Reject a changed budget or parties, a conflicting proposal, or a repeat acceptance under a new request. |
| Existing approved agreement → import amendment | Owner after preview | Prepare a separate draft change order. Preserve the original baseline. | Require the separate change-order decision flow before updating agreed terms. |
| Unapplied draft → discard or expire | Owner or cleanup | The draft becomes unavailable. Applied records survive. | A stale discard cannot delete a newer draft. |

**Permission distinction.** The operator key `contract.draft` allows conditional private preparation. The key `contract.apply` routes the owner to review and has no authority to commit the plan. The owner endpoint `POST /api/contracts/:id/apply` performs that commit. The key `contract.accept` is reserved for people. Separate these bindings even when an event and a capability share a name.

### Example from the implemented workflow

The [contract declarations](../spec/workflows/contracts.ts) keep the rule separate from its transition descriptions and bindings. [CON-004](specs/contracts.md#con-004) links the rule to the owner endpoint and the handoff path.

```ts
{
  id: "CON-004",
  rule: "Pi can prepare or forward a private draft. Only an owner can apply the plan. Applying writes a receipt without registering acceptance or posting money.",
  transitions: ["prepare", "handoff", "apply", "schedule"],
  success: ["handoff-tool", "expiry", "signed", "guest"],
  rejection: ["handoff-tool", "guest"],
  browser: ["handoff", "new-job"],
}
```

The effects are assertions about what changed. The application never executes the declarations.

### Independent acceptance examples

Use [the synthetic contract](../e2e/fixtures/contract.pdf), a fixed clock and isolated projects. Reuse [the route tests](../tests/operator-contracts.test.ts), [operator handoff](../e2e/audit/operator.spec.ts) and [contract browser cases](../e2e/audit/contracts.spec.ts). Check the following outcomes explicitly.

1. **CON-001 · Source privacy.** A staged PDF creates no live project. Local reading makes no model call. For consented external text extraction, inspect the outgoing fixture request and ensure excluded pages and PDF bytes are absent. The guest cannot download the contract.
2. **CON-002 · Exact mapping.** The three phases preserve the overlap and gap and map to 8,000,000 centavos on the fixture. Missing cost remains unknown. Detail rows replace the subtotal. The internal ceiling stays private.
3. **CON-003 · Discrepancy.** A one-cent difference blocks budget application. Schedule-only application and later completion do not duplicate tasks or phases.
4. **CON-004 · Authority.** Draft preparation and handoff make no live business change. A successful owner application writes a receipt and the selected records without registering acceptance or posting money.
5. **CON-005 · Concurrency.** Change the workspace, annex bytes or client link after preview. Reject the stale action and preserve the intervening edit. Separate the acknowledgement for a visible change from ordinary approval.
6. **CON-006 · Atomicity.** Inject failure while storing the receipt. Verify workspace, event, file and receipt rollback. Retry successfully, then replay the identical request. Observe one business effect.
7. **CON-007 · Commercial lifecycle.** Only an eligible, unchanged imported version can be registered as signed. A 20% deposit on the fixture suggests R$ 16.000,00. An installment suggestion never proves receipt of funds.
8. **CON-008 · Retention.** Cover draft expiry, discard, restart and backup restoration. Preserve applied receipts. Exclude pending documents, active sessions, links and operator grants from the restored installation.

Compare the business records and public projection appropriate to each action. A private draft may legitimately update private storage or an operator receipt. Avoid assuming every private action leaves the entire database byte-for-byte unchanged.

## 4. Extend coverage in risk order

Begin with the verified inventory of 128 capabilities, 61 distinct owner command names, 75 HTTP method and path pairs and 18 owner pages. The capability ceilings are 31 reads, 50 reviewed, 24 eligible for conditional automation, 20 human and 3 internal. Compute fresh totals on each change. A new feature should be able to increase the totals with an explicit classification.

| Area | Specify first | Evidence to require |
| --- | --- | --- |
| Operator and permissions | Manual and scheduled triggers, reads, selected evidence, review, cancellation, stale versions, provider changes, limits and shadow mode | Allowed and disallowed examples for every conditional action. Revoke between preview and commit. Block automatic application of a mixed batch or a visible change on a live link. |
| Existing investigations | Payment, delivery, progress and follow-up runs, import to inbox and subsequent confirmation | Keep the separate [investigation statuses](../src/agent/contracts.ts) and [operator statuses](../src/operator/types.ts). Verify that a ready investigation alone posts nothing. |
| WhatsApp and procurement | Source selection, quotes, supplier, order, partial or full receipt, stock, returns and matching costs | An accepted receipt updates the expected inventory once. Reusing the same message across partial and full variants cannot double-count it. Ambiguity requires review or refusal. |
| Saldo and accounting | Posted movement, candidate obligation, unique match, settlement, reversal, transfers and duplicates | A WhatsApp claim alone cannot settle a bill. Verify both directions, splits, wrong project, stale balance, duplicate bank ID and the exact expense threshold. |
| Projects, schedule and labor | Project dates, phase windows, task dependencies, progress, assignments, day logs and wages | Validate dates and dependency order. Distinguish a progress change from a task edit. Check downstream schedule and financial consequences. |
| Commercial and client access | Prices, proposal versions, amendments, explicit decisions, public links, attachments, notes, warranties and handover | Only an authorized decision on the intended version changes agreed terms. Verify guest access, revocation and private-field exclusion. |
| Installation and recovery | Sessions, settings, credentials, collection, connector availability, file retention and backups | Verify loss of authority after revocation, expired evidence, recoverable interruptions and stripped credentials or grants on restore. |

Catalog every page and its business actions, including authenticated operations that bypass the normal command dispatcher. Treat navigation and display preferences as UI-only where appropriate. Map the generic command route to individual commands and the operator request route to its allowed tool set. Counts alone cannot establish equivalence between owner and operator actions.

For external effects, identify the boundary, minimum outgoing data, who authorizes it, what counts as success, what survives cancellation and when a retry is safe. Separate local parsing, model calls, WhatsApp collection, Saldo reads, file downloads and posting to the local ledger. Never promise that rolling back SQLite retracts a provider request.

## 5. Pull request sequence

Each change is independently reviewable. The first two are the pilot. Start the remaining domain work only after the pilot demonstrates that the checks catch a real class of mistake.

| PR | Deliverable | Merge criterion |
| --- | --- | --- |
| 1. Foundations | Brief, vocabulary, declaration schema, read-only inventory collector, checker and deliberately invalid examples | Fresh inventory matches the current report. Duplicate IDs, missing references, invalid classifications, unreachable states and unintended dead ends are detected. No production dependency on specs. |
| 2. Contract workflow | Complete first workflow, eight requirements, route and browser evidence, generated workflow page | The synthetic contract passes. A deliberately broken owner-only boundary, stale approval or missing negative case fails the correct check. Revert deliberate defects before merge. |
| 3. Authority | Map all capabilities, reads, command variants, tool exposure, approval rules, scheduled runs and original investigations | Every key is classified. All 24 conditional actions have mode and evidence checks. Prove a grant change or mixed decision prevents an unauthorized commit. |
| 4. Field operations | WhatsApp intake, deliveries, inventory, suppliers, planning, team and site records | Trace a source to its allowed effects. Show that retries and conflicting records cannot duplicate a receipt or falsely complete a task. |
| 5. Finance | Saldo, expenses, invoice matching, settlement, split, transfer, reversal and reporting | Exercise review and automatic paths against independent centavo fixtures. Duplicate and ambiguous inputs never cause an automatic payment. |
| 6. Commercial decisions and remaining surfaces | Proposals, changes, client portal, attachments, handover, owner settings, recovery and remaining page actions | All registered methods, commands, capabilities and owner pages resolve to a workflow or a documented non-business classification. Active client links and guest downloads have explicit privacy checks. |
| 7. Enforcement and handoff | Enforce all mapped areas in CI, document the authoring process, record measured costs and unresolved product questions | Clean checkout reproduces reports, existing checks pass, omissions fail the intended job and no critical requirement is represented only by prose. |

**Planning estimate.** Allow 2–4 engineering days for the first two PRs and reassess using the measured time to map, test and review a workflow. A provisional budget of 2–4 engineering weeks for the whole phase assumes the existing tests can be reused extensively. Track runtime bug fixes separately. After PR 3, the field and finance work can proceed in parallel using the same vocabulary and evidence format.

## 6. CI and evidence

Implement the proposed commands in [package.json](../package.json). Extend TypeScript and Biome includes to cover the new files. Keep the existing [workflow](../.github/workflows/ci.yml) and both mutation thresholds.

1. **Structural checks.** Run `npm run specs:check` after `npm run inventory -- --check`. Validate references, exact route and command bindings, role and effect classifications, graph reachability, declared terminal states and required evidence IDs. Use a deterministic in-memory application. No network, credentials, wall-clock timestamps or updates to tracked files.
2. **Documentation drift.** `npm run specs:write` explicitly regenerates sorted Markdown with diagrams, links and the scope table. Check mode compares bytes and reports discrepancies. Never overwrite authored requirements. The existing capability inventory remains generated from the runtime registry.
3. **Executed evidence.** Use stable case IDs on existing Vitest and Playwright cases. Keep normal terminal output and add machine-readable reports under ignored `reports/specs/`. Associate the expected project, test file and case ID with each reference. Distinguish parameterized cases. A title containing a rule ID alone cannot show that the case executed.
4. **Result checks.** After both suites run, `npm run specs:evidence` reads fresh reports from the same CI run. Fail if a mandatory case is absent, skipped, unexpectedly duplicated or failed. Require explicit assertions about observable state after rejection, including absence of writes. Use fixture-based tests of the checker itself to prove that stale reports and skipped cases cannot pass.
5. **Keep feedback useful.** The report distinguishes an inventory entry, a modeled transition and a passing example. Report each gap with its workflow ID, source and expected correction. Include only synthetic fixture IDs and sanitized outcomes. No PDF content, bank references, session tokens, project names or provider payloads in committed reports.
6. **Roll out by area.** For the pilot, enforce complete evidence for contracts and report unmapped legacy areas separately. New surfaces must be classified immediately. Expand the enforced scope at each merge. Any temporary exception needs a reason, responsible maintainer and expiry. Do not exempt owner authority, money movement or guest privacy from an enforced scope.

Keep the normal unit, browser, audit and mutation jobs. Do not run the full browser suite twice to collect evidence. The mutation sandboxes currently exclude `docs/`. Keep documentation comparison outside Vitest and keep machine-readable fixtures available in those sandboxes. Measure added runtime on the same runner. Target under 30 seconds for metadata and report checks combined, excluding real test time. Revisit the design if maintaining a rule requires editing copies of the same policy in multiple places.

### What the checks can establish

| Deliberate change | Expected signal |
| --- | --- |
| Remove a destination state, capability reference or route | Structural checker identifies the broken edge or binding. |
| Make a registered human decision available in the model tool schema | An independent tool exposure test fails even if a regenerated inventory looks consistent. |
| Accept a stale preview or allow a duplicated financial effect | An application test detects incorrect records, balances or event count. |
| Hide or skip a required browser case | Evidence check reports the missing execution. |
| Change the generated report by hand | Read-only drift check fails with a regeneration instruction. |

Graph reachability cannot prove that a guard is satisfiable. A passing example cannot prove every possible sequence. Phase 1 connects authored claims to real executions and makes uncovered cases visible. Phase 2 may generate additional paths and boundary inputs from these declarations.

## 7. Maintenance, rollback and completion

For each feature, update the requirement first, identify the actor and effects, add or link a failing example, change the implementation, regenerate the report and review the behavior and permission diff. A discrepancy between current behavior and the intended requirement is a product decision or a defect. Record it explicitly and fix it in a separate reviewed change. Do not silently change financial or authorization semantics to make the report green.

If the pilot creates more work than it saves, keep the independent tests and the inventory improvements, remove the new checking step and revert the development-only declarations. No data migration or change to live permissions should be needed.

**Phase 1 is complete when** every current surface has an accountable classification, every consequential workflow identifies authority and side effects, each high-risk transition has an executed success and refusal or recovery example, and every human-only or internal capability has evidence that the model cannot invoke it. UI-facing critical paths require browser evidence. External calls require fixture-based consent and failure checks. A clean checkout must reproduce the reports and pass the existing validation loop.

The Phase 2 decision should use measured gaps. Pick a workflow with expensive manual coverage and compare generated paths against its existing tests. A proposal to run actual Pronto code, introduce another database or adopt another UI framework requires a separate evaluation.
