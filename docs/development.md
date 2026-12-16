# Developing Canteiro

[Delivery plan](PLAN.md) · [Operations](deployment.md) · [Work Ledger provenance](../vendor/work-ledger/README.md)

## Reproduce the checks

Use Node 22.23.1 from `.mise.toml` and `mise.lock`, or install that release directly. Install the [isolated PDF readers and Portuguese OCR data](extraction.md#instalação-no-servidor) on Linux. With a fresh checkout, run the following commands.

```bash
npm ci
npx playwright install --with-deps --only-shell chromium
npm run check
npm run mutate
npm run mutate:agent
npm audit --omit=dev
```

Use `npx playwright install --only-shell chromium` if browser system dependencies are already installed. `npm run check` runs Biome, strict TypeScript, inventory and behavior checks, Vitest, Vite, both Chromium projects and evidence verification. `npm run format` formats source and tests. Run `npm run build` before testing UI changes or starting the server. Restart the process after server changes.

[GitHub Actions](../.github/workflows/ci.yml) runs on every pull request, pushes to main and manual dispatch. New commits cancel the previous run for the same ref. The `check` job installs the locked dependencies, repeats those checks and audits production dependencies. Two parallel Stryker jobs enforce a 100% score for the targeted modules. One checks [currency and dates](../src/domain/common.ts) and [client visibility](../src/domain/portal.ts). The other checks the [agent scheduling policy](../src/agent/schedule.ts), [operator authorization](../src/operator/authorization.ts) and [calculation permissions](../src/operator/computationAccess.ts).

### Behavior specifications

Start with the [behavior map](specs/index.md) and [authoring guide](../spec/brief.md). Check the live capability inventory with `npm run inventory -- --check`. Run `npm run specs:check` to validate transitions, authorization, references and generated pages without launching browsers. Regenerate an intentional change using `npm run inventory` and `npm run specs:write`, then review the diff.

Use `npm run check` for the full evidence run. It collects results during the usual test runs. A focused `npm test` or `npm run test:e2e` still works for debugging. Only the evidence reporters can satisfy the final check. Keep their local files under the ignored `reports/specs/` directory.

### Browser scenarios

Run `npm run build` first. Use `npm run test:e2e` to run all 76 scenarios, or select a Playwright project.

| Command | Coverage |
| --- | --- |
| `npm run test:e2e -- --project=app` | 20 existing scenarios, including [five viewport widths](../e2e/layout.spec.ts), [restart and concurrent edits](../e2e/restart.spec.ts) and [PIX investigations](../e2e/agent.spec.ts) |
| `npm run test:e2e -- --project=audit` | 56 isolated scenarios in [e2e/audit](../e2e/audit) |
| `npm run test:e2e -- --list` | List every case without opening a browser |

The app project uses one worker to serialize tests that share the demo on port 4367. Override the port with `CANTEIRO_TEST_PORT`. Each audit test starts a separate loopback server on a system-assigned port. This lets Playwright run independent cases concurrently without sharing project records. The private servers use temporary data directories and synthetic credentials. No live WhatsApp, Saldo or OpenAI account is required.

| Additional scenarios | Cases |
| --- | ---: |
| [Settings, concurrent edits and recovery after a failed save](../e2e/audit/settings.spec.ts) | 7 |
| [History, materials, handover, attachments, client access, mobile navigation, calendar and portfolio](../e2e/audit/operations.spec.ts) | 9 |
| [Expenses, change orders and proposal pricing](../e2e/audit/commercial.spec.ts) | 4 |
| [Assistant shortcuts, Saldo imports and field reports](../e2e/audit/inbox.spec.ts) | 3 |
| [Unified assistant, verified results, recovery, scheduled reads and mobile editors](../e2e/audit/assistant.spec.ts) | 10 |
| [Independent authenticated sessions](../e2e/audit/sessions.spec.ts) | 3 |
| [Agent investigations, permissions, duplicate requests and scheduling](../e2e/audit/agent-fields.spec.ts) | 7 |
| [Contract import, client visibility, installment review and private costs](../e2e/audit/contracts.spec.ts) | 3 |
| [Operator permissions, reviewed and automatic changes, PDF handoff](../e2e/audit/operator.spec.ts) | 4 |
| [WhatsApp PDF consent and private filing](../e2e/audit/intake.spec.ts) | 1 |
| [Schedule delay and dependency cycle rejection](../e2e/audit/field.spec.ts) | 1 |
| [Invoice matching and bank evidence permissions](../e2e/audit/invoices.spec.ts) | 2 |
| [Saldo transfer and incoming payment review with a public link](../e2e/audit/settlements.spec.ts) | 2 |

Two scheduler scenarios run across the server's real one-minute interval. They check that a paused workspace stays idle and an enabled one prepares a suggestion without importing or paying anything. To debug a failed local run, open its trace with `npx playwright show-trace <path-to-trace.zip>`. Browser emulation cannot verify phone camera hardware or microphone permissions.

## Runtime

```mermaid
flowchart LR
  O[Contractor] -->|Owner cookie| S[Fastify]
  C[Client] -->|Project token| P[Published report and decisions]
  P --> S
  S --> D[Commands and validation]
  D --> W[Planning and site records]
  D --> F[Financial rules and Work Ledger]
  D --> I[Suggestion review]
  W --> DB[(SQLite)]
  F --> DB
  I --> DB
  S -->|Selected period| R[Read-only WhatsApp and Saldo]
  S -->|Owner settings| A[(Separate credentials database)]
  S -->|Explicit pairing and sync| B[wacli and Saldo CLI]
  S -->|Optional, with consent| M[OpenAI]
```

- The browser entry is [src/main.tsx](../src/main.tsx). The owner selects a job and page. The guest application requests only the published report and sends an explicit decision for a named version. Printing a proposal uses a separate client document.
- [src/server/app.ts](../src/server/app.ts) checks host, origin, sessions and project tokens. [src/domain/portal.ts](../src/domain/portal.ts) constructs the client report. The file endpoint checks each request against the project's currently published attachments.
- [src/server/storage.ts](../src/server/storage.ts) keeps a single versioned JSON workspace, a revision log, file blobs and hashed access credentials. Each business command runs under an immediate SQLite transaction. A stale revision gets HTTP 409. A retry with the same operation key returns the prior selection. Keep keys stable when retrying a request. The event log records who changed which project and when. It is not a full event store.
- [src/domain/workspace.ts](../src/domain/workspace.ts) routes validated owner commands to planning, finance, assistant and site modules. Project status and task completion are distinct. Physical progress uses planned task duration. The financial projection uses integer centavos, committed costs, incurred costs and payments.
- [src/connections](../src/connections) holds installation settings, scoped pairing operations and Saldo diagnostics. Project links identify group members by exact ID. The credentials database is separate from the workspace backup. The integration browser test runs a private server with only fixture executables on PATH and simulated OpenAI responses.
- [src/intelligence](../src/intelligence) keeps previews separate from confirmed changes. Connectors run on the server. The model receives only a selected request and its documented context. ChatGPT access and refresh tokens stay on the server.
- [src/server/backup.ts](../src/server/backup.ts) copies the live SQLite database, clears sessions and project links from the copy and checks integrity. The database is designed for a single company and server process. Larger installations should measure workspace size, response times and concurrent edits before changing the storage model.

[ChatGPT sign-in](../src/connections/chatgpt.ts) follows the [local OAuth flow](https://developers.openai.com/siwc/token-sharing-open-source/sign-in). The callback receives a code on the existing loopback port. Only the originating owner session can finish the exchange. [Plan requests](../src/connections/plan.ts) use the account catalog and require a completed Responses stream. [Session tests](../tests/chatgpt.test.ts) generate ephemeral signing keys and simulate consent, refresh, revocation and scope changes. The [ChatGPT sign-in logo](../public/chatgpt-logo-white.svg) comes from [OpenAI’s button assets](https://developers.openai.com/assets/siwc/sign-in-buttons/chatgpt-logo-white.svg).

## Acceptance coverage

| Area | Reproducible checks |
| --- | --- |
| Portfolio, authentication, restart and access control | [HTTP](../tests/app.test.ts), [SQLite](../tests/storage.test.ts), [fresh install](../e2e/restart.spec.ts) |
| Plans, scheduling and site resources | [Calendar](../tests/planning.test.ts), [resources](../tests/planning-resources.test.ts), [browser](../e2e/planning.spec.ts) |
| Pricing, approvals, payments, reimbursements and projections | [Domain](../tests/finance.test.ts), [browser](../e2e/finance.spec.ts) |
| Local assistance and optional integrations | [Review](../tests/intelligence.test.ts), [service fixtures](../tests/intelligence-services.test.ts), [browser](../e2e/intelligence.spec.ts) |
| Connection settings, identity, joint review and backups | [Privacy](../tests/connections.test.ts), [WhatsApp](../tests/pairing.test.ts), [Saldo](../tests/saldo-settings.test.ts), [analysis](../tests/analysis.test.ts), [browser](../e2e/connections.spec.ts) |
| Publication, photos, warranty, acceptance and client decisions | [Domain](../tests/domain.test.ts), [site](../tests/site.test.ts), [browser](../e2e/site.spec.ts) |

For a first trial, follow the [pilot checklist](usage.md#piloto). Only use invented examples in public issues, screenshots and CI logs.

## Unified assistant

Set `CANTEIRO_UNIFIED_ASSISTANT=1` before starting the server. Follow the [deployment and rollback guide](deployment.md#assistente-unificado). A local question needs no provider. For a manual Pi turn, also enable the agent, configure a provider and grant only the required reads on the selected project.

The [browser adapter](../src/application/assistant/owner.ts) and [Pi computations](../src/operator/computations.ts) use shared calculation functions. To add a computation, declare its sections and prerequisites in [calculationGrants](../src/operator/calculationGrants.ts), implement a strict input schema and an authorized projection, and register the handler. Keep numerical output in the trusted result card. The server reconstructs cards from validated calls when the business day, revision and permissions still match. Never treat a result ID as evidence of a payment or as authority for a write.

Extend [AST-001 through AST-009](specs/unified-assistant.md), verify the full provider input budget, and test what the provider actually receives with a hidden-record fixture. Run `npx playwright test e2e/audit/assistant.spec.ts` after building to check the unified UI against an isolated server. These tests cover scripted model behavior. A paid provider pilot requires separate consent.

## Pi agent

Read the [refactor plan](pi-agent-refactor.md), [operator settings](deployment.md#agente-opcional) and [contractor instructions](automation.md#agente-da-obra). The agent and its scheduler default off. Pi is a server dependency. Run commands with the project's pinned Node version.

### Application boundary

The application owns the project and all confirmed changes. [Inbox](../src/inbox/model.ts) handles proposals, edits and approvals. The former intelligence paths re-export the local modules for compatibility. [Collection](../src/automation/collect.ts) commits the queue before requesting any optional model work. A failed investigation leaves the owner free to work locally. [Boundary tests](../tests/agent-core-boundaries.test.ts) follow runtime imports from the application and browser entry points.

[Agent routes](../src/agent/routes.ts) use the server's existing owner session and origin checks. Read a project's capabilities, permissions, today's usage and recent runs with `GET /api/agent?projectId=…`. A POST to `/api/agent/settings` binds the opt-in to the displayed account, model, project links and automation rules after a two-request synthetic probe. A POST to `/api/agent/runs` takes a project, current revision, binding, UUID request key, task, selected references and explicit consent. The server constructs the actual evidence from its queue. Check a run through `GET /api/agent/runs/:id?projectId=…` and post to its `cancel` or `import` subresource. Import only accepts a project, current revision and an optional request to prepare a separate delivery reminder.

[The harness](../src/agent/harness.ts) creates a fresh investigation and loads [Pi](../src/agent/runtime/pi.ts) on demand. The adapter uses Pi agent core and Pi AI events with Canteiro's [account-bound Responses transport](../src/agent/providers.ts). It accepts completed tool calls and replays encrypted continuation items in memory. It has no coding tools or provider auto-discovery. Production limits per investigation are 60 seconds, four request attempts including authorization retries, eight tool calls, 32 KiB per request and 2,048 output tokens per response. The watchdog, owner cancellation and policy checks can stop a run. Failed or uncertain completions require explicit manual retry. The daily quota counts investigations, not money. Provider usage totals are available only when reported.

[Evidence projections](../src/application/evidence.ts) return temporary handles and limited, filtered context. [Tools](../src/agent/tools.ts) validate reads and an in-memory finding. All relevant reads are required for a positive suggestion. [Review](../src/application/review.ts) reconstitutes the candidate from the original evidence. A bank statement anchors the financial fields. The owner may edit the target. Payment context points to selected messages while available. A second review action is required to post a payment, add stock, update progress or create an open follow-up.

[Jobs](../src/agent/jobs.ts) use the existing minute timer. Scheduling requires both server switches, a per-project grant, an interval, automatic analysis permission, fresh source sync and an eligible unshared queue. The worker processes one investigation at a time. Per-project quotas use the São Paulo day. A hash of the primary evidence prevents automatic repeat billing on unrelated workspace changes. A separate snapshot hash invalidates mismatched findings. Concurrent workspace changes stop an in-flight run. An owner can import an unchanged finished finding at a newer workspace revision after local revalidation. No database transaction spans a model call.

[Private tables](../src/agent/repository.ts) hold authorizations, leases, deduplication keys, short-lived findings, usage and activity. A restart interrupts unfinished manual work and abandons in-flight leases. Queued scheduled work is rechecked. Owner import and marking the run imported share one immediate SQLite transaction. Source expiry and cancellation remove temporary findings. Keep one process per installation. Backup copies preserve imported records while removing grants and pending work.

### Operator and document import

The [operator](../src/operator/routes.ts) and [contract wizard](../src/operator/contractRoutes.ts) register authenticated routes alongside the existing investigations. Private grants, runs, receipts and temporary imports use the workspace database. [Backup](../src/server/backup.ts) strips temporary work and permissions. Existing investigations reserve scheduled evidence first, followed by eligible operator requests, then conventional triage.

When adding an action, update the [registry](../src/operator/registry.ts), its query or proposal schema, effect classification and policy tests. Run `npm run inventory` and inspect the [generated report](operator-registry.md). CI builds an in-memory server and compares the registered routes and capability metadata to this report. See the [implementation map](operator-agent.md#implementation-on-this-branch) for the pilot gates and boundaries.

### Reproducing validation

- Run `npm run check` on a clean install. [Browser scenarios](../e2e/agent.spec.ts) use isolated data, local connector fixtures, synthetic responses and a real Pi loop. The real sign-in, live provider and real contacts are outside CI.
- Run `npx vitest run tests/agent-evaluation.test.ts` to replay eight labeled payment cases. The scripted provider picks the first bill even with contradictions. This measures deterministic validation under bad suggestions. It cannot estimate model accuracy or human review time.
- Run `npm run mutate` for the existing currency, date and portal gate. Run `npm run mutate:agent` for the separate scheduling, approval, visibility and duplicate protection gate. The latter uses the dedicated policy fixtures and writes `reports/mutation/agent.json`.
- For the live pilot, obtain consent and a budget before enabling the test account. Use manual mode first. Compare the same authorized cases, log correct and wrong links, abstentions, corrections, review times and provider usage, and apply the [release gates](pi-agent-refactor.md#8-release-and-rollback). Keep the scheduled switch off until the pilot meets those gates. Disable new work and preserve confirmed records if the pilot fails.
