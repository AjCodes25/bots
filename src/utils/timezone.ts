export const DEFAULT_TIMEZONE = process.env.BOT_TIMEZONE ?? "Asia/Kolkata";

/**
 * Parses a fixed UTC/GMT offset string such as "UTC+5:30", "UTC-5", "UTC+0", "GMT+8".
 * Returns total offset minutes from UTC, or null if the string is an IANA timezone.
 */
export function parseUtcOffsetMinutes(tz?: string | null): number | null {
  if (!tz) return null;
  const trimmed = tz.trim();
  if (/^(?:utc|gmt)$/i.test(trimmed)) return 0;

  const match = trimmed.match(/^(?:utc|gmt)\s*([+-])\s*(\d{1,2})(?::(\d{2}))?$/i);
  if (!match) return null;

  const sign = match[1] === "-" ? -1 : 1;
  const hours = parseInt(match[2]!, 10);
  const mins = match[3] ? parseInt(match[3], 10) : 0;
  if (mins < 0 || mins > 59) return null;
  const total = sign * (hours * 60 + mins);
  if (total < -12 * 60 || total > 14 * 60) return null;
  return total;
}

/**
 * Parses user input from /settimezone (sign "+" | "-", offset e.g. "5:30", "5.5", "8", "0").
 * Validates range UTC-12 to UTC+14.
 */
export function parseUtcOffsetCommandInput(
  sign: string,
  rawOffset: string
): { stored: string; totalMinutes: number } | null {
  const s = sign === "-" ? "-" : "+";
  const trimmed = rawOffset.trim().replace(/^[+-]/, "");
  if (!trimmed) return null;

  let totalMins = 0;
  const colonMatch = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  const numMatch = trimmed.match(/^(\d{1,2}(?:\.\d+)?)$/);

  if (colonMatch) {
    const h = parseInt(colonMatch[1]!, 10);
    const m = parseInt(colonMatch[2]!, 10);
    if (m < 0 || m > 59) return null;
    totalMins = h * 60 + m;
  } else if (numMatch) {
    totalMins = Math.round(parseFloat(numMatch[1]!) * 60);
  } else {
    return null;
  }

  if (s === "-" && totalMins > 12 * 60) return null;
  if (s === "+" && totalMins > 14 * 60) return null;

  const hh = Math.floor(totalMins / 60);
  const mm = totalMins % 60;
  const finalSign = totalMins === 0 ? "+" : s;
  const stored = mm === 0 ? `UTC${finalSign}${hh}` : `UTC${finalSign}${hh}:${String(mm).padStart(2, "0")}`;

  return {
    stored,
    totalMinutes: (finalSign === "-" ? -1 : 1) * totalMins
  };
}

/**
 * Parses a free-text timezone input from a modal (e.g. "UTC+5:30", "+5:30", "-5", "0", "GMT+1").
 */
export function parseTimezoneModalInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^(?:utc|gmt)$/i.test(trimmed)) return "UTC+0";

  const stripped = trimmed.replace(/^(?:utc|gmt)\s*/i, "");
  const sign = stripped.startsWith("-") ? "-" : "+";
  const parsed = parseUtcOffsetCommandInput(sign, stripped);
  return parsed ? parsed.stored : null;
}

export function getTimeZoneOffsetMs(date: Date, timeZone: string = DEFAULT_TIMEZONE): number {
  const fixedMins = parseUtcOffsetMinutes(timeZone);
  if (fixedMins !== null) {
    return fixedMins * 60 * 1000;
  }

  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23"
    }).formatToParts(date);
    const map: Record<string, number> = {};
    for (const p of parts) {
      if (p.type !== "literal") map[p.type] = parseInt(p.value, 10);
    }
    const asUtc = Date.UTC(map.year!, map.month! - 1, map.day!, map.hour!, map.minute!, map.second!);
    return asUtc - date.getTime();
  } catch {
    return 330 * 60 * 1000; // Fallback IST (+05:30)
  }
}

export function zonedWallTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string = DEFAULT_TIMEZONE
): Date {
  const fixedMins = parseUtcOffsetMinutes(timeZone);
  if (fixedMins !== null) {
    return new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0) - fixedMins * 60 * 1000);
  }

  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const offset1 = getTimeZoneOffsetMs(new Date(utcGuess), timeZone);
  const adjusted = utcGuess - offset1;
  const offset2 = getTimeZoneOffsetMs(new Date(adjusted), timeZone);
  return new Date(utcGuess - offset2);
}

export function getLocalDateParts(
  date: Date = new Date(),
  timeZone: string = DEFAULT_TIMEZONE
): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
} {
  const fixedMins = parseUtcOffsetMinutes(timeZone);
  if (fixedMins !== null) {
    const shifted = new Date(date.getTime() + fixedMins * 60 * 1000);
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
      hour: shifted.getUTCHours(),
      minute: shifted.getUTCMinutes(),
      weekday: shifted.getUTCDay()
    };
  }

  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }).formatToParts(date);
    const map: Record<string, number> = {};
    for (const p of parts) {
      if (p.type !== "literal") map[p.type] = parseInt(p.value, 10);
    }
    const weekday = new Date(Date.UTC(map.year!, map.month! - 1, map.day!)).getUTCDay();
    return {
      year: map.year!,
      month: map.month!,
      day: map.day!,
      hour: map.hour!,
      minute: map.minute!,
      weekday
    };
  } catch {
    return getLocalDateParts(date, "Asia/Kolkata");
  }
}

export function formatLocalDateKey(date: Date = new Date(), timeZone: string = DEFAULT_TIMEZONE): string {
  const p = getLocalDateParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}
