# Canteiro automation review

Reviewed on 14 December 2026 at `2deb53b`. This records the original design proposal. See the [implementation guide](automation.md) for the current behavior and limits. The **Today** column describes the shipped behavior. All examples are illustrative.

## Start with the contractor's day

A supplier sends a quote, then a revised PDF. The crew sends a photo and says six of ten boxes arrived. A bank debit appears later. The contractor should see **one purchase with four pieces of evidence**. They need to know which price is current, how many boxes are still missing and which bill the debit might settle.

Today the contractor has to bring several of those pieces together manually. WhatsApp imports are initiated by the owner. Canteiro reads messages and captions and can temporarily download audio for local transcription. **WhatsApp attachments do not automatically appear in Arquivos.** The file library accepts manual uploads. A user can separately select an uploaded file for field analysis.

My recommendation is to organize the review around a decision. Let the contractor review the same purchase from **Materiais**, **Financeiro** or **Caixa de entrada**. A decision in one place updates the others. Saving a file, recording a delivery and reconciling a payment remain independent choices.

## What a WhatsApp import could look like

```mermaid
flowchart TD
  A["Linked WhatsApp chats"] --> B["Find messages and attachment references"]
  B --> C["Group replies, revisions and duplicates by project"]
  C --> D["Preview locally permitted files and transcripts"]
  D --> E["Suggest a file name, category and related work"]
  F["Posted Saldo transactions"] --> G["Compare amount, direction, date and party locally"]
  G --> H["One review card with evidence and conflicts"]
  E --> H
  H --> I["Save selected files privately"]
  H --> J["Apply selected project updates"]
  H --> K["Confirm a bank match"]
  I --> L["Separate preview and publication to client"]
```

### Example review card

**Piso da cozinha · entrega parcial**
Supplier quote v2 · delivery photo · voice note · one possible bank match

| Proposed action | Evidence and consequences | Initial selection |
| --- | --- | --- |
| Save revised quote and delivery photo privately | Two files. Keep the earlier quote as v1. | Selected for review |
| Update supplier quote | Extracted price differs from v1. Show both unit prices, freight and validity. | Review first |
| Record 6 of 10 boxes | Voice note names six boxes. Stock increases by six and four remain due. | Review first |
| Match debit to existing payable | One candidate matches the supplier. Show the bank date, amount and any previous manual entry. | Review first |
| Prepare diary entry | Describe partial delivery. Exclude supplier prices and bank details. | Optional private draft |
| Publish or send anything | Requires choosing the audience and previewing the exact content. | Off |

Controls should say what they do, for example **Salvar 2 arquivos privados**, **Registrar 6 caixas** and **Vincular lançamento**. Offer **Corrigir**, **Outra obra**, **Ignorar** and **Rever depois**. If the user approves only the files, leave the order, stock and finances unchanged.

## Screen-by-screen recommendations

The stages indicate build order. **1** establishes trustworthy intake and review. **2** removes repeated entry in daily operations. **3** helps with planning, reporting and estimates after the records are reliable.

| Screen | Today | Proposed automation | Decision the contractor keeps | Stage |
| --- | --- | --- | --- | --- |
| **Minhas obras** | Portfolio, project creation and alerts across jobs. | From a selected enquiry, draft the client, address, scope and missing questions. Detect a possible existing job. Show unassigned transactions separately when projects share a bank account. | Create a project or choose the existing one. | 3 |
| **Visão geral** | Progress, money, schedule and alerts from recorded data. | Show a morning summary of changes since the last review, including delayed deliveries, unmatched deposits, missing replies and decisions due today. Link each item to its source and show how fresh the sources are. | Decide what to follow up and who owns it. | 2 |
| **Caixa de entrada** | Owner selects a period. Contextual review can group messages, retain transcripts and suggest updates. | Group related files, chat and bank evidence into one card. Show the proposed before-and-after values, later corrections and unanswered questions. Distinguish follow-ups, decisions, defects and information. | Accept individual changes, correct, defer or dismiss. | 1 |
| **Integrações** | WhatsApp, Saldo and ChatGPT setup, project chats, contacts, bank account and manual sync. | Add per-project rules for chats, file types, local transcription, schedules and model access. Show source sync, last successful import, gaps and retry status separately. | Opt in per source and select what may leave the server. | 1 |
| **Plano da obra** | Manual phases, rooms and tasks. The assistant can build a plan. Inbox can suggest progress. | Compare a new brief, drawing or conversation with existing tasks. Propose only the additions, removals and scope changes. Mark missing measurements explicitly. | Confirm scope and distinguish estimates from agreed work. | 3 |
| **Cronograma** | Dependencies shift successor dates. Delay suggestions and worker conflicts already exist. | Connect supplier and crew updates to affected tasks. Preview new dates, idle days, conflicting assignments and the first feasible alternative using the scheduling rules. | Approve the revised dates and any client communication. | 2 |
| **Equipe** | Workers, agreed rates, work logs, advances and payment records. | Draft timesheets from explicit crew messages. Compare logged work, advances and posted Saldo payments in the weekly settlement. Flag possible duplicate shifts. | Confirm person, job, time and payment allocation. A chat participant is not necessarily a worker. | 2 |
| **Materiais** | Quotes, orders, deliveries and inventory. Confirming the existing delivery suggestion receives the entire remaining order. | Extract quote lines from PDFs and photos. Normalize units, show freight and availability, track revisions, flag partial deliveries and returns. Compare supplier totals against the order. | Choose supplier and approve order, quantity received or returned. | 1 |
| **Orçamento** | Planned costs, pricing, margin and versioned proposals. | Compare extracted supplier quotes with cost assumptions. Flag stale prices, missing labor, unit mismatches and margin impact. Distinguish internal cost from what the client pays. | Set selling price and issue a specific proposal version. | 3 |
| **Financeiro** | Posted Saldo movements can be matched to existing records and reviewed. | Compare invoice, payment proof, order and posted transaction. Explain partial payments, one payment covering several bills, reimbursement and pre-existing manual entries. Show exceptions first. | Confirm allocation, splits or reversal. Never initiate a transfer. | 1 |
| **Alterações** | Draft changes, versioned approval and rejection. | Connect the client's request to original scope, pricing and schedule. Draft a comparison and questions when details are missing. Keep later edits tied to the exact version. | Price and publish the revision. Preserve the existing explicit approval process. | 2 |
| **Diário de obra** | Private entries, photos, next steps and selective publication. | Draft a daily record from the day's messages, photos, work logs and confirmed deliveries. Separate reported work from verified progress and group near-identical photos. | Correct the narrative and decide which photos can be published. | 2 |
| **Arquivos** | Manual uploads with private or published status. | Add **Do WhatsApp** with previews, source, proposed category, date, linked record, duplicate and version indicators. Offer private batch filing and search by person, room, supplier and document type. | Choose what to keep, destination and whether to retain original audio. | 1 |
| **Área do cliente** | Owner previews a report, shares an expiring link and can revoke it. Clients review specific proposals and changes. | Draft a weekly update from the same client-visible data used by the portal. Highlight completed work, upcoming work and decisions awaiting the client. Preview exact attachments and draft a WhatsApp message. | Publish and send explicitly. The client decides on the displayed version. | 2 |
| **Entrega e garantias** | Unresolved issues block handover. Warranty records support attachments and reminders. | Extract warranty dates, provider and product from receipts and manuals. Suggest a checklist from confirmed work. Route later complaints to the correct installation and warranty. | Confirm defects, resolutions, warranty terms and handover. Routine errands must stay separate. | 1 |
| **Assistente** | Local questions and plans. Model answers use a bounded project summary. | Answer questions using selected conversations, document pages, decisions and bank links. Cite the source for each claim and explain gaps. Offer a draft action from the answer. | Inspect sources and decide whether to act. | 2 |
| **Histórico** | Company results, unit costs and cash forecasts. | Compare completed jobs by scope, unit and date. Show sample size, range and exceptions. Feed reviewed costs and actual durations into future estimates. | Select comparable jobs and approve baseline assumptions. | 3 |
| **Configurações** | Company data, opening balance and recent operations. | Add automation defaults, source permissions, retention and a decision log that explains which evidence led to a suggestion and who accepted it. | Set company defaults, override per project and pause automation. | 1 |

## Two changes to make before expanding imports

1. **Separate follow-ups from defects.** A request for a quote should create a procurement follow-up. Waiting on a municipal decision should create a milestone or dependency with an owner and next check date. A leak should create a defect. Today a confirmed `issue` creates a site issue, and any unresolved site issue prevents handover. Offer a reviewed reclassification for existing items. Preserve prior decisions.
2. **Support partial quantities.** A text saying “the tiles arrived” gives no count. If the order has ten boxes outstanding and only six arrived, the current delivery suggestion would receive all ten upon confirmation. Show the outstanding quantity, require an explicit count and use the existing inventory movement rules. Ask for clarification when units differ.

## Rules for files, privacy and money

- **Start with discovery.** In the selected chats, list attachments even when there is no caption. Keep a private, retrievable source reference so a file can be fetched later. The existing hashed message reference alone does not identify a downloadable file to wacli. Keep raw chat and message identifiers out of model requests.
- **Separate preview, saving and publication.** Allow temporary local downloads only under the selected policy. Ask separately before external analysis. Save approved files privately by default. Allow optional automatic private filing later for narrow rules such as PDF invoices from a designated supplier. Keep personal conversations and unrelated media out.
- **Show gaps.** For missing, expired, unsupported or oversized files, show a reason and offer retry or manual upload. A caption can be evidence of what someone wrote. It cannot verify the contents of an unreadable file. Keep a valid previous copy when a later retrieval fails.
- **Keep one original per project.** Compare source IDs and content hashes. A forwarded copy should add provenance without duplicating storage. A revised document with different contents should keep both versions. Do not silently expose an existing private file by attaching it to a published record.
- **Use bank records for settlement.** A quote suggests a price. An invoice can support an obligation. A payment screenshot is a lead. A posted Saldo movement supports a transaction. Use ordinary code for sums, amounts, direction, outstanding balances and duplicate checks. AI can explain candidate matches. Ambiguous matches wait for the owner.
- **Keep automation bounded.** Start with **Buscar novidades** on demand. An optional schedule can later collect changes while the server is running. Resume after downtime with an overlapping window, deduplicate, and display the last successful read of each source. Background sync does not grant permission to send data to a model.
- **Make decisions traceable.** Retain the source, original proposal, corrections, applicable version and reviewer. Recheck project state before applying. Use a compensating entry for a financial correction. Never infer client approval from a casual reply or send a message automatically.

## First release acceptance checks

| Scenario | Expected result |
| --- | --- |
| A PDF with no caption arrives twice, including a forward. | One private file after approval, both sources visible. Dismissing it creates no issue. |
| A supplier revises a quote with the same filename. | Two versions, visible price differences and no silent change to an approved proposal. |
| A delivery is partial or the quantity is unclear. | Record only a confirmed quantity or request the count. No automatic completion. |
| A receipt arrives before the bank debit. | Save the receipt independently. Suggest a match later and avoid duplicating a manual entry. |
| One supplier works on two projects. | Ask for the destination when evidence conflicts. No cross-project disclosure or duplicate bank allocation. |
| A message asks for a quotation. | Create a follow-up with no handover block. A confirmed defect still blocks handover. |
| A sync fails midway or an attachment expires. | Show incomplete coverage, retain earlier decisions and retry without duplicates. |
| The client opens their report. | Only explicitly published material is visible. Private source messages, supplier prices, bank documents and margin remain private. |

## Review basis

The review covered all 18 owner routes for active and delivered demonstration projects and both versions of the mobile guest report. The proposals above were checked against the following implementation paths.

- [Owner navigation and uploads](../src/ui/Owner.tsx), [project files and diary](../src/site/View.tsx), [file storage and client access](../src/server/app.ts)
- [WhatsApp and Saldo reads](../src/intelligence/live.ts), [temporary audio handling](../src/intelligence/voice.ts), [contextual analysis](../src/intelligence/analyze.ts), [assistant inputs](../src/intelligence/openai.ts)
- [Suggestion types](../src/intelligence/schema.ts), [review decisions](../src/intelligence/model.ts), [site issues and handover rules](../src/site/model.ts)
- [Delivery confirmation](../src/planning/model.ts), [inventory and labor rules](../src/planning/resources.ts), [schedule dependencies](../src/planning/calendar.ts)
- [Financial records](../src/finance/model.ts), [client-visible fields](../src/domain/portal.ts), [report and approvals](../src/site/Report.tsx)
