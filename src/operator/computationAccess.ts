// Runs in both adapters. A grant for a composite calculation may enable one
// section without granting access to the others.
export function permittedSections(sections: Record<string, string[]>, allowed: (key: string) => boolean) {
  return Object.keys(sections).filter((name) => sections[name].every(allowed));
}

export function allowsProjection(scheduled: boolean, current: boolean, selected: boolean, allRequired: boolean) {
  return !scheduled && !current && selected && allRequired;
}
