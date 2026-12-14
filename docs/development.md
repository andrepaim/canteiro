# Developing Canteiro

[Delivery plan](PLAN.md) · [Operations](deployment.md) · [Work Ledger provenance](../vendor/work-ledger/README.md)

## Reproduce the checks

Use Node 22.23.1 from `.mise.toml` and `mise.lock`, or install that release directly. With a fresh checkout, run the following commands.

```bash
npm ci
npx playwright install --with-deps --only-shell chromium
npm run check
npm run mutate
npm audit --omit=dev
```

Use `npx playwright install --only-shell chromium` if browser system dependencies are already installed. `npm run check` runs Biome, strict TypeScript, Vitest, Vite and the Chromium scenarios. `npm run format` formats source and tests. Run `npm run build` before testing UI changes or starting the server. Restart the process after server changes.

[GitHub Actions](../.github/workflows/ci.yml) runs on pushes to main, pull requests and manual dispatch. The app job builds with a clean dependency install and runs the browser tests on Linux. A parallel job runs Stryker against **src/domain/common.ts and src/domain/portal.ts**. The mutation gate is 100% for those two files. It covers currency parsing and formatting, civil dates, validation boundaries and the allowlist of client-visible data. TypeScript rejects invalid mutations before scoring. Other modules have domain, integration and browser tests. The test suite uses fixtures and mocked external services.

The browser suite starts a fresh local server on port 4367. Set `CANTEIRO_TEST_PORT` to choose a different port. One worker serializes tests against a single demonstration workspace. Scenarios create separate projects or use the seeded Pinheiros project. A separate test starts a password-protected server on a system-assigned port using a temporary data directory and restarts it. The [layout test](../e2e/layout.spec.ts) checks every contractor page at five widths on active and delivered jobs. A viewport test cannot verify a phone's camera hardware or microphone permissions.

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
