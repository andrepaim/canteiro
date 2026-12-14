/** What comes back from asking for a change: the new value, or the reason it was refused. */
export type Outcome<Value, Refusal> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly refusal: Refusal };

export function accepted<Value>(value: Value): Outcome<Value, never> {
  return { ok: true, value };
}

export function refused<Refusal>(refusal: Refusal): Outcome<never, Refusal> {
  return { ok: false, refusal };
}
