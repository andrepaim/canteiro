<div align="center">
  <img src="public/marca.svg" width="84" height="84" alt="Canteiro">
  <h1>Canteiro</h1>
  <p><strong>Self-hosted renovation management software with a built-in AI agent.</strong></p>
  <p>Manage estimates, schedules, materials, cash flow and client approvals in one place. Let the agent turn WhatsApp updates into job records, match payments to bills and follow up on outstanding orders.</p>
  <p>Built for Brazilian renovation contractors. You control what the agent can see and do on each job.</p>
  <p>
    <a href="https://github.com/andrepaim/canteiro/actions/workflows/ci.yml"><img src="https://github.com/andrepaim/canteiro/actions/workflows/ci.yml/badge.svg?branch=main" alt="Build, tests and mutation testing"></a>
    <img src="https://img.shields.io/badge/Node.js-22.23.1-19654A" alt="Tested with Node.js 22.23.1">
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-172936" alt="MIT license"></a>
  </p>
  <p><a href="#try-the-demo"><strong>Try the demo</strong></a> · <a href="#the-agent-in-action">See the agent in action</a> · <a href="#self-host-canteiro">Self-host Canteiro</a> · <a href="docs/usage.md">Guia em português</a></p>
</div>

![The Pinheiros dashboard shows 42% progress, six scheduled phases, an overdue tile order and a change awaiting approval.](screenshots/pinheiros.png)

## Run a renovation with Canteiro

On the Pinheiros job, work is 42% complete. A tile order is late and the client still needs to approve a change. From the dashboard you can check the order, see which phases are coming up and review the change with the client.

| Part of the job | What you can do |
| --- | --- |
| Estimates and contracts | Price labor and materials, print proposals and import a signed contract. |
| Planning | Schedule overlapping phases, assign crews and track progress. |
| Site operations | Order materials, record partial deliveries and keep a site diary. |
| Finances | Track bills and payments, reconcile bank entries and forecast cash flow. |
| Client approvals | Publish selected updates and let clients decide on changes through a private link. |
| AI agent | Ask questions across these records, review proposed changes and automate routine work. |

You can manage the entire job with AI switched off. The [local demo](#try-the-demo) lets you try it with fictional projects.

## The agent in action

### Ask about deadlines and cash flow

In **Assistente → Perguntar**, ask *O que vence até sexta?* (“What’s due by Friday?”). On the Santos job, Canteiro finds a task at 15% completion and a **R$ 1.250,00** crane rental bill.

Follow up with *Compare isso com o caixa dos próximos 30 dias.* (“Compare that with the next 30 days of cash flow.”) The agent uses the previous question and Canteiro’s cash flow calculation to show that **the forecast already includes the crane rental**.

![Two questions in the same conversation, with deadlines and a 30-day cash forecast from a scripted provider.](screenshots/assistant-computed.png)

Common questions run in your browser, even with AI off. The agent uses the [same calculations](src/application/assistant) as the app. If it can only see tasks, it tells you that its answer leaves out bills.

### Delegate a delivery follow-up

> “Entreguei 20 dos 40 sacos. O restante chega sexta.”
>
> *I delivered 20 of the 40 bags. The rest arrive Friday.*

Your cement supplier sends this on WhatsApp. With access to the message and your orders, the agent can match the delivery to an open purchase order. You can review two proposals separately.

- **Record the delivery.** Approve it and 20 bags go into stock. The other 20 stay on order.
- **Track the remaining 20 bags.** Confirm Friday’s date and save a reminder to check the second delivery.

You can also ask for a change directly. In **Assistente → Perguntar**, select **Preparar alterações** and enter *Registre no diário que a pintura começou* (“Log that painting has started”).

![The operator proposes a diary entry with Publicar set to Não. The owner can approve, edit or discard it.](screenshots/operator-review.png)

Choose **Ajustar proposta** to edit the text or **Descartar proposta** to discard it. **Aprovar e aplicar** saves the entry in **Diário de obra**. It stays private until you publish it.

[Enable the agent and try this request](#enable-the-ai-agent).

### Automate partial deliveries

Suppose you trust this supplier to report small deliveries. Set a limit of **25 units and R$ 650,90** per partial delivery and keep full deliveries subject to approval.

![Full delivery requires approval. Partial delivery has quantity and spending limits, with test mode still forcing review.](screenshots/operator-permissions.png)

With test mode off, the 20 bags can go straight into stock if the supplier and order match and the cost and daily totals stay within your limits. When the last 20 arrive, completing the order still requires your approval. [How Canteiro checks deliveries and payments](#when-a-message-or-bank-entry-arrives)

## Try the demo

Use Node.js **22.23.1** and npm. The interface is in Brazilian Portuguese. The demo runs locally with fictional records. It needs no account or API key and blocks live connectors and model calls. To use AI, follow the [private setup](#self-host-canteiro) after building.

```bash
git clone https://github.com/andrepaim/canteiro.git
cd canteiro
npm ci
npm run build
npm run demo
```

Open [127.0.0.1:4331](http://127.0.0.1:4331) and choose **Reforma em Pinheiros**.

1. Open **Assistente → Perguntar** and ask *O que vence até sexta?* Canteiro calculates the answer in your browser. [See an example on another job](screenshots/assistant-local.png).
2. Open **Área do cliente → Gerar link → Abrir como cliente** to see a pending change from the client’s side.
3. For *Nicho iluminado no banheiro*, choose **Aprovar → Confirmar decisão**. Refresh the contractor tab. The change adds **R$ 2.850,00** and **three days**. The contract total rises from R$ 130.271,40 to R$ 133.121,40.

<details>
<summary><strong>Starting a job without a contract?</strong></summary>

Create a project in **Minhas obras**. Open **Assistente → Criar plano** and try *Pintar 36 m² de parede na sala e trocar 3 tomadas*. Review the quantities, labor rates and phase dates before applying the plan. Set client prices in **Orçamento** and print a proposal with internal costs kept private.

</details>

The demo grants automatic access to anyone who can reach it. Use fictional data only. Stop the server to discard changes.

## From contract to handover

### Turn a contract into a schedule

Start with this [sample PDF](e2e/fixtures/contract.pdf). The importer works with the agent disabled. Text extraction and OCR run locally. Sending selected page text to a model requires separate consent. Install the [isolated PDF and OCR readers](docs/extraction.md) on the Linux server first.

1. Choose **Nova obra por contrato** for a new job or **Arquivos → Importar contrato** for an existing one. Select the PDF and use **Ler contrato**. Check the page references and correct any uncertain dates or amounts.
2. Choose **Conferir alterações**. Compare the phases, the client price and the effect on the client report. If the line items disagree with the total, correct the difference or import only the schedule.
3. Check the acknowledgment and choose **Aplicar alterações**. Open **Cronograma** to see the overlapping phases and **Orçamento** to check the prices.

| Before applying · owner preview | After applying · project calendar |
| :---: | :---: |
| [![The preview separates the R$ 80.000,00 price, payment forecast and three phases.](screenshots/contract-preview.png)](screenshots/contract-preview.png) | [![The calendar preserves two days of overlap between demolition and installation, then a gap before finishing.](screenshots/contract-schedule.png)](screenshots/contract-schedule.png) |

In this example, installations begin on 4 September while demolition runs through 5 September. The three phases total **R$ 80.000,00**. A 20% deposit gives a forecast of **R$ 16.000,00**. Recording the signed agreement, scheduling installments and recording money received are separate steps.

### Track costs and share progress

Back on the Pinheiros job, open **Financeiro**. The client paid R$ 52.108,56 and the contractor paid out R$ 42.242,00, leaving **R$ 9.866,56**. The dashboard shows R$ 46.200,00 in costs because it includes unpaid work and materials.

<p align="center">
  <img src="screenshots/phone.png" width="31%" alt="Owner dashboard with progress, costs and margin on a phone">
  <img src="screenshots/diary.png" width="31%" alt="Site diary with a published plumbing entry and a private supplier visit">
  <img src="screenshots/client.png" width="31%" alt="Client view with balance, progress and the bathroom niche decision">
</p>

Keep internal notes private, publish selected diary entries and attachments, then record handover, repairs and warranties. **Anyone with a valid client link can read the published report and decide on the versions offered there.** Set an expiry and revoke access in **Área do cliente** when sharing ends.

## Self-host Canteiro

Follow the [build steps](#try-the-demo) through `npm run build`. If the demo is running, stop it. Run `npm start` for a persistent workspace. Open [127.0.0.1:4330](http://127.0.0.1:4330) and use the password printed in the terminal, or set `CANTEIRO_PASSWORD` before starting. The server listens on loopback and stores data under `~/.canteiro` by default. Follow the [HTTPS and backup guide](docs/deployment.md) before sharing externally.

### Enable the AI agent

1. On the server computer, open [**Integrações → OpenAI → Continuar com ChatGPT**](docs/intelligence.md#entrar-com-o-chatgpt) and choose a model. See the same guide for existing API key configurations.
2. Restart the server with `CANTEIRO_AGENT=1 npm start`. Create or select a project.
3. In **Integrações → Permissões por ação**, set **Criar registro privado** to **Pedir aprovação**. Leave **Modo de teste** on.
4. In **Assistente → Perguntar**, select **Preparar alterações** and enter *Registre no diário que a pintura começou*. Review what will go to OpenAI and authorize the request. [Check the proposed entry](#delegate-a-delivery-follow-up) before saving it.

**Privacy and cost.** Authorized model requests can send selected text and project records to OpenAI and consume plan usage or credits. Cancelling cannot retract data already sent. Protect the workspace database and the separate credentials database. Backups include imported records and attachments, but exclude connector credentials, agent grants and temporary drafts. [Restore procedure](docs/deployment.md#backup-e-recuperação)

### Optional integrations

- **WhatsApp and Saldo.** Install the corresponding `wacli` and `saldo` tools. [Pair the phone, connect the account and choose sources](docs/intelligence.md#conectar-a-empresa-e-selecionar-fontes-por-obra).
- **Local voice transcription.** Install `uv`, run `npm run setup:voice` and [review transcripts](docs/intelligence.md#transcrição-local) before authorizing analysis.
- **Scheduled agent requests.** Also set `CANTEIRO_AGENT_SCHEDULED=1`. Configure the [project routine](docs/automation.md#investigação-agendada) and authorize scheduled access for each required operator permission. Collection, conventional AI analysis and Pi requests have separate switches.

## Agent permissions and automation

Questions are read-only. Select **Preparar alterações** to request changes. Before sending a question to an external provider, the assistant shows what it wants to share. You can remove the previous question or cancel. Earlier answers and attachments stay private unless you explicitly supply them. [Assistant walkthrough](docs/intelligence.md#assistente-unificado)

### What can the operator do?

The operator is the part of the agent that can query project records and propose changes. Its permissions start **off** for each project. The [generated registry](docs/operator-registry.md) lists 146 capabilities, including 18 individually configurable calculations. Each has a maximum permission level.

| Maximum level | Count | Example |
| --- | ---: | --- |
| Read | 49 | Look up orders from the selected project. |
| Review required | 50 | Propose a change to a phase for the owner to approve. |
| Automatic under conditions | 24 | Record a partial delivery within the authorized limits. |
| Human only | 20 | Register a signed agreement or approve a proposal. |
| Internal | 3 | Run scheduled collection or expire temporary work. |

Only the first three groups are configurable for the model. **Modo de teste** starts on and sends even eligible automatic changes to review. You can simulate a rule without contacting the model. A real request in test mode can still consume credits.

**Contract imports.** Grant **Consultar Arquivos** and **Importar contrato como rascunho** to prepare a selected project PDF locally. A separate grant, **Encaminhar contrato para aplicação**, lets the operator reopen a draft for your review. Only the owner can apply the plan or register a signed agreement. Check the signature yourself. [Contract walkthrough](docs/operador.md) · [Rules and tests](docs/specs/contracts.md)

### When a message or bank entry arrives

In **Integrações**, link a WhatsApp conversation or a Saldo account to the job. Under **Automação desta obra**, select the sources and choose **Buscar novidades**. Canteiro saves the evidence locally before any optional model analysis. To try the cement example, [enable delivery investigations](docs/automation.md#agente-da-obra) and select a message from the supplier’s linked conversation. If the provider is unavailable, you can still work through the inbox yourself.

If evidence is missing, Canteiro requires correction or refuses the action. If any action needs review, the **whole batch waits**. You can edit or discard it. If permissions or records have changed since the preview, start a fresh request.

**WhatsApp · verifying the cement delivery.** For automatic receipt, Canteiro checks the supplier, looks for a single matching order and verifies the quantity against the outstanding balance. It records the cost of the bags received and prevents the same message from counting twice. [Delivery rules](docs/specs/deliveries.md)

**Saldo · verifying a deposit.** A client’s “Paguei o sinal” message alone cannot settle a bill. Automatic reconciliation needs a posted bank entry and one exact eligible match. Incoming and outgoing payments have separate grants. A split or ambiguous amount needs review. If the change would affect a live client report, the owner must confirm it. Canteiro never initiates bank transfers or sends WhatsApp messages. [Reconciliation rules](docs/specs/reconciliation.md)

<details>
<summary><strong>See the linked sources and review inbox</strong></summary>

![The contractor maps a WhatsApp group and client contact to the Pinheiros project.](screenshots/connections.png)

![The inbox shows WhatsApp messages beside suggested changes for the owner to review.](screenshots/inbox.png)

</details>

## Architecture

Canteiro is a standalone application built on [Work Ledger](https://github.com/andrepaim/work-ledger). It runs as one Node.js server. React provides the owner interface and client portal. Fastify authenticates requests, and the application enforces the rules for schedules, records and money. The agent runs inside that same server using the [Pi runtime](https://pi.dev/).

```mermaid
flowchart TB
    owner["Contractor · React"] -->|Owner session| api["Fastify"]
    client["Client portal"] -->|Project link| api
    api -->|Direct actions| app["Application rules"]
    owner -->|Local question| calc["Shared calculations"]
    api -->|Authorized request| harness["Canteiro harness + Pi"]
    sources["WhatsApp · Saldo"] -->|Read only| queue["Local evidence queue"]
    queue -->|Authorized evidence| harness
    harness <-->|Tool calls| model["OpenAI model"]
    harness -->|compute with scoped records| calc
    calc -->|Facts and previews| owner
    harness -->|Proposed changes| policy["Permissions and review"]
    policy -->|Authorized changes| app
    app --> db[("SQLite · project records")]
    classDef core fill:#e6f4ef,stroke:#16775a,color:#113f34
    classDef agent fill:#fff1e8,stroke:#c24b18,color:#782d0d
    class app,db,api,calc core
    class harness,policy agent
```

- **Application.** Owner actions and authorized operator changes share [business commands](src/application/execute.ts). The [client report](src/domain/portal.ts) exposes a limited view of one project. The [payment ledger and connectors](vendor/work-ledger/README.md) come from Work Ledger.
- **Harness.** Canteiro builds the [allowed tools](src/operator/model.ts) for the current project. [Pi](src/agent/runtime/pi.ts) runs the conversation with the configured model. The operator can call `consult` for records, `compute` for permitted calculations and `submitFinding` for its final answer or proposals. It has no shell, browser control or direct database access.
- **Authority.** Canteiro checks the [policy](src/operator/policy.ts), previews the effects and [rechecks the batch](src/operator/routes.ts) before saving. A model response alone cannot change the ledger.

## How behavior is verified

The [behavior map](docs/specs/index.md) connects each registered owner page, command, capability and route to a workflow. For example, follow [CON-004](docs/specs/contracts.md#con-004) to see who can apply a plan and which tests check that doing so leaves payments untouched.

On each pull request, CI checks the map against the running application’s inventory, builds the app and verifies fresh Vitest and Chromium results for each rule. Run `npm run check` after the [developer setup](docs/development.md#reproduce-the-checks) to reproduce that check with fictional data and simulated providers. The [Pronto-inspired specifications](docs/pronto-phase-1.md) run during development. Production permissions come from Canteiro’s application code.

## Guides

| I want to… | Read |
| --- | --- |
| Run a renovation in Portuguese | [Da primeira obra à entrega](docs/usage.md) · [Pilot checklist](docs/usage.md#piloto) |
| Schedule crews, order materials and price work | [Planejamento e materiais](docs/planning.md) · [Orçamento e caixa](docs/finance.md) |
| Try a local question or prepare a plan from a brief | [Assistente e caixa de entrada](docs/intelligence.md) · [Example answer](screenshots/assistant-local.png) |
| Configure investigations and operator limits | [Agente da obra](docs/automation.md#agente-da-obra) · [Operador da obra](docs/operador.md) · [Permission conditions](docs/operator-permissions.md) |
| Run checks or add a capability | [Development](docs/development.md) · [Authoring guide](spec/brief.md) · [Operator implementation](docs/operator-agent.md#implementation-on-this-branch) |

## License

[MIT](LICENSE). The [pinned Work Ledger sources](vendor/work-ledger/README.md) retain their upstream license.
