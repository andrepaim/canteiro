import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Attachment, Message, MessagesLeftOut } from "../core/conversation.ts";
import {
  type Check,
  fieldOf,
  invalidField,
  invalidRow,
  isCount,
  isText,
  oneOf,
  parsed,
  type Unexpected,
  unexpected,
} from "../core/fields.ts";
import { accepted, type Outcome, refused } from "../core/outcome.ts";
import { keepByContent, privateFolder, sizeOf } from "./kept-files.ts";
import type { Run, Unanswered } from "./run.ts";

/** What the preflight found: wacli can be read, and when its archive was last synchronised, if it ever was. */
export type Preflight = { readonly syncedAt: string | undefined };

/** A conversation the owner can choose: a direct one with one person, or a group. */
export type Conversation = {
  /** The conversation's stable id, which a read asks for. */
  readonly id: string;
  readonly kind: "dm" | "group";
  readonly name: string | undefined;
  /** When its last message was sent, if it has one in the archive. */
  readonly lastMessageAt: string | undefined;
};

/** How many conversations of the archive are not direct or group ones, by kind. */
export type ConversationsLeftOut = {
  readonly newsletter: number;
  readonly broadcast: number;
  readonly unknown: number;
};

/** Every direct and group conversation of the archive, most recent first, and how many others it holds. */
export type Listing = { readonly conversations: readonly Conversation[]; readonly leftOut: ConversationsLeftOut };

/**
 * What the read of a conversation asks for: its id, and its messages from the instant `from`, included, to `to`,
 * excluded. Both are UTC instants in whole seconds, as wacli writes the time of a message: `2026-01-09T03:00:00Z`. A
 * day in the job's time zone is the range from its start to the start of the next.
 */
export type Range = { readonly conversation: string; readonly from: string; readonly to: string };

/** The messages of a whole range, how the read went, and when the archive it came from was last synchronised. */
export type Reading = Preflight & {
  readonly messages: readonly Message[];
  readonly leftOut: MessagesLeftOut;
  readonly pages: number;
  readonly rows: number;
};

/** Why a listing or a read is not known to hold everything it should. */
export type Incompleteness =
  | "chats-differ-from-archive"
  | "other-conversation"
  | "outside-range"
  | "out-of-order"
  | "repeated-message"
  | "paging-broken"
  | "more-than-archive"
  | "changed-during-read";

/** What stopped the connector, named so a person can act on it. */
export type Problem =
  | { readonly problem: Unanswered }
  | { readonly problem: "no-read-only-mode" }
  | { readonly problem: "not-signed-in" }
  | { readonly problem: "refused"; readonly message: string }
  | { readonly problem: "not-json" }
  | Unexpected
  | { readonly problem: "invalid-range"; readonly field: "from" | "to" }
  | { readonly problem: "incomplete"; readonly reason: Incompleteness };

/** The message whose attachment a fetch asks for: its conversation's id and its own. */
export type MessageKey = Pick<Message, "conversation" | "message">;

/**
 * What a fetch kept: the SHA-256 of the file's content in hex, which is its name in the folder, its size in bytes, and
 * the mime type wacli gave, if any.
 */
export type Fetched = { readonly hash: string; readonly bytes: number; readonly mimeType: string | undefined };

/**
 * What stopped a fetch, named so a person can act on it: a problem of any call to wacli, or of the attachment. An
 * attachment WhatsApp no longer serves is `unavailable`; a download that failed with another status may be tried again.
 */
export type FetchProblem =
  | Problem
  | { readonly problem: "unavailable" | "download-failed"; readonly status: number }
  | { readonly problem: "no-attachment" | "not-in-archive" | "timed-out" | "file-missing" }
  | { readonly problem: "size-differs"; readonly reported: number; readonly found: number };

/**
 * How long a fetch lets wacli take to download one file, given to it as its own `--timeout`, after which wacli stops
 * and says so. A file can be large and a message does not say its size. A runner that fetches must allow longer.
 */
export const fetchTimeoutSeconds = 600;

/** What `doctor` says of the archive, and its whole answer, to tell whether it changed. */
type Archive = {
  readonly answer: unknown;
  readonly syncedAt: string;
  readonly messages: number;
  readonly chats: number;
};

type Doctor = {
  readonly authenticated: boolean;
  readonly session_revoked: boolean;
  readonly store: { readonly messages: number; readonly chats: number; readonly last_sync_at: string };
};

type Chat = {
  readonly jid: string;
  readonly kind: "dm" | "group" | "newsletter" | "broadcast" | "unknown";
  readonly name: string;
  readonly last_message_ts: string;
};

type Row = {
  readonly ChatJID: string;
  readonly MsgID: string;
  readonly SenderJID: string;
  readonly SenderName: string;
  readonly Timestamp: string;
  readonly FromMe: boolean;
  readonly Text: string;
  readonly quoted_msg_id?: string;
  readonly IsForwarded: boolean;
  readonly ReactionToID: string;
  readonly MediaType: string;
  readonly MediaCaption: string;
  readonly Filename: string;
  readonly MimeType: string;
  readonly LocalPath: string;
  readonly Edited: boolean;
  readonly Revoked: boolean;
  readonly DeletedForMe: boolean;
};

type Download = { readonly bytes: number; readonly mime_type: string };

type PageAnswer = {
  readonly messages: readonly Row[] | null;
  readonly page: { readonly has_more: boolean; readonly next_cursor: string | null };
  readonly source: { readonly last_sync_at: string };
};

/** A page of a read, with the cursor to the next when there is one. */
type Page = { readonly rows: readonly Row[]; readonly next: string | undefined; readonly syncedAt: string };

const pageSize = 500;

/** Go's zero time, which wacli writes for a time that never came. */
const never = "0001-01-01T00:00:00Z";

/** wacli's own text for an audio message, which it writes as the text, and often the caption, of every one. */
const audioPlaceholder = "[Audio]";

const attachmentKinds = ["image", "document", "audio", "video"] as const;

/** What wacli refuses with, in its own words, that the connector names. */
const refusals: ReadonlyMap<string, Problem> = new Map([
  ["unknown flag: --read-only", { problem: "no-read-only-mode" }],
  ["archive changed since cursor; restart the read", { problem: "incomplete", reason: "changed-during-read" }],
]);

const doctorChecks: readonly Check[] = [
  ["authenticated", isBoolean],
  ["session_revoked", isBoolean],
  ["store.messages", isCount],
  ["store.chats", isCount],
  ["store.last_sync_at", isInstant],
];

const chatChecks: readonly Check[] = [
  ["jid", isId],
  ["kind", oneOf("dm", "group", "newsletter", "broadcast", "unknown")],
  ["name", isText],
  ["last_message_ts", isInstant],
];

const pageChecks: readonly Check[] = [
  ["messages", (value) => value === null || Array.isArray(value)],
  ["page.has_more", isBoolean],
  ["page.next_cursor", (value) => value === null || isText(value)],
  ["source.last_sync_at", isInstant],
];

const rowChecks: readonly Check[] = [
  ["ChatJID", isText],
  ["MsgID", isId],
  ["SenderJID", isText],
  ["SenderName", isText],
  ["Timestamp", isInstant],
  ["FromMe", isBoolean],
  ["Text", isText],
  ["quoted_msg_id", (value) => value === undefined || isText(value)],
  ["IsForwarded", isBoolean],
  ["ReactionToID", isText],
  ["MediaType", isText],
  ["MediaCaption", isText],
  ["Filename", isText],
  ["MimeType", isText],
  ["LocalPath", isText],
  ["Edited", isBoolean],
  ["Revoked", isBoolean],
  ["DeletedForMe", isBoolean],
];

type Condition = (row: Row, index: number, rows: readonly Row[], range: Range) => boolean;

/** What every row of a read must hold for the read to be complete, in the order checked. */
const conditions: readonly (readonly [Incompleteness, Condition])[] = [
  ["other-conversation", (row, _index, _rows, range) => row.ChatJID === range.conversation],
  ["outside-range", (row, _index, _rows, range) => range.from <= row.Timestamp && row.Timestamp < range.to],
  ["out-of-order", (row, index, rows) => (rows[index - 1]?.Timestamp ?? "") <= row.Timestamp],
  ["repeated-message", (row, index, rows) => rows.findIndex((other) => other.MsgID === row.MsgID) === index],
];

/** Why a row is not an ordinary message, in the order the reasons apply. */
const reasonsLeftOut: readonly (readonly [keyof MessagesLeftOut, (row: Row) => boolean])[] = [
  ["reaction", (row) => row.ReactionToID !== ""],
  ["revoked", (row) => row.Revoked],
  ["deletedForMe", (row) => row.DeletedForMe],
  ["sticker", (row) => row.MediaType === "sticker"],
  ["empty", (row) => row.MediaType === "" && row.Text === ""],
];

/**
 * Checks that wacli is installed, has its read-only mode, answers as expected and is signed in with a session that was
 * not revoked, and says when its archive was last synchronised.
 */
export async function preflight(run: Run): Promise<Outcome<Preflight, Problem>> {
  const archive = await archiveOf(run);
  return archive.ok ? accepted(preflightOf(archive.value)) : archive;
}

/**
 * Lists the direct and group conversations of the archive, after the preflight, and counts the others by kind. wacli
 * does not say whether a list is whole, so it is asked for one conversation more than its archive holds, and the
 * listing is refused unless it brings exactly as many.
 */
export async function listConversations(run: Run): Promise<Outcome<Listing, Problem>> {
  const archive = await archiveOf(run);
  if (!archive.ok) {
    return archive;
  }
  const answer = await ask(run, ["chats", "list", "--limit", String(archive.value.chats + 1)]);
  if (!answer.ok) {
    return answer;
  }
  if (!Array.isArray(answer.value)) {
    return refused(unexpected("chats"));
  }
  const invalid = invalidRow(answer.value, chatChecks, "chats", 0);
  if (invalid !== undefined) {
    return refused(unexpected(invalid));
  }
  return answer.value.length === archive.value.chats
    ? accepted(listingOf(answer.value as readonly Chat[]))
    : refused(incomplete("chats-differ-from-archive"));
}

/**
 * Reads the messages of one conversation in a range, after the preflight, page by page and oldest first, and keeps
 * the ordinary ones. The read is refused, with no messages, unless every row belongs to the conversation and the range,
 * comes once and in order of time, paging ends as it should, and the archive is the same after the read as before it.
 * wacli itself refuses a page whose cursor was given before the archive changed.
 */
export async function readConversation(run: Run, range: Range): Promise<Outcome<Reading, Problem>> {
  const field = invalidBound(range);
  if (field !== undefined) {
    return refused({ problem: "invalid-range", field });
  }
  const before = await archiveOf(run);
  if (!before.ok) {
    return before;
  }
  const pages = await readPages(run, range, before.value, []);
  if (!pages.ok) {
    return pages;
  }
  const rows = pages.value.flatMap((page) => page.rows);
  const fault = faultIn(rows, range);
  if (fault !== undefined) {
    return refused(incomplete(fault));
  }
  const after = await ask(run, ["doctor"]);
  if (!after.ok) {
    return after;
  }
  return JSON.stringify(after.value) === JSON.stringify(before.value.answer)
    ? accepted({ ...messagesOf(rows), pages: pages.value.length, rows: rows.length, ...preflightOf(before.value) })
    : refused(incomplete("changed-during-read"));
}

/**
 * Fetches the file of one message's attachment into `folder`, which it makes, for its owner only, when missing, and
 * keeps it there under the hash of its content, once. wacli downloads it, in its read-only mode, into a file of the
 * folder named by hashing the message's ids; the fetch is refused unless wacli's answer says its archive was not
 * changed and names that file, and the file is there with the size wacli says. A refused fetch leaves no file behind.
 */
export async function fetchAttachment(
  run: Run,
  key: MessageKey,
  folder: string,
): Promise<Outcome<Fetched, FetchProblem>> {
  const place = resolve(folder);
  await privateFolder(place);
  const temporary = join(place, temporaryName(key));
  await rm(temporary, { force: true });
  try {
    return await fetchInto(run, key, temporary, place);
  } finally {
    await rm(temporary, { force: true });
  }
}

/**
 * Asks wacli, always in its read-only mode and for JSON, and returns what its answer holds or what it refused. `--json`
 * comes first: wacli reports a flag it does not know as JSON only when it has already read `--json`, and a wacli without
 * the read-only mode must say so in a way the connector can read.
 */
async function ask(run: Run, command: readonly string[]): Promise<Outcome<unknown, Problem>> {
  const ran = await run(["--json", "--read-only", ...command]);
  if (!ran.ok) {
    return refused({ problem: ran.refusal });
  }
  const { exitCode, stdout, stderr } = ran.value;
  return exitCode === 0 ? dataIn(stdout) : refusalIn(stderr);
}

/** What an answer that ended well holds, from the envelope wacli prints on stdout. */
function dataIn(stdout: string): Outcome<unknown, Problem> {
  const envelope = parsed(stdout);
  if (!envelope.ok) {
    return envelope;
  }
  return fieldOf(envelope.value, "success") === true
    ? accepted(fieldOf(envelope.value, "data"))
    : refused(unexpected("success"));
}

/** What wacli refused, from the envelope it prints on stderr when it does not end well. */
function refusalIn(stderr: string): Outcome<never, Problem> {
  const envelope = parsed(stderr);
  if (!envelope.ok) {
    return envelope;
  }
  const error = fieldOf(envelope.value, "error");
  if (!isText(error)) {
    return refused(unexpected("error"));
  }
  return refused(refusals.get(error) ?? { problem: "refused", message: error });
}

/** The name of the file a message's attachment is downloaded into: a hash of its ids, never of what the message says. */
function temporaryName(key: MessageKey): string {
  const ids = JSON.stringify([key.conversation, key.message]);
  return `fetching-${createHash("sha256").update(ids).digest("hex")}`;
}

async function fetchInto(
  run: Run,
  key: MessageKey,
  temporary: string,
  folder: string,
): Promise<Outcome<Fetched, FetchProblem>> {
  const answer = await ask(run, [
    "media",
    "download",
    "--chat",
    key.conversation,
    "--id",
    key.message,
    "--output",
    temporary,
    "--timeout",
    `${fetchTimeoutSeconds}s`,
  ]);
  if (!answer.ok) {
    return refused(fetchRefusal(answer.refusal));
  }
  const invalid = invalidField(answer.value, downloadChecks(key, temporary));
  if (invalid !== undefined) {
    return refused(unexpected(invalid));
  }
  const { bytes, mime_type } = answer.value as Download;
  const found = sizeOf(temporary);
  if (found === undefined) {
    return refused({ problem: "file-missing" });
  }
  if (found !== bytes) {
    return refused({ problem: "size-differs", reported: bytes, found });
  }
  return accepted({ hash: await keepByContent(temporary, folder), bytes, mimeType: present(mime_type) });
}

/**
 * What a download's answer must hold: that wacli ran read only and recorded nothing, about the message asked for, and
 * wrote the file at `path`, with its size and mime type.
 */
function downloadChecks(key: MessageKey, path: string): readonly Check[] {
  return [
    ["read_only", oneOf(true)],
    ["recorded", oneOf(false)],
    ["chat", oneOf(key.conversation)],
    ["id", oneOf(key.message)],
    ["path", oneOf(path)],
    ["bytes", isCount],
    ["mime_type", isText],
  ];
}

/** What wacli refused a download with, named when it is about the attachment. */
function fetchRefusal(problem: Problem): FetchProblem {
  if (problem.problem !== "refused") {
    return problem;
  }
  const status = /^download failed with status code (\d+)$/.exec(problem.message)?.[1];
  if (status !== undefined) {
    const code = Number(status);
    return { problem: [403, 404, 410].includes(code) ? "unavailable" : "download-failed", status: code };
  }
  switch (problem.message) {
    case "message has no downloadable media metadata (run `wacli sync` first)":
      return { problem: "no-attachment" };
    case "sql: no rows in result set":
      return { problem: "not-in-archive" };
    case "context deadline exceeded":
      return { problem: "timed-out" };
    default:
      return problem;
  }
}

async function archiveOf(run: Run): Promise<Outcome<Archive, Problem>> {
  const answer = await ask(run, ["doctor"]);
  if (!answer.ok) {
    return answer;
  }
  const invalid = invalidField(answer.value, doctorChecks);
  if (invalid !== undefined) {
    return refused(unexpected(invalid));
  }
  const { authenticated, session_revoked, store } = answer.value as Doctor;
  return authenticated && !session_revoked
    ? accepted({ answer: answer.value, syncedAt: store.last_sync_at, messages: store.messages, chats: store.chats })
    : refused({ problem: "not-signed-in" });
}

function preflightOf(archive: Archive): Preflight {
  return { syncedAt: ever(archive.syncedAt) };
}

function listingOf(chats: readonly Chat[]): Listing {
  const count = (kind: Chat["kind"]) => chats.filter((chat) => chat.kind === kind).length;
  return {
    conversations: chats.flatMap((chat) =>
      chat.kind === "dm" || chat.kind === "group"
        ? [{ id: chat.jid, kind: chat.kind, name: present(chat.name), lastMessageAt: ever(chat.last_message_ts) }]
        : [],
    ),
    leftOut: { newsletter: count("newsletter"), broadcast: count("broadcast"), unknown: count("unknown") },
  };
}

function invalidBound(range: Range): "from" | "to" | undefined {
  if (!isInstant(range.from)) {
    return "from";
  }
  return isInstant(range.to) && range.from < range.to ? undefined : "to";
}

/**
 * Reads the pages after `earlier` until wacli says none follows. A cursor that never ends is stopped once the read
 * holds more rows than the archive does.
 */
async function readPages(
  run: Run,
  range: Range,
  archive: Archive,
  earlier: readonly Page[],
  cursor?: string,
): Promise<Outcome<readonly Page[], Problem>> {
  const page = await readPage(run, range, cursor, rowsIn(earlier));
  if (!page.ok) {
    return page;
  }
  const pages = [...earlier, page.value];
  if (page.value.syncedAt !== archive.syncedAt) {
    return refused(incomplete("changed-during-read"));
  }
  if (rowsIn(pages) > archive.messages) {
    return refused(incomplete("more-than-archive"));
  }
  return page.value.next === undefined ? accepted(pages) : readPages(run, range, archive, pages, page.value.next);
}

/** Reads the page at `cursor`, or the first, whose rows come after `first` rows already read. */
async function readPage(
  run: Run,
  range: Range,
  cursor: string | undefined,
  first: number,
): Promise<Outcome<Page, Problem>> {
  const answer = await ask(run, [
    "messages",
    "list",
    "--chat",
    range.conversation,
    "--after",
    instant(Date.parse(range.from) - 1000),
    "--before",
    range.to,
    "--asc",
    "--limit",
    String(pageSize),
    ...(cursor === undefined ? [] : ["--cursor", cursor]),
  ]);
  if (!answer.ok) {
    return answer;
  }
  const invalid = invalidField(answer.value, pageChecks);
  if (invalid !== undefined) {
    return refused(unexpected(invalid));
  }
  const { messages, page, source } = answer.value as PageAnswer;
  const rows = messages ?? [];
  const invalidInRow = invalidRow(rows, rowChecks, "messages", first);
  if (invalidInRow !== undefined) {
    return refused(unexpected(invalidInRow));
  }
  const next = page.has_more ? page.next_cursor : undefined;
  if (next === null || (next !== undefined && rows.length === 0)) {
    return refused(incomplete("paging-broken"));
  }
  return accepted({ rows, next, syncedAt: source.last_sync_at });
}

function rowsIn(pages: readonly Page[]): number {
  return pages.reduce((sum, page) => sum + page.rows.length, 0);
}

function faultIn(rows: readonly Row[], range: Range): Incompleteness | undefined {
  for (const [index, row] of rows.entries()) {
    const fault = conditions.find(([, holds]) => !holds(row, index, rows, range));
    if (fault !== undefined) {
      return fault[0];
    }
  }
  return undefined;
}

function messagesOf(rows: readonly Row[]): Pick<Reading, "messages" | "leftOut"> {
  const reasons = rows.map((row) => reasonsLeftOut.find(([, applies]) => applies(row))?.[0]);
  const count = (reason: keyof MessagesLeftOut) => reasons.filter((each) => each === reason).length;
  return {
    messages: rows.filter((_, index) => reasons[index] === undefined).map(messageOf),
    leftOut: {
      reaction: count("reaction"),
      revoked: count("revoked"),
      deletedForMe: count("deletedForMe"),
      sticker: count("sticker"),
      empty: count("empty"),
    },
  };
}

function messageOf(row: Row): Message {
  return {
    source: "wacli",
    conversation: row.ChatJID,
    message: row.MsgID,
    at: row.Timestamp,
    fromOwner: row.FromMe,
    sender: present(row.SenderJID),
    senderName: present(row.SenderName),
    text: wordsOf(row, row.Text),
    quotes: present(row.quoted_msg_id ?? ""),
    forwarded: row.IsForwarded,
    edited: row.Edited,
    attachment: row.MediaType === "" ? undefined : attachmentOf(row),
  };
}

function attachmentOf(row: Row): Attachment {
  return {
    kind: attachmentKinds.find((kind) => kind === row.MediaType) ?? "other",
    mimeType: present(row.MimeType),
    fileName: present(row.Filename),
    caption: wordsOf(row, row.MediaCaption),
    onMachine: row.LocalPath !== "",
  };
}

/** The words a row holds in `text`, which for an audio message are only wacli's placeholder. */
function wordsOf(row: Row, text: string): string | undefined {
  return row.MediaType === "audio" && text === audioPlaceholder ? undefined : present(text);
}

function present(text: string): string | undefined {
  return text === "" ? undefined : text;
}

/** A time wacli wrote, or nothing when it wrote Go's zero time. */
function ever(time: string): string | undefined {
  return time === never ? undefined : time;
}

function incomplete(reason: Incompleteness): Problem {
  return { problem: "incomplete", reason };
}

function isBoolean(value: unknown): boolean {
  return typeof value === "boolean";
}

function isId(value: unknown): boolean {
  return isText(value) && value !== "";
}

/** A UTC instant in whole seconds, as wacli writes one: `2026-01-09T15:05:10Z`. */
function isInstant(value: unknown): boolean {
  const time = Date.parse(String(value));
  return Number.isInteger(time / 1000) && instant(time) === value;
}

function instant(time: number): string {
  return new Date(time).toISOString().replace(".000Z", "Z");
}
