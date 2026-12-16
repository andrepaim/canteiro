<div align="center">
  <img src="public/marca.svg" width="84" height="84" alt="Canteiro">
  <h1>Canteiro</h1>
  <p><strong>How much of the renovation is done, what did it cost, and what is still owed?</strong></p>
  <p>Plan a renovation, price the work, run the site and give the client a private progress report.</p>
  <p>
    <a href="https://github.com/andrepaim/canteiro/actions/workflows/ci.yml"><img src="https://github.com/andrepaim/canteiro/actions/workflows/ci.yml/badge.svg?branch=main" alt="Build, tests and mutation testing"></a>
    <img src="https://img.shields.io/badge/Node.js-22.23.1-19654A" alt="Tested with Node.js 22.23.1">
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-172936" alt="MIT license"></a>
  </p>
  <p><a href="#try-the-demo"><strong>Try the demo</strong></a> · <a href="docs/usage.md">Guia em português</a> · <a href="docs/deployment.md">Install and back up</a> · <a href="docs/development.md">Development</a></p>
</div>

The tiling supplier is late. The client wants a bathroom niche. The crew needs a decision by Friday. You have received **R$ 52.108,56** and finished **42%** of the work. Can you approve the next purchase?

![Reforma em Pinheiros showing progress, actual costs, receipts, expected margin, six phases and a late tile order.](screenshots/pinheiros.png)

Open **Financeiro** to see what has actually left the account. The contractor has paid R$ 42.242,00, leaving R$ 9.866,56 of this job’s receipts. The R$ 46.200,00 of work and materials already used measures a different thing. Some costs are still unpaid, and the client still owes R$ 2.600,00 for a reimbursable expense.

Canteiro is a Brazilian Portuguese web app for renovation contractors. It is the first standalone product built on [Work Ledger](https://github.com/andrepaim/work-ledger). It reuses the payment ledger and read-only connectors, with its own interface, server and database. All examples and screenshots here use invented projects.

## See Canteiro in action

### Plan and price the work

Create a job and describe it in **Assistente → Criar plano**. Try *Reformar a cozinha de 12 m², trocar o revestimento, revisar a elétrica e pintar*. Review the proposed sequence, quantities, crew rates and costs before applying the plan. Assign tasks, compare supplier quotes and set the selling price for each phase. Print a client proposal while keeping internal costs private.

### Check what is due by Friday

Ask **O que vence até sexta?** to find upcoming work, late reimbursements and payments coming due. Open the underlying records to settle a bill or change a date. Use **Minhas obras** for the 30-day view across jobs.

![The local assistant lists deadlines, overdue expenses and crew payments through Friday.](screenshots/assistant.png)

### Connect a renovation to its WhatsApp group and bank account

In **Integrações**, pair the company phone by QR or code. Link a group to the job and match contacts to the client, crew and suppliers. Connect an existing Saldo profile or set up Pluggy and choose the account for this job. The demo uses fictional contacts and accounts. The private server needs the corresponding `wacli` and `saldo` executables.

![A WhatsApp group linked to the Pinheiros renovation and a contact linked to the client.](screenshots/connections.png)

### Sign in with ChatGPT

On the computer running the private server, choose **Integrações → OpenAI → Continuar com ChatGPT**. Approve plan usage in the browser and choose a model from your account. No API key is needed. Requests use your ChatGPT plan or credits. [Setup and account controls](docs/intelligence.md#entrar-com-o-chatgpt).

### Turn messages and bank entries into reviewed changes

A message says the electrical work is 80% complete. Another requests a shelf. **Caixa de entrada** shows the original evidence next to the suggested update. Review, correct or decline each suggestion. The shelf starts as a draft change order. The contract price changes only after approval.

![Two example WhatsApp messages awaiting review in the contractor inbox.](screenshots/inbox.png)

When a client writes “Paguei o sinal”, open **Caixa de entrada → Conferir período** to compare the message with posted transactions. With your permission, OpenAI reads the conversation in order, groups related messages and compares them with the selected transactions. Greetings and small talk can stay in the conversation without creating inbox entries. Check the original amount, date and payer before confirming a match. Canteiro never sends messages or initiates transfers. [Review the data flow and setup](docs/intelligence.md).

**WhatsApp voice notes** can be transcribed in Portuguese on the server. With `uv` installed, run `npm run setup:voice` once, then select **Transcrever áudios neste computador** when importing. Check the transcripts before authorizing analysis. Only the text goes to the model. [Voice setup and limits](docs/intelligence.md#transcrição-local).

**Project automation** starts in **Integrações → Automação desta obra**. Select the sources, then choose **Buscar novidades**. Review WhatsApp files in **Arquivos**, compare supplier quote revisions and record partial deliveries. In **Financeiro**, match an invoice to the posted bank transaction or split the amount between bills. Scheduled reads, private supplier PDF filing and external AI analysis each have their own controls. [Configure automation and approvals](docs/automation.md).

### Investigate an ambiguous payment with Pi

The optional **Agente da obra** can investigate a settled transaction against open bills and selected WhatsApp messages. It can also check partial deliveries, reported progress and open requests. Canteiro validates the evidence before offering an inbox draft. Importing and confirming are separate owner actions. These four investigative workflows only prepare suggestions.

The server embeds Pi. No separate CLI installation is needed. Manual and scheduled investigations are disabled by default. See the [private server setup](docs/deployment.md#agente-opcional), [contractor walkthrough](docs/automation.md#agente-da-obra) and [implementation and release gates](docs/development.md#pi-agent).

**Import a contract** in **Arquivos → Importar contrato** or create a job with **Nova obra por contrato**. Review the cited dates, parallel phases, line prices and client visibility before applying. The [local PDF and OCR readers](docs/extraction.md) work independently of Pi. Registration of a signed agreement and installment scheduling are separate owner actions.

**Operador da obra** uses Pi to answer questions and prepare changes. Choose the project, then configure individual grants in **Integrações → Permissões por ação**. All grants start off. Test mode requires review even for actions eligible for automatic execution. With explicit authorization and verified evidence, the application can record deliveries, expenses and exact Saldo reconciliations. See the [Portuguese walkthrough](docs/operador.md), [generated registry](docs/operator-registry.md), [conditions](docs/operator-permissions.md) and [plan and pilot gates](docs/operator-agent.md).

### Take the diary to the site and share the result

<p align="center">
  <img src="screenshots/phone.png" width="31%" alt="Contractor dashboard on a phone">
  <img src="screenshots/diary.png" width="31%" alt="Diary with separate private and published entries">
  <img src="screenshots/client.png" width="31%" alt="Client report showing the price, balance and a proposed change">
</p>

Attach photos, publish selected entries and give the client a time-limited link. The client can approve a specific proposal or change version. In the demo, approving the niche adds R$ 2.850,00 and three days. The original proposal stays available. At handover, record acceptance, outstanding repairs, manuals, warranty dates and follow-up visits.

## Try the demo

Use Node.js 22.23.1 and npm. The demo needs no accounts or API keys.

```bash
git clone https://github.com/andrepaim/canteiro.git
cd canteiro
npm ci
npm run build
npm run demo
```

Open [127.0.0.1:4331](http://127.0.0.1:4331). Choose **Área do cliente → Gerar link → Abrir como cliente** to try both sides of a decision. Refresh the contractor view to see the updated totals. Stop the server to discard demo data.

For an empty, persistent workspace, run `npm start` and open [127.0.0.1:4330](http://127.0.0.1:4330). Use the password displayed in the terminal or configure `CANTEIRO_PASSWORD`. Data stays under `~/.canteiro` by default. The server listens on loopback. External client access requires an HTTPS deployment. **Anyone holding a client link can read and decide on that project.**

## Guides

| I want to… | Read |
| --- | --- |
| Walk through a full renovation in Portuguese | [Da primeira obra à entrega](docs/usage.md) |
| Schedule people, order materials and record partial deliveries | [Planejamento, equipe e materiais](docs/planning.md) |
| Build a quote, manage changes and reconcile a payment | [Orçamento, adicionais e caixa](docs/finance.md) |
| Try a brief or review a chat, statement, photo or voice note | [Assistente e caixa de entrada](docs/intelligence.md) |
| Host the client view, manage access or restore a backup | [Instalação e operação](docs/deployment.md) |
| Trace a permission or workflow to its rules and tests | [Behavior map](docs/specs/index.md) · [Authoring guide](spec/brief.md) |
| Understand the architecture and reproduce CI | [Development](docs/development.md) · [Delivery plan](docs/PLAN.md) |

The automated suite uses local fixtures. Before relying on the estimates or reconciliation, compare the results with one closed week of your own records. See the [pilot checklist](docs/usage.md#piloto).

## License

[MIT](LICENSE). The [pinned Work Ledger sources](vendor/work-ledger/README.md) retain their upstream license.
