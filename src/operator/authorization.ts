import type { Decision } from "./types.ts";

// The exact same decision is required at preview and inside the transaction.
export function canDelegate(shadow: boolean, visible: boolean, decisions: Decision[]) {
  return !shadow && !visible && decisions.length > 0 && decisions.every((item) => item.decision === "auto");
}
export function canCommit(
  expected: string,
  actual: string,
  visible: boolean,
  acknowledged: boolean,
  replayed: boolean,
) {
  return expected === actual && (!visible || acknowledged) && !replayed;
}

// Variants that would record the same fact share an evidence key.
export function effectFamily(key: string) {
  switch (key) {
    case "delivery.full":
    case "delivery.partial":
      return "delivery";
    case "reconcile.in":
    case "reconcile.out":
    case "reconcile.split":
      return "reconcile";
    case "contract.draft":
    case "plan.draft":
      return "contract";
    case "diary.attach":
    case "diary.private":
      return "diary";
    case "followup.create":
    case "reminder.create":
      return "followup";
    default:
      return key;
  }
}
export function freshEvidence(previouslyApplied: boolean, alreadyInBatch: boolean) {
  return !previouslyApplied && !alreadyInBatch;
}
