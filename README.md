<div align="center">
  <img src="public/marca.svg" width="84" height="84" alt="Canteiro">
  <h1>Canteiro</h1>
  <p><strong>Run a renovation from the signed contract to the final walkthrough.</strong></p>
  <p>Self-hosted project management for Brazilian contractors, with an optional AI agent and a private client portal.</p>
  <p>
    <a href="https://github.com/andrepaim/canteiro/actions/workflows/ci.yml"><img src="https://github.com/andrepaim/canteiro/actions/workflows/ci.yml/badge.svg?branch=main" alt="Build, tests and mutation testing"></a>
    <img src="https://img.shields.io/badge/Node.js-22.23.1-19654A" alt="Tested with Node.js 22.23.1">
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-172936" alt="MIT license"></a>
  </p>
  <p><a href="#try-the-demo"><strong>Try the demo</strong></a> · <a href="#architecture">Architecture</a> · <a href="#the-agent">Agent</a> · <a href="#from-a-contract-to-a-schedule">Contract import</a> · <a href="docs/usage.md">Guia em português</a></p>
</div>

The tile supplier is late. The client wants a bathroom niche. The crew needs an answer by Friday. **How much cash is left on this job?**

![The Pinheiros dashboard shows 42% progress, six scheduled phases, an overdue tile order and a change awaiting approval.](screenshots/pinheiros.png)

Open **Financeiro**. The client paid R$ 52.108,56 and the contractor paid out R$ 42.242,00, leaving **R$ 9.866,56**. The dashboard shows R$ 46.200,00 in costs because it includes unpaid work and materials.

Canteiro keeps the schedule, orders, crew, budget and payment ledger together. You can run the entire job with AI switched off. If you enable the agent, you decide what it can read, what needs your approval and which actions it can take under conditions you set for each project.

## Try the demo

Use Node.js **22.23.1** and npm. The interface is in Brazilian Portuguese. All screenshots use fictional data. The demo needs no account, API key or separate Pi installation.

```bash
git clone https://github.com/andrepaim/canteiro.git
cd canteiro
npm ci
npm run build
CANTEIRO_UNIFIED_ASSISTANT=1 npm run demo
```

Open [127.0.0.1:4331](http://127.0.0.1:4331) and try a decision from both sides.

1. In **Reforma em Pinheiros**, open **Área do cliente → Gerar link → Abrir como cliente**.
2. For *Nicho iluminado no banheiro*, choose **Aprovar → Confirmar decisão**. Refresh the contractor tab. The change adds **R$ 2.850,00** and **three days**. The contract total rises from R$ 130.271,40 to R$ 133.121,40.
3. Open **Assistente → Perguntar** and ask *O que vence até sexta?* Canteiro calculates the answer in your browser. The demo command above enables the optional unified screen. Use plain `npm run demo` for the previous layout.

<details>
<summary><strong>Starting a job without a contract?</strong></summary>

Create a project in **Minhas obras**. Open **Assistente → Criar plano** and try *Pintar 36 m² de parede na sala e trocar 3 tomadas*. Review the quantities, labor rates and phase dates before applying the plan. Set client prices in **Orçamento** and print a proposal with internal costs kept private.

</details>

The demo grants automatic access to anyone who can reach it. It blocks live connectors and model calls. Use fictional data only. Stop the server to discard changes. For persistent data and the agent, use the [private setup](#private-setup).

## Architecture

Canteiro is a standalone application built on [Work Ledger](https://github.com/andrepaim/work-ledger). It runs as one Node.js server. React provides the owner interface and client portal. Fastify authenticates requests, and the application enforces the rules for schedules, records and money. The optional agent runs inside that same server.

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

## The agent

### One assistant, two ways to ask

Open **Assistente → Perguntar** on the [unified screen](docs/deployment.md#assistente-unificado). Start in **Local**. Ask *O que vence até sexta?* Canteiro checks open tasks and accounts, including overdue items. It uses the project records already in your browser. You can also search sources and prepare an editable plan with AI switched off.

![Local answer for a job in Santos showing a task at 15 percent and a crane bill of R$ 1.250,00.](screenshots/assistant-local.png)

On a private server, choose **Continuar com IA** to reuse the question. Check the text, selected sources, permitted categories and possible cost. Choose **Só consultar** and authorize this turn. The [embedded Pi runtime](https://pi.dev/) lets the model call the [same calculations](src/application/assistant) through a [permission check](src/operator/computations.ts). Only the question carries over from the local answer. Canteiro returns to local mode after sending.

For this example, enable **Calcular prazos** and the task and account reads. Without the account read, Pi sees only tasks. Canteiro labels the answer as partial. With both reads, the verified result shows the same task and bill as the local answer.

![Verified calculation from a scripted Pi request with links to the schedule and finance pages.](screenshots/assistant-computed.png)

Questions cannot change project records. Choose **Usar IA → Preparar alterações** to request a proposal. For a payment, delivery, progress update or follow-up, **Agente da obra** has its own investigation permissions. Import a finding into **Caixa de entrada** and review it separately. Conventional OpenAI features such as answering from selected snippets have separate controls too.

[Portuguese walkthrough](docs/intelligence.md#assistente-unificado) · [Design and rollout](docs/unified-assistant-plan.md) · [Behavior and tests](docs/specs/unified-assistant.md)

### One request, from proposal to record

On an [agent-enabled private server](#private-setup), open **Integrações → Permissões por ação**. Set **Criar registro privado** to **Pedir aprovação**. Choose **Assistente → Usar IA → Preparar alterações** and ask *Registre no diário que a pintura começou*. Check what will go to the model and authorize the request.

![The operator proposes a diary entry with Publicar set to Não. The owner can approve, edit or discard it.](screenshots/operator-review.png)

**Ajustar proposta** lets you correct the text. **Aprovar e aplicar** saves the entry in **Diário de obra**. It stays private until you publish it.

### What can the operator do?

All optional grants start **off** for each project. The [generated registry](docs/operator-registry.md) lists 146 capabilities, including 18 individually configurable calculations. Each has a maximum permission level.

| Maximum level | Count | Example |
| --- | ---: | --- |
| Read | 49 | Look up orders from the selected project. |
| Review required | 50 | Propose a change to a phase for the owner to approve. |
| Automatic under conditions | 24 | Record a partial delivery within the authorized limits. |
| Human only | 20 | Register a signed agreement or approve a proposal. |
| Internal | 3 | Run scheduled collection or expire temporary work. |

Only the first three groups are configurable for the model. **Modo de teste** starts on and sends even eligible automatic changes to review. You can simulate a rule without contacting the model. A real request in test mode can still consume credits.

<details>
<summary><strong>See separate permissions for partial and full deliveries</strong></summary>

![Full delivery requires approval. Partial delivery has quantity and spending limits, with test mode still forcing review.](screenshots/operator-permissions.png)

Here, the owner set a maximum of 25 units and R$ 650,90 per partial delivery, with two actions and R$ 900,00 allowed per day. Full deliveries always need review under this configuration.

</details>

### When a message or bank entry arrives

In **Integrações**, link a WhatsApp conversation and a Saldo account to the job. Under **Automação desta obra**, select the sources and choose **Buscar novidades**. Canteiro saves the evidence locally before any optional model analysis. If the provider is unavailable, you can still work through the inbox yourself.

```mermaid
flowchart TD
    proposal["Check the proposed changes"] -->|Invalid or revoked| stop["Block the request"]
    proposal -->|Review needed| review["Owner reviews all actions"]
    proposal -->|All qualify for automation| verify["Recheck before saving"]
    review -->|Approved| verify
    verify -->|Still valid| save["Save once with a receipt"]
    verify -->|Stale| reject["Leave records unchanged"]
    classDef pass fill:#e6f4ef,stroke:#16775a,color:#113f34
    classDef wait fill:#fff1e8,stroke:#c24b18,color:#782d0d
    class save pass
    class review wait
```

If evidence is missing, Canteiro requires correction or refuses the action. If any action needs review, the **whole batch waits**. You can edit or discard it. If permissions or records have changed since the preview, start a fresh request.

**WhatsApp · “Entreguei 20 dos 40 sacos.”** With the supplier and a single matching order verified, a partial delivery can add 20 bags to stock and recognize their cost. The other 20 stay outstanding. Reusing the message cannot double the receipt. [Delivery rules](docs/specs/deliveries.md)

**Saldo · verifying a deposit.** A client’s “Paguei o sinal” message alone cannot settle a bill. Automatic reconciliation needs a posted bank entry and one exact eligible match. Incoming and outgoing payments have separate grants. A split or ambiguous amount needs review. If the change would affect a live client report, the owner must confirm it. Canteiro never initiates bank transfers or sends WhatsApp messages. [Reconciliation rules](docs/specs/reconciliation.md)

<details>
<summary><strong>See the linked sources and review inbox</strong></summary>

![The contractor maps a WhatsApp group and client contact to the Pinheiros project.](screenshots/connections.png)

![The inbox shows WhatsApp messages beside suggested changes for the owner to review.](screenshots/inbox.png)

</details>

## From a contract to a schedule

Start with this [sample PDF](e2e/fixtures/contract.pdf). The importer works with Pi disabled. Text extraction and OCR run locally. Sending selected page text to a model requires separate consent. Install the [isolated PDF and OCR readers](docs/extraction.md) on the Linux server first.

1. Choose **Nova obra por contrato** for a new job or **Arquivos → Importar contrato** for an existing one. Select the PDF and use **Ler contrato**. Check the page references and correct any uncertain dates or amounts.
2. Choose **Conferir alterações**. Compare the phases, the client price and the effect on the client report. If the line items disagree with the total, correct the difference or import only the schedule.
3. Check the acknowledgment and choose **Aplicar alterações**. Open **Cronograma** to see the overlapping phases and **Orçamento** to check the prices.

| Before applying · owner preview | After applying · project calendar |
| :---: | :---: |
| [![The preview separates the R$ 80.000,00 price, payment forecast and three phases.](screenshots/contract-preview.png)](screenshots/contract-preview.png) | [![The calendar preserves two days of overlap between demolition and installation, then a gap before finishing.](screenshots/contract-schedule.png)](screenshots/contract-schedule.png) |

In this example, installations begin on 4 September while demolition runs through 5 September. The three phases total **R$ 80.000,00**. A 20% deposit gives a forecast of **R$ 16.000,00**. Recording the signed agreement, scheduling installments and recording money received are separate steps.

**What can the operator do here?** Grant **Consultar Arquivos** and **Importar contrato como rascunho** to prepare a selected project PDF locally. A separate grant, **Encaminhar contrato para aplicação**, lets the operator reopen a draft for your review. Only the owner can apply the plan or register a signed agreement. Check the signature yourself. [Contract walkthrough](docs/operador.md) · [Rules and tests](docs/specs/contracts.md)

## On site and with the client

<p align="center">
  <img src="screenshots/phone.png" width="31%" alt="Owner dashboard with progress, costs and margin on a phone">
  <img src="screenshots/diary.png" width="31%" alt="Site diary with a published plumbing entry and a private supplier visit">
  <img src="screenshots/client.png" width="31%" alt="Client view with balance, progress and the bathroom niche decision">
</p>

Keep internal notes private, publish selected diary entries and attachments, then record handover, repairs and warranties. **Anyone with a valid client link can read the published report and decide on the versions offered there.** Set an expiry and revoke access in **Área do cliente** when sharing ends.

## Private setup

After building, stop the demo and run `npm start`. Open [127.0.0.1:4330](http://127.0.0.1:4330) and use the password printed in the terminal, or set `CANTEIRO_PASSWORD` before starting. The server listens on loopback and stores data under `~/.canteiro` by default. Follow the [HTTPS and backup guide](docs/deployment.md) before sharing externally.

### Optional integrations

- **WhatsApp and Saldo.** Install the corresponding `wacli` and `saldo` tools. [Pair the phone, connect the account and choose sources](docs/intelligence.md#conectar-a-empresa-e-selecionar-fontes-por-obra).
- **Local voice transcription.** Install `uv`, run `npm run setup:voice` and [review transcripts](docs/intelligence.md#transcrição-local) before authorizing analysis.
- **Manual Pi requests.** On the server computer, use [Integrações → OpenAI → Continuar com ChatGPT](docs/intelligence.md#entrar-com-o-chatgpt) or configure an API key. Restart with `CANTEIRO_UNIFIED_ASSISTANT=1 CANTEIRO_AGENT=1 npm start` for the unified screen. Choose the project and enable only the required reads and actions.
- **Scheduled Pi requests.** Also set `CANTEIRO_AGENT_SCHEDULED=1`. Configure the [project routine](docs/automation.md#investigação-agendada) and authorize scheduled access for each required operator permission. Collection, conventional AI analysis and Pi requests have separate switches.

**Privacy and cost.** Authorized model requests can send selected text and project records to OpenAI and consume plan usage or credits. Cancelling cannot retract data already sent. Protect the workspace database and the separate credentials database. Backups include imported records and attachments, but exclude connector credentials, agent grants and temporary drafts. [Restore procedure](docs/deployment.md#backup-e-recuperação)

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
