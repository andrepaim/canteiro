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

## Vocabulary

An **actor** initiates an event. An **authorizer** supplies the decision or current delegation. A scheduled trigger starts work without a click. A lifecycle trigger records a consequence such as expiry. Neither can grant permission. A terminal state ends this instance of the workflow. A new attempt can start a different instance.

The [effects and entity catalog](../docs/specs/index.md#entities) distinguishes reads, temporary work, private records, workspace changes, client exposure and external requests. List all that apply. For example, a private extraction can also send text to a model. Describe consent, destination, data sent and retry behavior. Local rollback cannot recall a request already sent.

## Add an assistant calculation

Follow the [unified assistant workflow](../docs/specs/unified-assistant.md). Direct owner calculations and Pi calls may share selectors, but each Pi operation has a separate [registry entry](../src/operator/calculationGrants.ts). Declare every unconditional prerequisite and each section’s reads. Check the source and project scope before computing a total or ranking a search. A projected result is never authority to write.

Map the new key to a transition in [the assistant declaration](workflows/assistant.ts). Include an example with full permissions and a refusal or partial view. Change a hidden record and compare both the visible result and the provider request. Test that an owner can still run the direct calculation without sending anything to Pi. Verify the request purpose, scheduling eligibility and recovery on grant loss.

## Verify the change

Use [the development setup](../docs/development.md#reproduce-the-checks) and run `npm run check`. To diagnose the evidence stage, run the same steps in order from the repository root after the structural checks.

```bash
npm run specs:evidence -- --start
npm run test:evidence
npm run build
npm run test:e2e:evidence
npm run specs:evidence
```

Every rule needs a Vitest success case, a Vitest refusal or recovery case and a Playwright case. A single test may assert several outcomes. The case key is local to the workflow. Its binding uses the exact file and expanded test title, with the Playwright project inferred from the path. Keep titles unique within a file. If a title changes, preserve the key and update its binding. Use synthetic fixtures in all examples.

Reporters store session-specific hashes and outcomes under `reports/specs/`. The session expires after 30 minutes and is consumed on success. CI also binds the session to its run, attempt, job and commit. For a missing case, check the printed workflow, rule, case key, runner and path. Confirm that the test ran once, passed and still asserts the promised result. Start a fresh session after a skip, retry, failure or partial run. Never commit runner output.

The checker collects the Fastify routes on an in-memory demo server. It reads the registry and inspects the owner menu and literal command dispatch in TypeScript. If dispatch moves away from a `switch (type)` or equality checks against `type`, update the [collector](../scripts/inventory.ts) and its [fixtures](../tests/spec/checker.test.ts) together. Check the actual handler, UI state, authorization and rejection assertions during review. The linkage check cannot judge the meaning of an assertion.

If the checker itself regresses, preserve the independent application tests and fix or revert the development tooling separately. Removing these declarations requires no production migration or permission changes.
