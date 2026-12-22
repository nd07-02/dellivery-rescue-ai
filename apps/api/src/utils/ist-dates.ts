export const IST_TIMEZONE = "Asia/Kolkata";

export function formatIstDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  return `${year}-${month}-${day}`;
}

export function isSundayIst(ymd: string): boolean {
  const noonIst = new Date(`${ymd}T12:00:00+05:30`);
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: IST_TIMEZONE,
    weekday: "short",
  }).format(noonIst);
  return weekday === "Sun";
}

export function addDaysIst(base: Date, days: number): string {
  const todayYmd = formatIstDate(base);
  const start = new Date(`${todayYmd}T12:00:00+05:30`);
  start.setUTCDate(start.getUTCDate() + days);
  return formatIstDate(start);
}

/**
 * Valid re-attempt dates per TMS contract: today to +3 days ahead (IST), excluding Sundays.
 */
export function getValidReattemptDates(now: Date = new Date()): string[] {
  const dates: string[] = [];
  for (let offset = 0; offset <= 3; offset++) {
    const candidate = addDaysIst(now, offset);
    if (!isSundayIst(candidate)) {
      dates.push(candidate);
    }
  }
  return dates;
}

export function isValidReattemptDate(ymd: string, now: Date = new Date()): boolean {
  return getValidReattemptDates(now).includes(ymd);
}
