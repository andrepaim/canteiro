import type { ImportResult } from "./bank.ts";
import { isCount } from "./fields.ts";
import { accepted, type Outcome, refused } from "./outcome.ts";

/** What a message carries besides its text, as far as its source knows without downloading it. */
export type Attachment = {
  /** The kind of media; `other` for any the product does not yet tell apart, such as a location or a GIF. */
  readonly kind: "image" | "document" | "audio" | "video" | "other";
  readonly mimeType: string | undefined;
  readonly fileName: string | undefined;
  readonly caption: string | undefined;
  /** Whether the file is already on this machine, so it can be read without asking WhatsApp for it. */
  readonly onMachine: boolean;
};

/** An ordinary message of a conversation, text or media, as its source reported it. */
export type Message = {
  readonly source: "wacli";
  /** The conversation's stable id, such as `550000000000-1700000000@g.us` for a group. */
  readonly conversation: string;
  /** The source's id for the message, unique within its conversation. */
  readonly message: string;
  /** The instant the source gives, as it gives it, in whole seconds: `2026-01-09T15:05:10Z`. */
  readonly at: string;
  /** Whether the owner of the source sent it. */
  readonly fromOwner: boolean;
  readonly sender: string | undefined;
  readonly senderName: string | undefined;
  /** The words of the message; for media, the source repeats the caption here. */
  readonly text: string | undefined;
  /** The id of the message it quotes, when it quotes one. */
  readonly quotes: string | undefined;
  readonly forwarded: boolean;
  readonly edited: boolean;
  readonly attachment: Attachment | undefined;
};

/** How many rows of a read were not made messages, by reason. A row is counted under the first that applies. */
export type MessagesLeftOut = {
  readonly reaction: number;
  readonly revoked: number;
  readonly deletedForMe: number;
  readonly sticker: number;
  /** Rows with neither text nor media, such as the notices the source keeps among the messages. */
  readonly empty: number;
};

/**
 * One completed read of a conversation over a range of instants, from `from`, included, to `to`, excluded, both UTC
 * instants in whole seconds as wacli writes them: `2026-01-09T03:00:00Z`. `at` is when the source was asked, and
 * `syncedAt` when its archive was last synchronised, if ever. `rows` and `leftOut` are how many rows it returned and how
 * many of them were not messages.
 */
export type ConversationImport = {
  readonly id: string;
  readonly source: Message["source"];
  readonly conversation: string;
  readonly from: string;
  readonly to: string;
  readonly at: string;
  readonly syncedAt: string | undefined;
  readonly rows: number;
  readonly leftOut: MessagesLeftOut;
  readonly result: ImportResult;
};

/**
 * What is kept about one message, under its source, conversation and message id. `missingSince` is the import that
 * first found it gone, while it is; `previous` holds the earlier contents it had under the same key, oldest first.
 */
export type MessageObservation = {
  readonly message: Message;
  readonly firstImport: string;
  readonly missingSince: string | undefined;
  readonly previous: readonly Message[];
};

/** What identifies a message: its source, its conversation, and its id there. */
type Key = Pick<Message, "source" | "conversation" | "message">;

/**
 * What is known of the file of one message's attachment, under the message's source, conversation and id: fetched, with
 * the SHA-256 of its content in hex, its size in bytes and the mime type the source gave, if any; or unavailable,
 * because the source answered with `status` that it no longer serves it. `at` is when the file was fetched, or when it
 * was last tried, as the clock writes it: `2026-01-10T12:30:00.000Z`. A message with no record was not tried yet.
 */
export type AttachmentRecord = Key & { readonly at: string } & (
    | {
        readonly state: "fetched";
        readonly hash: string;
        readonly bytes: number;
        readonly mimeType: string | undefined;
      }
    | { readonly state: "unavailable"; readonly status: number }
  );

/** Where the file of a message's attachment stands: not tried yet, no longer served by its source, or fetched. */
export type AttachmentState = "none" | AttachmentRecord["state"];

/** What moves an attachment: a fetch brings its file, or its source answers that it no longer serves it. */
export type AttachmentEvent = "file-brought" | "not-served";

/**
 * The lifecycle of the file of a message's attachment: for each state, where each event leads. One not yet tried, or
 * unavailable, can be fetched or found unavailable, again and again; a fetched one is final. An event the chart does not
 * list is refused, except the same file fetched again, which changes nothing.
 */
export const attachmentChart: Readonly<
  Record<AttachmentState, Readonly<Partial<Record<AttachmentEvent, AttachmentState>>>>
> = {
  none: { "file-brought": "fetched", "not-served": "unavailable" },
  unavailable: { "file-brought": "fetched", "not-served": "unavailable" },
  fetched: {},
};

/**
 * Every import of a conversation made, every message they brought, and what was found of their attachments' files.
 * Nothing is ever removed: the record of an attachment's file only takes the place of an earlier one for its message.
 */
export type Conversations = {
  readonly imports: readonly ConversationImport[];
  readonly observations: readonly MessageObservation[];
  readonly attachments: readonly AttachmentRecord[];
};

/** A completed read to import: the import without its result, and the messages read. */
export type ConversationImportRequest = Omit<ConversationImport, "result"> & { readonly messages: readonly Message[] };

/** What makes a message of a request inconsistent with the request. */
export type MessageFault =
  | "other-source"
  | "other-conversation"
  | "malformed-time"
  | "outside-range"
  | "repeated-message";

export type ConversationImportRefusal =
  | { readonly reason: "malformed-instant"; readonly field: "from" | "to" }
  | { readonly reason: "range-empty" | "range-reversed" }
  | { readonly reason: MessageFault; readonly message: string };

/** Why the outcome of a fetch was not recorded: what it is about, or what it says, does not hold together. */
export type AttachmentRefusal =
  | { readonly reason: "unknown-message" | "no-attachment" | "already-fetched" }
  | { readonly reason: "malformed"; readonly field: "hash" | "bytes" | "status" | "at" };

export const emptyConversations: Conversations = { imports: [], observations: [], attachments: [] };

/** The conversation and range of instants of a read, or of the attachments to fetch or files to read, from a source. */
export type Scope = Pick<ConversationImport, "source" | "conversation" | "from" | "to">;

const instant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** An instant as the clock writes it, with milliseconds. */
export const clockInstant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** A SHA-256 as the product names a file's content: 64 lowercase hexadecimal characters. */
export const sha256 = /^[0-9a-f]{64}$/;

/** The kinds of attachment whose files are fetched. Videos and the other kinds are left for later. */
const fetchedKinds: readonly Attachment["kind"][] = ["image", "document", "audio"];

type Condition = (request: ConversationImportRequest, message: Message, index: number) => boolean;

/** Each fault, with what the message at `index` of a request must hold not to have it, in the order checked. */
const conditions: readonly (readonly [MessageFault, Condition])[] = [
  ["other-source", (request, message) => message.source === request.source],
  ["other-conversation", (request, message) => message.conversation === request.conversation],
  ["malformed-time", (_request, message) => instant.test(message.at)],
  ["outside-range", withinRange],
  [
    "repeated-message",
    (request, message, index) => request.messages.findIndex((other) => sameMessage(other, message)) === index,
  ],
];

/**
 * Keeps what a read of a conversation brought. A message not seen before becomes an observation; one already kept
 * takes the message read, keeping the earlier one if its content differs, and is no longer missing. One of the
 * conversation in the range that the read did not bring is marked missing since this import, never removed; everything
 * else stays as it was. An import already recorded changes nothing, and a request that does not hold together is
 * refused.
 */
export function recordConversationImport(
  conversations: Conversations,
  request: ConversationImportRequest,
): Outcome<Conversations, ConversationImportRefusal> {
  if (conversations.imports.some((each) => each.id === request.id)) {
    return accepted(conversations);
  }
  const refusal = refusalOf(request);
  if (refusal !== undefined) {
    return refused(refusal);
  }
  const pairs = conversations.observations.map((was) => ({ was, now: observed(was, request) }));
  const added = request.messages
    .filter((message) => !conversations.observations.some((each) => sameMessage(each.message, message)))
    .map((message) => ({ message, firstImport: request.id, missingSince: undefined, previous: [] }));
  const result: ImportResult = {
    added: added.length,
    changed: pairs.filter(({ was, now }) => now.previous.length > was.previous.length).length,
    missing: pairs.filter(({ was, now }) => was.missingSince === undefined && now.missingSince !== undefined).length,
    returned: pairs.filter(({ was, now }) => was.missingSince !== undefined && now.missingSince === undefined).length,
  };
  const { messages: _, ...made } = request;
  return accepted({
    ...conversations,
    imports: [...conversations.imports, { ...made, result }],
    observations: [...pairs.map(({ now }) => now), ...added],
  });
}

/**
 * Records what a fetch found of the file of a message's attachment. The first outcome for a message adds its record; a
 * later one takes its place, as the chart allows: a fetched file is final, and the same file fetched again changes
 * nothing. Refused when the product holds no such message, the message carries no attachment, the hash, size, status or
 * time is malformed, or the outcome goes against a file already fetched.
 */
export function recordAttachment(
  conversations: Conversations,
  record: AttachmentRecord,
): Outcome<Conversations, AttachmentRefusal> {
  const observation = conversations.observations.find((each) => sameMessage(each.message, record));
  if (observation === undefined) {
    return refused({ reason: "unknown-message" });
  }
  if (observation.message.attachment === undefined) {
    return refused({ reason: "no-attachment" });
  }
  const field = malformedField(record);
  if (field !== undefined) {
    return refused({ reason: "malformed", field });
  }
  const current = attachmentRecordOf(conversations, record);
  if (current?.state === "fetched") {
    return record.state === "fetched" && record.hash === current.hash
      ? accepted(conversations)
      : refused({ reason: "already-fetched" });
  }
  return accepted({
    ...conversations,
    attachments:
      current === undefined
        ? [...conversations.attachments, record]
        : conversations.attachments.map((each) => (each === current ? record : each)),
  });
}

/** Where the file of a message's attachment stands, from its record. */
export function attachmentStateOf(conversations: Conversations, key: Key): AttachmentState {
  return attachmentRecordOf(conversations, key)?.state ?? "none";
}

/**
 * The messages whose files to fetch in a conversation's range: those the product holds in the scope, with an image, a
 * document or an audio, not marked missing, and whose file is not fetched yet. Those not tried yet come first, oldest
 * first, then those found unavailable, least recently tried first, so a run that fetches only a few of them gets to
 * every one before trying one again. Those of the same second keep the order they were recorded in.
 */
export function attachmentsToFetch(conversations: Conversations, scope: Scope): readonly Message[] {
  const due = conversations.observations
    .filter(
      ({ message, missingSince }) =>
        inScope(scope, message) &&
        fetchedKinds.some((kind) => kind === message.attachment?.kind) &&
        missingSince === undefined,
    )
    .map(({ message }) => message)
    .toSorted((left, right) => left.at.localeCompare(right.at));
  const unavailable = due
    .flatMap((message) => {
      const record = attachmentRecordOf(conversations, message);
      return record?.state === "unavailable" ? [{ message, triedAt: record.at }] : [];
    })
    .toSorted((left, right) => left.triedAt.localeCompare(right.triedAt))
    .map(({ message }) => message);
  return [...due.filter((message) => attachmentRecordOf(conversations, message) === undefined), ...unavailable];
}

/** The field of a record that is not as the store keeps it, if any. */
function malformedField(record: AttachmentRecord): "hash" | "bytes" | "status" | "at" | undefined {
  if (record.state === "fetched") {
    if (!sha256.test(record.hash)) {
      return "hash";
    }
    if (!isCount(record.bytes)) {
      return "bytes";
    }
  } else if (!(Number.isInteger(record.status) && record.status >= 100 && record.status <= 599)) {
    return "status";
  }
  return clockInstant.test(record.at) ? undefined : "at";
}

/** The record of the file of a message's attachment, when it was tried. */
export function attachmentRecordOf(conversations: Conversations, key: Key): AttachmentRecord | undefined {
  return conversations.attachments.find((each) => sameMessage(each, key));
}

/**
 * How far the kept conversations reach: how many conversations, each by its source and id, have an import, and the
 * latest end of a range any import read, as it was written, which the range excludes.
 */
export type ConversationsReach = { readonly conversations: number; readonly readTo: string };

/**
 * How far the kept conversations reach, or `undefined` when none was ever imported. The ends of the ranges are instants
 * in whole UTC seconds, held to that form when they are imported, so their order as text is their order in time.
 */
export function conversationsReach({ imports }: Conversations): ConversationsReach | undefined {
  const readTo = imports
    .map((each) => each.to)
    .toSorted()
    .at(-1);
  if (readTo === undefined) {
    return undefined;
  }
  const conversations = new Set(imports.map(({ source, conversation }) => JSON.stringify([source, conversation])));
  return { conversations: conversations.size, readTo };
}

function refusalOf(request: ConversationImportRequest): ConversationImportRefusal | undefined {
  const field = (["from", "to"] as const).find((each) => !instant.test(request[each]));
  if (field !== undefined) {
    return { reason: "malformed-instant", field };
  }
  if (request.from >= request.to) {
    return { reason: request.from === request.to ? "range-empty" : "range-reversed" };
  }
  for (const [index, message] of request.messages.entries()) {
    const fault = conditions.find(([, holds]) => !holds(request, message, index));
    if (fault !== undefined) {
      return { reason: fault[0], message: message.message };
    }
  }
  return undefined;
}

/** The observation after the import of `request`. */
function observed(observation: MessageObservation, request: ConversationImportRequest): MessageObservation {
  const message = request.messages.find((each) => sameMessage(each, observation.message));
  if (message === undefined) {
    return inScope(request, observation.message)
      ? { ...observation, missingSince: observation.missingSince ?? request.id }
      : observation;
  }
  const previous = sameContent(message, observation.message)
    ? observation.previous
    : [...observation.previous, observation.message];
  return { ...observation, message, missingSince: undefined, previous };
}

/** Whether a message is of the scope's source and conversation, and within its range. */
export function inScope(scope: Scope, message: Message): boolean {
  return message.source === scope.source && message.conversation === scope.conversation && withinRange(scope, message);
}

/** Whether the message's instant is within the range. Instants of the same format compare as their text does. */
function withinRange(scope: Scope, message: Message): boolean {
  return scope.from <= message.at && message.at < scope.to;
}

function sameMessage(left: Key, right: Key): boolean {
  return left.source === right.source && left.conversation === right.conversation && left.message === right.message;
}

/**
 * Whether two versions of a message say the same. The sender's display name changes whenever the owner renames a
 * contact, and an attachment's file comes to this machine when it is downloaded: neither changes what the message says.
 */
function sameContent(left: Message, right: Message): boolean {
  return (
    sameFields(left, right, ["senderName", "attachment"]) &&
    (left.attachment === undefined || right.attachment === undefined
      ? left.attachment === right.attachment
      : sameFields(left.attachment, right.attachment, ["onMachine"]))
  );
}

/** Whether `left` and `right` hold the same value in every field but those `aside`. */
function sameFields<Value extends Readonly<Record<string, unknown>>>(
  left: Value,
  right: Value,
  aside: readonly (keyof Value)[],
): boolean {
  return Object.entries(left).every(([field, value]) => aside.some((each) => each === field) || right[field] === value);
}
