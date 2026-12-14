import { accepted, type Outcome, refused } from "./outcome.ts";

/** The time zone of the job's days: the pilot's job is in São Paulo. */
export const jobTimeZone = "America/Sao_Paulo";

/** Days of a time zone as `YYYY-MM-DD`, from `from` to `to`, both included. */
export type Period = { readonly from: string; readonly to: string };

/**
 * Instants in UTC, in whole seconds, as the sources write them: from `from`, included, to `to`, excluded, such as
 * `2026-01-09T03:00:00Z` to `2026-01-10T03:00:00Z`.
 */
export type Instants = { readonly from: string; readonly to: string };

/**
 * Why a period has no range: one of its days is not a day, by its name; it ends before it starts; or its range begins
 * before year 0 or ends after 9999, where no instant of the calendar the sources write can say it.
 */
export type PeriodRefusal =
  | { readonly reason: "not-a-day" | "beyond-the-calendar"; readonly field: "from" | "to" }
  | { readonly reason: "period-reversed" };

const dayLength = 86_400_000;

/**
 * The range of instants that the days of `period` in `zone`, a time zone as `Intl` names it, cover: from the first
 * instant of its first day to the first instant of the day after its last. Each day takes the offset that the zone's
 * rules give it, so a day of summer time starts an hour earlier than one of winter time, the day on which summer time
 * begins has 23 hours and the day it ends 25; a day whose midnight never comes starts at the first instant after it,
 * and one whose midnight comes twice at the first of them.
 */
export function instantsOf(period: Period, zone: string): Outcome<Instants, PeriodRefusal> {
  const field = (["from", "to"] as const).find((each) => !isDay(period[each]));
  if (field !== undefined) {
    return refused({ reason: "not-a-day", field });
  }
  if (daysBetween(period.from, period.to) < 0) {
    return refused({ reason: "period-reversed" });
  }
  const start = startOf(midnightOf(period.from), zone);
  const end = startOf(midnightOf(period.to) + dayLength, zone);
  if (start < midnightOf("0000-01-01")) {
    return refused({ reason: "beyond-the-calendar", field: "from" });
  }
  if (end >= midnightOf("9999-12-31") + dayLength) {
    return refused({ reason: "beyond-the-calendar", field: "to" });
  }
  return accepted({ from: instantAt(start), to: instantAt(end) });
}

/**
 * The day of `zone` on which the instant falls, as `YYYY-MM-DD`. The instant is in UTC as the sources write it, in whole
 * seconds, `2026-01-10T02:59:59Z`, or with milliseconds as the bank writes it, `2026-01-10T02:59:59.999Z`, which are
 * left out: every day of a zone starts on a whole second, so they never move an instant to another day. Its day in the
 * zone is of the years 0000 to 9999.
 */
export function dayIn(instant: string, zone: string): string {
  return dayAt(Math.floor(wallClockOf(instant, zone) / dayLength));
}

/**
 * The time of day on the wall clock of `zone` at the instant, as `HH:MM`, the seconds left out, for an instant as
 * `dayIn` takes it: `2026-01-09T15:05:10Z` is `12:05` in São Paulo.
 */
export function timeIn(instant: string, zone: string): string {
  const clock = wallClockOf(instant, zone);
  const minutes = Math.floor((clock - Math.floor(clock / dayLength) * dayLength) / 60_000);
  return `${padded(Math.floor(minutes / 60), 2)}:${padded(minutes % 60, 2)}`;
}

/**
 * The instant, in milliseconds since 1970 began, at which the wall clock of `zone` would show, in UTC, what it shows at
 * `instant`, whose milliseconds are left out.
 */
function wallClockOf(instant: string, zone: string): number {
  const seconds =
    Number(instant.slice(11, 13)) * 3600 + Number(instant.slice(14, 16)) * 60 + Number(instant.slice(17, 19));
  const time = midnightOf(instant) + seconds * 1000;
  return time + offsetAt(zone, time);
}

/**
 * How many days `to` comes after `from`, negative when it comes before. Each is a day of the Gregorian calendar as
 * `YYYY-MM-DD`, or an instant that starts with its UTC day, as the bank's source gives it: `2026-01-09T17:40:01.051Z`
 * counts as `2026-01-09`, whatever its time.
 */
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

/**
 * The day `count` days after the real day `day`, before it when `count` is negative, as `YYYY-MM-DD`; held within
 * 0000-01-01 and 9999-12-31, so that it is a real day too.
 */
export function dayAfter(day: string, count: number): string {
  const number = daysBetween("1970-01-01", day) + count;
  return dayAt(
    Math.min(Math.max(number, daysBetween("1970-01-01", "0000-01-01")), daysBetween("1970-01-01", "9999-12-31")),
  );
}

/** The periods the owner picks, each ending on the day the owner is in. */
export type Preset = "day" | "week" | "fortnight" | "month";

/**
 * The period a preset names on the day `today`: today alone; from the Monday of today's week to today; the fifteen
 * days that end today; from the first of today's month to today. A period that would start before 0000-01-01 starts on
 * it. `today` is a real day, `YYYY-MM-DD`, that the caller gives; when it is not one, every preset is `today` alone,
 * which is not a period of real days either, so that what takes the period refuses it as it would refuse `today`.
 */
export function presetPeriod(preset: Preset, today: string): Period {
  if (!isDay(today)) {
    return { from: today, to: today };
  }
  const number = daysBetween("1970-01-01", today);
  const back = {
    day: 0,
    week: dayOfWeek(today),
    fortnight: 14,
    month: Number(today.slice(8, 10)) - 1,
  }[preset];
  return { from: dayAt(Math.max(number - back, daysBetween("1970-01-01", "0000-01-01"))), to: today };
}

/**
 * How many days a real day `YYYY-MM-DD` comes after the Monday of its week: 0 on a Monday, 6 on a Sunday. Weeks run
 * from Monday, as Brazil's calendar and the owner's week do.
 */
export function dayOfWeek(day: string): number {
  // 1970-01-01 was a Thursday, three days after a Monday.
  return (((daysBetween("1970-01-01", day) + 3) % 7) + 7) % 7;
}

/**
 * The time an instant names: whole seconds since 1970 began, in UTC, and the digits of its fraction of a second without
 * the zeros that end it, so that two fractions compare as text.
 */
export type Time = { readonly seconds: number; readonly fraction: string };

/**
 * The time of an instant written as ISO 8601 with its offset, as the sources write it, with a fraction of a second of
 * any length or none: `2026-01-10T11:58:41.507112+00:00`, `2026-01-09T17:40:01.051Z`. A text of another form, such as
 * one without an offset, whose time depends on where it is read, or whose day, hour, minute, second or offset is beyond
 * its range, is `undefined`.
 */
export function timeOf(instant: string): Time | undefined {
  // Groups: the day; the hours, minutes and seconds; the digits of the fraction; the offset's sign, hours and minutes.
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(?:Z|([+-])(\d{2}):(\d{2}))$/.exec(instant);
  if (match === null) {
    return undefined;
  }
  // The groups of the day and the clock are always there; those of the fraction and the offset may not be.
  const day = match[1] as string;
  const field = (group: number) => Number(match[group] ?? 0);
  const [hours, minutes, seconds] = [field(2), field(3), field(4)];
  const [offsetHours, offsetMinutes] = [field(7), field(8)];
  if (!isDay(day) || hours > 23 || minutes > 59 || seconds > 59 || offsetHours > 23 || offsetMinutes > 59) {
    return undefined;
  }
  const offset = (match[6] === "-" ? -1 : 1) * (offsetHours * 60 + offsetMinutes) * 60;
  return {
    seconds: daysBetween("1970-01-01", day) * 86_400 + hours * 3600 + minutes * 60 + seconds - offset,
    fraction: (match[5] ?? "").replace(/0+$/, ""),
  };
}

/** Negative when `left` comes before `right`, zero when they are the same time, positive when it comes after. */
export function compareTimes(left: Time, right: Time): number {
  if (left.seconds !== right.seconds) {
    return left.seconds - right.seconds;
  }
  return Number(left.fraction > right.fraction) - Number(left.fraction < right.fraction);
}

/** Whether `text` is a day of the Gregorian calendar written as `YYYY-MM-DD`, from 0000-01-01 to 9999-12-31. */
export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return false;
  }
  const month = Number(text.slice(5, 7));
  const day = Number(text.slice(8, 10));
  return month >= 1 && month <= 12 && day >= 1 && day <= daysIn(Number(text.slice(0, 4)), month);
}

/** How many days the month has in the year. */
function daysIn(year: number, month: number): number {
  if (month === 2) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/**
 * A number for the day that grows by one from each day to the next, so that only the difference of two means
 * anything. Years are counted from March, so that a leap day ends its year: the days of the whole years before, then
 * of the months since March and of the day itself.
 */
function dayNumber(day: string): number {
  const month = Number(day.slice(5, 7));
  const year = Number(day.slice(0, 4)) - (month <= 2 ? 1 : 0);
  const sinceMarch = (month + 9) % 12;
  const leapDays = Math.floor(year / 4) - Math.floor(year / 100) + Math.floor(year / 400);
  return 365 * year + leapDays + Math.floor((153 * sinceMarch + 2) / 5) + Number(day.slice(8, 10));
}

/** The instant, in milliseconds since 1970 began, at which the day of `day`, or of an instant's UTC day, began in UTC. */
function midnightOf(day: string): number {
  return daysBetween("1970-01-01", day) * dayLength;
}

/**
 * The first instant of a day in `zone`, given by the instant its midnight would be if the zone were UTC. Its midnight
 * is that instant moved by the zone's offset on the day before or by its offset on the day after, which differ only
 * when the offset changes: the earlier of the two when its wall clock shows that midnight, else the later.
 */
function startOf(midnight: number, zone: string): number {
  const before = midnight - offsetAt(zone, midnight - dayLength);
  const after = midnight - offsetAt(zone, midnight + dayLength);
  const earlier = Math.min(before, after);
  return earlier + offsetAt(zone, earlier) === midnight ? earlier : Math.max(before, after);
}

// Building a format costs far more than using one, and a page converts many dates: each zone's is built once.
const offsetFormats = new Map<string, Intl.DateTimeFormat>();

/** The format that writes the offset of `zone` from UTC, as `GMT-03:00`. */
function offsetFormatOf(zone: string): Intl.DateTimeFormat {
  return (
    offsetFormats.get(zone) ??
    (offsetFormats
      .set(zone, new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" }))
      .get(zone) as Intl.DateTimeFormat)
  );
}

/**
 * How far the wall clock of `zone` is ahead of UTC at the instant `time`, in milliseconds, by the zone's own rules:
 * minus three hours in São Paulo now, minus two in its summer time of 2018, minus 3:06:28 in its local mean time of
 * 1900. `Intl` writes it as `GMT`, or as `GMT` and the offset: `GMT-03:00`, `GMT+05:30`, `GMT-03:06:28`.
 */
function offsetAt(zone: string, time: number): number {
  const parts = offsetFormatOf(zone).formatToParts(time);
  // A format asked for the name of its time zone always holds one.
  const written = (parts.find((part) => part.type === "timeZoneName") as Intl.DateTimeFormatPart).value;
  const [hours = 0, minutes = 0, seconds = 0] = written.slice(4).split(":").map(Number);
  return (written[3] === "-" ? -1 : 1) * ((hours * 60 + minutes) * 60 + seconds) * 1000;
}

/** The instant `time`, in milliseconds since 1970 began, as the sources write it: `2026-01-09T03:00:00Z`. */
function instantAt(time: number): string {
  const day = Math.floor(time / dayLength);
  const seconds = (time - day * dayLength) / 1000;
  const clock = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return `${dayAt(day)}T${clock.map((each) => padded(each, 2)).join(":")}Z`;
}

/**
 * The day `day` days after 1970-01-01, as `YYYY-MM-DD`, for the days of the years 0000 to 9999. As `dayNumber` does,
 * it counts years from March, so that a leap day ends its year, and in eras of 400 years, which all have as many
 * days: the era, then the year of the era, the day of that year, and its month and day.
 */
function dayAt(day: number): string {
  const sinceEpoch = day + 719_468;
  const era = Math.floor(sinceEpoch / 146_097);
  const ofEra = sinceEpoch - era * 146_097;
  const yearOfEra = Math.floor(
    (ofEra - Math.floor(ofEra / 1460) + Math.floor(ofEra / 36_524) - Math.floor(ofEra / 146_096)) / 365,
  );
  const ofYear = ofEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const sinceMarch = Math.floor((5 * ofYear + 2) / 153);
  const month = sinceMarch < 10 ? sinceMarch + 3 : sinceMarch - 9;
  const year = era * 400 + yearOfEra + (month <= 2 ? 1 : 0);
  return `${padded(year, 4)}-${padded(month, 2)}-${padded(ofYear - Math.floor((153 * sinceMarch + 2) / 5) + 1, 2)}`;
}

function padded(value: number, digits: number): string {
  return String(value).padStart(digits, "0");
}

/** The same day after a non-negative number of months, or the last day of that month if shorter. */
export function monthFrom(day: string, offset: number): string {
  const index = Number(day.slice(5, 7)) - 1 + offset;
  const year = Number(day.slice(0, 4)) + Math.floor(index / 12);
  const month = (index % 12) + 1;
  const date = Math.min(Number(day.slice(8)), daysIn(year, month));
  return `${padded(year, 4)}-${padded(month, 2)}-${padded(date, 2)}`;
}
