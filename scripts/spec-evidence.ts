import { unlinkSync } from "node:fs";
import { verify } from "./evidence.ts";
import { current, job, read, start, ticket } from "./evidence-io.ts";

try {
  if (process.argv[2] === "--start") {
    start();
    console.log("Evidence session started. Run Vitest and Playwright with the evidence reporters.");
  } else {
    const { workflows } = await import("../spec/index.ts");
    const result = verify(
      workflows,
      current(),
      { vitest: read("vitest"), playwright: read("playwright") },
      job,
      Date.now(),
    );
    unlinkSync(ticket);
    console.log(`Passed ${result.cases} distinct cases for ${result.requirements} requirements.`);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : "Evidence validation failed");
  process.exitCode = 1;
}
