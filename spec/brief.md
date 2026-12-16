# Canteiro behavior specifications

Canteiro helps a contractor turn evidence into a project plan, track field work and explain agreed costs and progress to a client. The application owns writes and calculations. Pi may consult scoped data and request an operation. A person or a current delegated grant authorizes it. Client access is limited to the published projection and specific decisions.

## Read a workflow

Start with the [behavior map](../docs/specs/index.md). Follow a capability, screen, command or exact HTTP route to its transition. Each rule links success and refusal or recovery examples to the test title the runner actually reports. A test may assert both outcomes. The catalog lists ownership and visibility. An effect describes what changes, independently of who authorizes the action.

[Phase 1](../docs/pronto-phase-1.md) adopts stable requirement IDs, explicit state transitions and verification from [Pronto](https://github.com/bonisoft3/pronto#the-specification-ladder). Canteiro uses its own TypeScript declarations. The checker runs during development and has no authority in the production application. Keep the runtime schemas, policy evaluator and business handlers authoritative for execution. Derive expected results from independent examples.

## Make a change

1. Identify a requirement or assign a permanent domain ID. Record intended outcomes, including what must stay unchanged. Preserve old IDs on rename. Explain retirements and replacements in the change history.
2. Update the [catalog](catalog.ts) and [workflow list](index.ts) as needed. Use actual exported type names or SQLite tables. List affected routes by method and template, explicit capability keys, actor, authorizer, conditions, effects, interface and recovery. For external calls, name the data sent, consent and safe retry behavior.
3. Link real, independently asserted cases using a workflow-local key and the repository path and exact executed test title. Parameterized cases must use the expanded title. Include both permitted and rejected inputs. Inspect records and the public projection after failure.
4. Regenerate the reviewed reports with `npm run inventory` and `npm run specs:write`. Check the diff for changed grants, client exposure and unplanned effects. Run `npm run inventory -- --check` and `npm run specs:check` on a clean tree. Never edit generated pages to resolve a discrepancy.

Reachability checks trace declared edges. They cannot prove that all guards are satisfiable. An executed example covers specific data. It cannot prove every combination or live provider behavior.
