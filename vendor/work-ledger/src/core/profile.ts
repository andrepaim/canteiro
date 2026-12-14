import { accepted, type Outcome, refused } from "./outcome.ts";

// The business's profile: the words its screens use. The structure is the same for every business; the words are its
// own. The business chooses what it calls a piece of work: `obra` for a contractor,
// `encomenda` for a baker, `turma` for a teacher.

/** Whether a word is feminine, `a obra`, or masculine, `o serviço`, which the articles before it agree with. */
export type Gender = "f" | "m";

/**
 * What the business calls a piece of work: the word for one and the word for many, each in lower case, and its
 * gender. A word is well formed as `workWordOf` gives it.
 */
export type WorkWord = { readonly singular: string; readonly plural: string; readonly gender: Gender };

/** The words of a business's screens: what it calls a piece of work. */
export type Profile = { readonly work: WorkWord; readonly settings?: Settings };

/** The word a business has until it chooses one: `obra`, `obras`, feminine. */
export const defaultWorkWord: WorkWord = { singular: "obra", plural: "obras", gender: "f" };

/** The profile of a business that has chosen nothing. */
export const defaultProfile: Profile = { work: defaultWorkWord };

/** A word offered ready to choose, under the label that names the kind of business it fits. */
export type WorkPreset = { readonly label: string; readonly word: WorkWord };

/** The words offered ready to choose, in the order they are offered, the default first. */
export const workPresets: readonly WorkPreset[] = [
  { label: "Obras e reformas", word: defaultWorkWord },
  { label: "Encomendas", word: { singular: "encomenda", plural: "encomendas", gender: "f" } },
  { label: "Atendimentos", word: { singular: "atendimento", plural: "atendimentos", gender: "m" } },
  { label: "Serviços", word: { singular: "serviço", plural: "serviços", gender: "m" } },
  { label: "Projetos", word: { singular: "projeto", plural: "projetos", gender: "m" } },
  { label: "Turmas e aulas", word: { singular: "turma", plural: "turmas", gender: "f" } },
  { label: "Pedidos de clientes", word: { singular: "pedido", plural: "pedidos", gender: "m" } },
];

/** The most characters a word may have. */
export const longestWorkWord = 30;

/** A part of a word that may be refused: the word for one, the word for many, or the gender. */
export type WorkWordField = "singular" | "plural" | "gender";

/**
 * The word `typed` gives: each of its two words as `wordOf` reads it, and its gender, `f` or `m`. Refused, naming every
 * part that cannot be taken, in the order singular, plural, gender.
 */
export function workWordOf(typed: {
  readonly singular: string;
  readonly plural: string;
  readonly gender: string | undefined;
}): Outcome<WorkWord, readonly WorkWordField[]> {
  const singular = wordOf(typed.singular);
  const plural = wordOf(typed.plural);
  const { gender } = typed;
  if (singular !== undefined && plural !== undefined && (gender === "f" || gender === "m")) {
    return accepted({ singular, plural, gender });
  }
  const faults: readonly (readonly [WorkWordField, boolean])[] = [
    ["singular", singular === undefined],
    ["plural", plural === undefined],
    ["gender", gender !== "f" && gender !== "m"],
  ];
  return refused(faults.filter(([, faulty]) => faulty).map(([field]) => field));
}

/**
 * A word as typed, as it is kept: composed (NFC), with no space at either end and one space wherever there were
 * several, in lower case; none unless it then has 1 to `longestWorkWord` characters, only letters, of Portuguese or of
 * any other alphabet, spaces and hyphens, and a letter among them.
 */
export function wordOf(text: string): string | undefined {
  const word = text.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  return [...word].length <= longestWorkWord && /^[\p{L} -]*\p{L}[\p{L} -]*$/u.test(word) ? word : undefined;
}

/** Whether `word` is well formed: as `workWordOf` gives it back, each of its words as it is kept. */
export function wellFormedWork(word: WorkWord): boolean {
  const read = workWordOf(word);
  return read.ok && read.value.singular === word.singular && read.value.plural === word.plural;
}

/**
 * A form of the word a sentence of the screens needs: with the article, `a obra`; after `em`, `na obra`; after `de` and
 * the demonstrative, `desta obra`; after `em` and the demonstrative, `nesta obra`; with the indefinite article, `uma
 * obra`; denied, `nenhuma obra`; with the demonstrative, `esta obra`; and many of it, `várias obras`.
 */
export type WorkForm = "the" | "in-the" | "of-this" | "in-this" | "a" | "none" | "this" | "several";

/** The word before the piece of work in each form, as it agrees with a feminine and with a masculine word. */
const determiners: Readonly<Record<WorkForm, Readonly<Record<Gender, string>>>> = {
  the: { f: "a", m: "o" },
  "in-the": { f: "na", m: "no" },
  "of-this": { f: "desta", m: "deste" },
  "in-this": { f: "nesta", m: "neste" },
  a: { f: "uma", m: "um" },
  none: { f: "nenhuma", m: "nenhum" },
  this: { f: "esta", m: "este" },
  several: { f: "várias", m: "vários" },
};

/**
 * `work` in the form `form`, the word before it agreeing with its gender: `na obra` and `no serviço`; the word for many
 * after `várias` or `vários`, the word for one after every other.
 */
export function workSaid(work: WorkWord, form: WorkForm): string {
  return `${determiners[form][work.gender]} ${form === "several" ? work.plural : work.singular}`;
}

/** `text` with its first character in upper case, as a title or the start of a sentence writes it: `Obras`. */
export function capitalised(text: string): string {
  const [first = "", ...rest] = text;
  return first.toUpperCase() + rest.join("");
}

export const shapes = {
  single: "Único",
  staged: "Em etapas",
  recurring: "Mensal",
  tab: "Conta",
  pack: "Pacote",
  pool: "Rateio",
} as const;
export type Shape = keyof typeof shapes;
export const rhythms = {
  day: "Dia",
  week: "Semana",
  fortnight: "Quinzena",
  month: "Mês",
  job: "Por trabalho",
} as const;
export type Rhythm = keyof typeof rhythms;
export type Settings = {
  readonly client: string;
  readonly closing: string;
  readonly rhythm: Rhythm;
  readonly shapes: readonly Shape[];
  readonly costs: boolean;
  readonly team: boolean;
  readonly agenda: boolean;
};

export const defaults: Settings = {
  client: "cliente",
  closing: "Fechamento",
  rhythm: "job",
  shapes: ["single"],
  costs: true,
  team: true,
  agenda: false,
};
export const shapeKeys = Object.keys(shapes) as Shape[];

/** Check preferences read from a database before using the words or switching on a module. */
export function checkedSettings(value: unknown): Settings {
  const s = value as Settings;
  if (
    !s ||
    typeof s.client !== "string" ||
    wordOf(s.client) !== s.client ||
    typeof s.closing !== "string" ||
    !wordOf(s.closing) ||
    typeof s.rhythm !== "string" ||
    !Object.hasOwn(rhythms, s.rhythm) ||
    !Array.isArray(s.shapes) ||
    !s.shapes.every((shape) => shapeKeys.includes(shape)) ||
    typeof s.agenda !== "boolean" ||
    typeof s.costs !== "boolean" ||
    typeof s.team !== "boolean"
  ) {
    throw new Error("profile: invalid business settings");
  }
  return s;
}
