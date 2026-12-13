# Canteiro delivery plan

Canteiro is an independent product for Brazilian renovation contractors, built on Work Ledger 968c94c. Its unit of work is the renovation. A contractor can estimate a project, run the site, collect evidence and explain the result to a client. A client can check progress and approve a specific version of a change without seeing the business's internal costs. The original Work Ledger repository keeps its existing product and data.

## Delivery sequence and acceptance

| Step | Deliverable | What proves it works |
| --- | --- | --- |
| 1 | PT-BR contractor workspace, portfolio, create and edit jobs, today's priorities, cross-project view and an isolated demonstration | A first-time user can open an empty workspace, create a project and return after restart. A demo shows physical progress, receipts, margin and actionable exceptions. Changing jobs changes all underlying data. |
| 2 | Project plan with optional rooms, phases, services, tasks, owners, durations, dates, dependencies and timeline | Add a kitchen and phases, assign an electrician, block a dependent task, detect cycles, reschedule and finish work. Physical progress is independent of money. |
| 3 | Estimate, proposal, unit economics, baseline, margin and pricing methods | Price fixed work, labor only, administration, daily, unit and reimbursable items. Separate quantities, cost, selling price and pass-throughs. Compare estimate, approved scope, committed costs, actuals and remaining work. Print a client quote without exposing margin. |
| 4 | Materials, suppliers, labor and subcontractors | Request and compare quotes, order, track expected and actual deliveries, use and return stock. Track rates, attendance, advances and balances. Detect double-booked people across projects. Feed costs into the financial view once. |
| 5 | Assisted creation and estimates | Enter a brief by typing or dictation, review assumptions, missing details, generated tasks, resources and estimates, edit and accept. Local planning must work without a key. Provide optional model-assisted interpretation with bounded structured outputs. Give an estimate provenance and require manual validation. |
| 6 | WhatsApp, Saldo and site evidence | Manually import a selected chat and bank period with read-only tools. Allow rehearsal with fixtures. Propose task updates, materials, scheduling, issues, change requests and payment matches. Show source evidence. Correct, reject or confirm. Re-import must never duplicate money. No sending messages or moving funds. |
| 7 | Scope control, client reporting and delivery | Preserve the original baseline. Draft a change with price, cost, schedule impact and evidence. Approve or reject exactly that revision. Produce a weekly progress and settlement report with selected photos, upcoming work, decisions and balances. Record defects, acceptance, manuals, warranties, reminders and post-delivery visits. |
| 8 | Forecasts, alerts and history | Answer what is due Friday, what the business has advanced, what remains to spend and collect, and how the next 30 days look. Surface late or over-budget work, overdue purchases and open decisions. Compare completed projects, actual duration and prices, always showing sample size. |
| 9 | Mobile field use and client access | Responsive navigation and forms, camera uploads and site diary. A revocable, expiring project link grants a limited client view and explicit decisions. Test privacy at the HTTP boundary, including other projects, revoked links and private documents. Provide a deployment guide for trusted HTTPS access. |

## Engineering plan

- Ship a separate Node and TypeScript application with a React browser client, a small HTTP API, SQLite persistence, and private attachment storage. Use a single install and a single server for the built product. Pin and attribute reused Work Ledger sources and keep the original application untouched.
- Use a shared domain contract for planning, commerce, operations and intake. Commands run on the server against a validated revision inside a transaction. Keep a history, reject stale edits and make duplicate submissions harmless. Validate money in integer centavos and dates in the project's civil calendar. Use time-stamped evidence and reversible decisions where possible.
- Give the owner a private session. Project access for clients uses a separate server-side projection, with explicit publication of notes and attachments. Keep all personal data and local account configuration out of public version control, test output and CI.
- Deliver the project in parallel modules after establishing the contracts. Integrate at the boundaries, including procurement to ledger, proposal to task, approved revision to report, and portfolio to individual job.
- Start with invented fixtures. Never use real accounts in a test. Include a no-credentials walkthrough of both roles and a separate blank installation. Keep all network integrations opt-in.

## Validation loop

1. Write acceptance examples and domain tests for each module. Exercise invalid inputs, amount boundaries, dates, duplicates, time conflicts and state transitions.
2. Run strict TypeScript, formatting, build, Vitest and property tests. Use mutation testing on critical rules. Test a real SQLite database across restart, protected routes, file ownership, concurrent writes and client data isolation.
3. Drive Chromium through creation, estimate, execution, import, review, reporting, client approval and closeout at desktop and phone widths. Inspect actual screenshots, keyboard use, overflow, empty states and errors. Fix defects and rerun the affected path.
4. Run the documented clean install and startup in isolation. Publish only source, safe example data, documentation and CI. Verify GitHub Actions against the delivered revision. Record commands, coverage boundaries, external setup and remaining real-world validation in the guides.

## Pilot

Walk a contractor through one invented renovation and one settlement. In a separate authorized trial, compare the contractor's own costs, the client's transfers and the chat with a closed week. Record unexplained differences, time saved and missed evidence. A real contractor trial, live credentials and production hosting cannot be inferred from automated tests.
