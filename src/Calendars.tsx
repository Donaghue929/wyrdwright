import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { folded, Marked, spans } from "./searchText";

// A Project's calendars. Each is kept as JSON: what's applied ("data"), and
// edits not yet applied ("draft", saved as you go).
export type CalendarRow = {
  id: string;
  project_id: string;
  data: string;
  draft: string | null;
  // 1 for the calendar the Project uses (one per Project), otherwise 0.
  in_use: number;
  // Its day notes, as JSON (a DayNote list). Older rows have none.
  notes?: string | null;
};

export type Weekday = { id: string; name: string };
export type Month = { id: string; name: string; days: number | null };
// Leap days and days like Gaia's Days of Rest. Edited from step 1b.
export type ExtraDay = {
  id: string;
  name: string;
  count: number;
  // Counted: numbered within the month and week (like 29 February).
  // Uncounted: outside both (like Gaia's Days of Rest).
  counted: boolean;
  month: string;
  after: number;
  // Every year when empty; otherwise every N years, the first being "first".
  every: number | null;
  first: number | null;
};
export type Season = { id: string; name: string; month: string; day: number; colour: string };
// An Age, oldest first. A Lost Age has no calendar of its own and takes no time.
export type Age = {
  id: string;
  name: string;
  // Short form, like "3A". Optional.
  label: string;
  lost: boolean;
  first: number | null;
  // Empty: no known end.
  last: number | null;
  // The weekday its first year starts on; empty uses the calendar's.
  start: string | null;
};
// The present day, kept in the calendar's data. The month is its ID, so
// reordering months can't move it; "text" is how it read when set, for showing
// it if an edit later makes it impossible.
export type PresentDay = {
  age: string | null;
  year: number;
  month: string;
  day: number;
  extra: string | null;
  n: number;
  text: string;
};
// A named stretch of time (a year, a reign, a century). Overlaps are allowed.
// Start and end are kept like the present day: a month ID plus a text snapshot.
export type NamedPeriod = {
  id: string;
  name: string;
  start: PresentDay | null;
  end: PresentDay | null;
  // The end is the calendar's present day, wherever that is now.
  endPresent: boolean;
  // Adds the name after long dates. Off by default.
  show: boolean;
};
// Something that repeats every N days, weeks, months or years from its start.
// With names, each stretch of N gets the next name in turn (like a zodiac).
// Without, it marks the single days it falls on.
export type CycleUnit = "day" | "week" | "month" | "year";
export type Cycle = {
  id: string;
  name: string;
  every: number | null;
  unit: CycleUnit;
  start: PresentDay | null;
  // Empty: it carries on.
  end: PresentDay | null;
  // One per line as typed; blank lines are skipped.
  names: string[];
  // Wraps each name: "Year of the {name}". Empty: the name alone.
  wording: string;
  // Adds the name after long dates. Off by default.
  show: boolean;
};
export type Calendar = {
  name: string;
  hours: number | null;
  week: Weekday[];
  // The weekday Year 1 starts on.
  start: string | null;
  months: Month[];
  extras: ExtraDay[];
  seasons: Season[];
  ages: Age[];
  periods: NamedPeriod[];
  cycles: Cycle[];
  // The Gregorian preset's 100- and 400-year leap-day exceptions.
  gregorian?: boolean;
  presentDay?: PresentDay | null;
};

const newId = () => crypto.randomUUID();

export function readCalendar(json: string): Calendar {
  let c: Partial<Calendar> = {};
  try {
    c = JSON.parse(json);
  } catch {
    // An unreadable calendar opens blank rather than stopping the page.
  }
  return {
    name: c.name ?? "",
    hours: c.hours ?? null,
    week: c.week ?? [],
    start: c.start ?? null,
    months: c.months ?? [],
    extras: c.extras ?? [],
    seasons: c.seasons ?? [],
    ages: c.ages ?? [],
    periods: (c.periods ?? []).map((q) => ({
      id: q.id,
      name: q.name ?? "",
      start: q.start ?? null,
      end: q.end ?? null,
      endPresent: !!q.endPresent,
      show: !!q.show,
    })),
    cycles: (c.cycles ?? []).map((q) => ({
      id: q.id,
      name: q.name ?? "",
      every: q.every ?? null,
      unit: q.unit ?? "year",
      start: q.start ?? null,
      end: q.end ?? null,
      names: q.names ?? [],
      wording: q.wording ?? "",
      show: !!q.show,
    })),
    gregorian: c.gregorian ?? false,
    presentDay: c.presentDay ?? null,
  };
}

function blank(name: string): Calendar {
  return { name, hours: null, week: [], start: null, months: [], extras: [], seasons: [], ages: [], periods: [], cycles: [] };
}

export function gregorian(name: string): Calendar {
  const week = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map(
    (n) => ({ id: newId(), name: n })
  );
  const months = (
    [
      ["January", 31], ["February", 28], ["March", 31], ["April", 30],
      ["May", 31], ["June", 30], ["July", 31], ["August", 31],
      ["September", 30], ["October", 31], ["November", 30], ["December", 31],
    ] as const
  ).map(([n, days]) => ({ id: newId(), name: n, days }));
  return {
    name,
    hours: 24,
    week,
    // 1 January of year 1 was a Monday.
    start: week[0].id,
    months,
    extras: [
      {
        id: newId(),
        name: "Leap day",
        count: 1,
        counted: true,
        month: months[1].id,
        after: 28,
        every: 4,
        first: 4,
      },
    ],
    seasons: [],
    ages: [],
    periods: [],
    cycles: [],
    gregorian: true,
  };
}

// What stops a calendar being applied.
function problems(c: Calendar): string[] {
  const list: string[] = [];
  if (!c.months.length) list.push("Add at least one month.");
  c.months.forEach((m, i) => {
    if (!m.days || m.days < 1 || !Number.isInteger(m.days)) {
      list.push(`${m.name || `Month ${i + 1}`} needs a length of 1 day or more.`);
    }
  });
  const monthName = (id: string) => {
    const i = c.months.findIndex((m) => m.id === id);
    return i < 0 ? null : c.months[i].name || `Month ${i + 1}`;
  };
  const whole = (n: number | null, min: number) => n !== null && Number.isInteger(n) && n >= min;
  c.extras.forEach((x, i) => {
    const name = x.name || `Extra day ${i + 1}`;
    const month = c.months.find((m) => m.id === x.month);
    if (!month) list.push(`${name} needs a month.`);
    else if (!whole(x.after, 0) || (month.days && x.after > month.days)) {
      list.push(`${name}: "after day" must be from 0 to ${month.days ?? "the month's length"}.`);
    }
    if (!whole(x.count, 1)) list.push(`${name} needs a number of days, 1 or more.`);
    if (x.every !== null && (!whole(x.every, 1) || !whole(x.first, 1))) {
      list.push(`${name}: "every" and "first year" must be 1 or more.`);
    }
  });
  c.seasons.forEach((s, i) => {
    const name = s.name || `Season ${i + 1}`;
    const month = c.months.find((m) => m.id === s.month);
    if (!monthName(s.month)) list.push(`${name} needs a month.`);
    else if (!whole(s.day, 1) || (month?.days && s.day > month.days)) {
      list.push(`${name} must start on a day from 1 to ${month?.days ?? "the month's length"}.`);
    }
  });
  c.ages.forEach((a, i) => {
    if (a.lost) return;
    const name = a.name || `Age ${i + 1}`;
    if (!whole(a.first, 1)) list.push(`${name} needs a first year of 1 or more.`);
    else if (a.last !== null && !whole(a.last, a.first!)) {
      list.push(`${name}: its last year can't be before its first.`);
    }
  });
  if (c.hours !== null && !(c.hours > 0)) {
    list.push("Hours per day must be more than 0, or left empty.");
  }
  return list;
}

// ---- Date maths. Years count from 1. Days are the smallest unit. ----

// True if an extra day (or run of them) falls in this year.
export function occurs(c: Calendar, x: ExtraDay, year: number): boolean {
  if (!x.every) return true;
  const first = x.first ?? x.every;
  if (year < first || (year - first) % x.every !== 0) return false;
  // Gregorian: century years are leap years only if divisible by 400.
  return !(c.gregorian && year % 100 === 0 && year % 400 !== 0);
}

// How many of years 1..upTo an extra day falls in, without counting one by one.
function occurrences(c: Calendar, x: ExtraDay, upTo: number): number {
  if (upTo < 1) return 0;
  if (!x.every) return upTo;
  const first = x.first ?? x.every;
  if (upTo < first) return 0;
  let n = Math.floor((upTo - first) / x.every) + 1;
  if (c.gregorian) {
    for (let y = 100; y <= upTo; y += 100) {
      if (y % 400 !== 0 && y >= first && (y - first) % x.every === 0) n--;
    }
  }
  return n;
}

const valid = (x: ExtraDay) => x.count >= 1 && (!x.every || x.every >= 1);
const monthDays = (c: Calendar) => c.months.reduce((s, m) => s + (m.days ?? 0), 0);

// Days in a year, extra days included.
export function yearLength(c: Calendar, year: number): number {
  return (
    monthDays(c) +
    c.extras.filter((x) => valid(x) && occurs(c, x, year)).reduce((s, x) => s + x.count, 0)
  );
}

// Days in years 1 to year - 1. Only the counted ones if "week" (uncounted days
// pause the week).
function daysBefore(c: Calendar, year: number, week = false): number {
  let total = monthDays(c) * (year - 1);
  for (const x of c.extras) {
    if (valid(x) && (x.counted || !week)) total += x.count * occurrences(c, x, year - 1);
  }
  return total;
}

// The Ages that have a calendar, oldest first.
export const realAges = (c: Calendar) => c.ages.filter((a) => !a.lost);
export const findAge = (c: Calendar, id: string | null) =>
  realAges(c).find((a) => a.id === id) ?? null;
const firstYear = (age: Age | null) => age?.first ?? 1;

// One month of one year: its length (counted extra days included), the extra
// days in it, and the weekday it starts on (an index into the week, or null).
export type MonthInYear = {
  month: Month;
  days: number;
  counted: ExtraDay[];
  uncounted: ExtraDay[];
  weekday: number | null;
};

// Without an Age, Year 1 starts on the calendar's weekday.
export function monthsOfYear(c: Calendar, year: number, age: Age | null = null): MonthInYear[] {
  const startDay = weekStart(c, age);
  let week = daysBefore(c, year, true) - daysBefore(c, firstYear(age), true);
  return c.months.map((month) => {
    const here = c.extras.filter(
      (x) => valid(x) && x.month === month.id && occurs(c, x, year)
    );
    const counted = here.filter((x) => x.counted);
    const uncounted = here.filter((x) => !x.counted);
    const days = (month.days ?? 0) + counted.reduce((s, x) => s + x.count, 0);
    const n = c.week.length;
    const weekday = n ? (((startDay + week) % n) + n) % n : null;
    week += days;
    return { month, days, counted, uncounted, weekday };
  });
}

// One day of a year: a day of a month, or the nth day of an uncounted extra
// day (or run of them), which follows day "day" of the month.
export type DayOfYear = { month: number; day: number; extra: string | null; n: number };

export function daysOfYear(c: Calendar, year: number): DayOfYear[] {
  const list: DayOfYear[] = [];
  monthsOfYear(c, year).forEach((m, month) => {
    for (let day = 0; day <= m.days; day++) {
      if (day > 0) list.push({ month, day, extra: null, n: 0 });
      for (const x of m.uncounted) {
        if (x.after === day) {
          for (let n = 1; n <= x.count; n++) list.push({ month, day, extra: x.id, n });
        }
      }
    }
  });
  return list;
}

// A date: an Age (null for a calendar without Ages), a year, and a day in it.
export type DateParts = DayOfYear & { age: string | null; year: number };

// Dates are kept as an Age and a count of days within it (0 = the first day of
// its first year), so a Lost Age between two Ages needs no length.
export function toCount(c: Calendar, date: DateParts): number | null {
  const first = firstYear(findAge(c, date.age));
  if (date.year < first) return null;
  const i = daysOfYear(c, date.year).findIndex(
    (d) => d.month === date.month && d.day === date.day && d.extra === date.extra && d.n === date.n
  );
  if (i < 0) return null;
  return daysBefore(c, date.year) - daysBefore(c, first) + i;
}

export function fromCount(c: Calendar, age: string | null, count: number): DateParts | null {
  if (monthDays(c) < 1 || count < 0 || !Number.isInteger(count)) return null;
  const first = firstYear(findAge(c, age));
  const target = daysBefore(c, first) + count;
  // The last year starting on or before the target: widen, then halve.
  let low = first;
  let high = first + 1;
  while (daysBefore(c, high) <= target) {
    low = high;
    high = first + (high - first) * 2;
  }
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (daysBefore(c, mid) <= target) low = mid;
    else high = mid;
  }
  const day = daysOfYear(c, low)[target - daysBefore(c, low)];
  return day ? { ...day, age, year: low } : null;
}

// A date written out in full: "Duislat, 12 Yellowing, 3A 412". An uncounted day
// reads "Day of Rest 2, Yellowing, 3A 412". Without a week there is no weekday,
// and without Ages the year stands alone.
function formatPlain(c: Calendar, d: DateParts): string {
  const age = findAge(c, d.age);
  const m = monthsOfYear(c, d.year, age)[d.month];
  if (!m) return "";
  const label = age ? age.label || age.name : "";
  const year = `${label ? label + " " : ""}${d.year}`;
  const month = m.month.name || `Month ${d.month + 1}`;
  if (d.extra) {
    const x = c.extras.find((e) => e.id === d.extra);
    const name = x?.name || "Extra day";
    return `${x && x.count > 1 ? `${name} ${d.n}` : name}, ${month}, ${year}`;
  }
  const n = c.week.length;
  let weekday = "";
  if (n && m.weekday !== null) {
    const i = (m.weekday + d.day - 1) % n;
    weekday = `${c.week[i].name || `Day ${i + 1}`}, `;
  }
  return `${weekday}${d.day} ${month}, ${year}`;
}

// Turns a date into what is stored, and back. Coming back gives null when the
// calendar no longer has that day: its month or Age is gone, its year is out of
// the Age's range, or the extra day doesn't fall that year.
export function toPresent(c: Calendar, d: DateParts): PresentDay {
  return {
    age: d.age,
    year: d.year,
    month: c.months[d.month]?.id ?? "",
    day: d.day,
    extra: d.extra,
    n: d.n,
    text: formatPlain(c, d),
  };
}

export function fromPresent(c: Calendar, p: PresentDay): DateParts | null {
  const month = c.months.findIndex((m) => m.id === p.month);
  if (month < 0) return null;
  const age = findAge(c, p.age);
  if (realAges(c).length ? !age : p.age !== null) return null;
  if (p.year < firstYear(age)) return null;
  if (age?.last && p.year > age.last) return null;
  const date: DateParts = { age: p.age, year: p.year, month, day: p.day, extra: p.extra, n: p.n };
  return toCount(c, date) === null ? null : date;
}

// ---- Day notes ----

// A year in an Age (Age null for a calendar without Ages).
export type YearMark = { age: string | null; year: number };
// Writing on one day of the month grid. A repeating note falls on the same day
// every year, from "from" until "until" (empty: it carries on).
export type DayNote = {
  id: string;
  date: PresentDay;
  text: string;
  repeat: boolean;
  from: YearMark | null;
  until: YearMark | null;
};

export function readNotes(json: string | null | undefined): DayNote[] {
  if (!json) return [];
  try {
    const list = JSON.parse(json);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

// Years in order across Ages: Age first (oldest first), then year.
function yearsApart(c: Calendar, a: YearMark, b: YearMark): number {
  const at = (m: YearMark) => c.ages.findIndex((x) => x.id === m.age);
  return at(a) - at(b) || a.year - b.year;
}

// The notes that fall on a day: its own, and repeating ones in range.
export function notesOn(c: Calendar, notes: DayNote[], d: DateParts): DayNote[] {
  const p = toPresent(c, d);
  const here: YearMark = { age: p.age, year: p.year };
  return notes.filter((note) => {
    const q = note.date;
    if (q.month !== p.month || q.day !== p.day || q.extra !== p.extra || q.n !== p.n) return false;
    if (!note.repeat) return q.age === p.age && q.year === p.year;
    const from = note.from ?? { age: q.age, year: q.year };
    if (yearsApart(c, here, from) < 0) return false;
    return !note.until || yearsApart(c, here, note.until) <= 0;
  });
}

// A year (and Age, if the calendar has them) for a repeating note.
function YearPick({
  ages,
  date,
  label,
  value,
  blank,
  onChange,
}: {
  ages: Age[];
  date: DateParts;
  label: string;
  value: YearMark | null;
  blank: boolean;
  onChange: (m: YearMark | null) => void;
}) {
  return (
    <span className="dn-year">
      {label}
      {ages.length > 0 && (
        <select
          aria-label={`${label}: Age`}
          value={value?.age ?? ""}
          onChange={(e) =>
            onChange({ age: e.target.value || null, year: value?.year ?? date.year })
          }
        >
          {blank && !value && <option value="">Age</option>}
          {ages.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name || a.label || "Unnamed Age"}
            </option>
          ))}
        </select>
      )}
      <input
        type="number"
        className="cal-num"
        aria-label={`${label}: year`}
        step="1"
        placeholder={blank ? "carries on" : undefined}
        value={value?.year ?? ""}
        onChange={(e) => {
          const text = e.target.value.trim();
          if (!text) return onChange(blank ? null : value);
          const year = Math.floor(Number(text));
          if (!Number.isFinite(year)) return;
          onChange({ age: value?.age ?? (ages.length ? date.age : null), year });
        }}
      />
    </span>
  );
}


// The notes for the picked day, each in its own box. With none, an empty box
// waits: typing in it makes the note. Emptying a box deletes its note.
function DayNotes({
  cal,
  date,
  notes,
  setNotes,
}: {
  cal: Calendar;
  date: DateParts;
  notes: DayNote[];
  setNotes: (change: (list: DayNote[]) => DayNote[]) => void;
}) {
  // The empty box's note ID, kept so the box isn't rebuilt once it's made.
  const [fresh, setFresh] = useState(newId);
  const ages = realAges(cal);
  const update = (id: string, change: Partial<DayNote>) =>
    setNotes((list) => list.map((n) => (n.id === id ? { ...n, ...change } : n)));
  const shown: (DayNote | null)[] = notes.length ? notes : [null];

  return (
    <div className="dn">
      {shown.map((note) => (
        <div className="dn-note" key={note?.id ?? fresh}>
          <textarea
            aria-label="Note for this day"
            placeholder="Write a note for this day"
            rows={3}
            value={note?.text ?? ""}
            onChange={(e) => {
              const text = e.target.value;
              if (note) return update(note.id, { text });
              if (!text) return;
              const made: DayNote = {
                id: fresh,
                date: toPresent(cal, date),
                text,
                repeat: false,
                from: null,
                until: null,
              };
              setNotes((list) => [...list, made]);
              setFresh(newId());
            }}
            onBlur={(e) => {
              if (note && !e.target.value.trim()) {
                setNotes((list) => list.filter((n) => n.id !== note.id));
              }
            }}
          />
          {note && (
            <div className="dn-repeat">
              <label>
                <input
                  type="checkbox"
                  checked={note.repeat}
                  onChange={(e) =>
                    update(note.id, {
                      repeat: e.target.checked,
                      from: note.from ?? { age: note.date.age, year: note.date.year },
                    })
                  }
                />{" "}
                Repeats every year
              </label>
              {note.repeat && (
                <>
                  <YearPick
                    ages={ages}
                    date={date}
                    label="From"
                    value={note.from ?? { age: note.date.age, year: note.date.year }}
                    blank={false}
                    onChange={(from) => update(note.id, { from })}
                  />
                  <YearPick
                    ages={ages}
                    date={date}
                    label="until"
                    value={note.until}
                    blank
                    onChange={(until) => update(note.id, { until })}
                  />
                </>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ---- Named periods ----

// Days from a to b if they share an Age, else a huge number (ordered by Age gap).
function spanOf(c: Calendar, a: DateParts, b: DateParts): number {
  if (a.age === b.age) {
    const x = toCount(c, a);
    const y = toCount(c, b);
    if (x !== null && y !== null) return y - x;
  }
  return 1e12 + Math.abs(ageOrder(c, b.age) - ageOrder(c, a.age));
}

// A period's end: the present day if it follows that, else its own date.
function endOf(c: Calendar, p: NamedPeriod): DateParts | null {
  if (p.endPresent) return c.presentDay ? fromPresent(c, c.presentDay) : null;
  return p.end ? fromPresent(c, p.end) : null;
}

// Periods whose two dates both exist in the calendar, with those dates.
function resolvedPeriods(c: Calendar) {
  return c.periods.flatMap((p) => {
    const a = p.start ? fromPresent(c, p.start) : null;
    const b = endOf(c, p);
    return a && b ? [{ p, a, b, span: spanOf(c, a, b) }] : [];
  });
}

// The periods that overlap from..to (inclusive), shortest first. A period that
// ends before it starts never matches.
export function periodsOverlapping(c: Calendar, from: DateParts, to: DateParts): NamedPeriod[] {
  return resolvedPeriods(c)
    .filter((r) => compareDates(c, r.a, r.b) <= 0 && compareDates(c, r.a, to) <= 0 && compareDates(c, r.b, from) >= 0)
    .sort((x, y) => x.span - y.span)
    .map((r) => r.p);
}

// ---- Repeating cycles ----

// The weekday (index) an Age's first year starts on.
function weekStart(c: Calendar, age: Age | null): number {
  const own = c.week.findIndex((d) => d.id === age?.start);
  return own >= 0 ? own : Math.max(0, c.week.findIndex((d) => d.id === c.start));
}

// How far the start of Age "to" is from the start of Age "from", in years, days
// and days of the week. Null if that can't be counted: "to" is earlier, or a
// Lost Age or an Age with no last year is in the way.
function reach(c: Calendar, from: string | null, to: string | null) {
  const total = { years: 0, days: 0, counted: 0 };
  if (from === to) return total;
  const a = findAge(c, from);
  const b = findAge(c, to);
  if (!a || !b) return null;
  const i = c.ages.indexOf(a);
  const j = c.ages.indexOf(b);
  if (j < i) return null;
  const n = c.week.length;
  for (let k = i; k < j; k++) {
    const age = c.ages[k];
    if (age.lost || !age.last) return null;
    const first = firstYear(age);
    const counted = daysBefore(c, age.last + 1, true) - daysBefore(c, first, true);
    total.years += age.last - first + 1;
    total.days += daysBefore(c, age.last + 1) - daysBefore(c, first);
    total.counted += counted;
    // The next Age may start on another weekday; skip ahead to match, so a
    // weekly cycle stays on its day.
    const next = c.ages[k + 1];
    if (n && !next.lost) {
      const jump = weekStart(c, next) - (weekStart(c, age) + counted);
      total.counted += ((jump % n) + n) % n;
    }
  }
  return total;
}

// A cycle's usable dates, or why it has no effect yet.
function cycleDates(
  c: Calendar,
  y: Cycle
): { a: DateParts; b: DateParts | null; every: number } | { why: string } {
  const every = y.every;
  if (every === null || !Number.isInteger(every) || every < 1) {
    return { why: "Say how often it repeats (1 or more)." };
  }
  if (!y.start) return { why: "Pick a start for this to take effect." };
  const a = fromPresent(c, y.start);
  const b = y.end ? fromPresent(c, y.end) : null;
  if (!a || (y.end && !b)) return { why: "A date here doesn't exist in this calendar." };
  if (b && compareDates(c, a, b) > 0) return { why: "It ends before it starts." };
  if (y.unit === "week" && !c.week.length) return { why: "This calendar has no week." };
  if (a.extra && (y.unit === "week" || y.unit === "month")) {
    return { why: `To repeat by ${y.unit}s, start on a numbered day.` };
  }
  return { a, b, every };
}

// Where a day sits in a cycle: which turn it is in (0 first), and whether the
// cycle falls on that very day. Null if the cycle doesn't cover the day.
//
// "Days" counts every day. "Weeks" skips uncounted days, as the week does.
// "Months" and "years" keep the start's day, or the month's last day if the
// month is too short for it.
export function cycleAt(c: Calendar, y: Cycle, d: DateParts): { turn: number; falls: boolean } | null {
  const dates = cycleDates(c, y);
  if ("why" in dates) return null;
  const { a, b, every } = dates;
  if (compareDates(c, d, a) < 0 || (b && compareDates(c, d, b) > 0)) return null;
  const base = reach(c, a.age, d.age);
  if (!base) return null;
  const startAge = findAge(c, a.age);
  const age = findAge(c, d.age);
  const result = (elapsed: number, onDay: boolean) => ({
    turn: Math.floor(elapsed / every),
    falls: onDay && elapsed % every === 0,
  });

  if (y.unit === "day") {
    const from = toCount(c, a);
    const to = toCount(c, d);
    if (from === null || to === null) return null;
    return result(base.days + to - from, true);
  }

  if (y.unit === "week") {
    // Counted days from the start of the Age. An uncounted day goes with the
    // day it follows.
    const position = (date: DateParts, its: Age | null) =>
      daysBefore(c, date.year, true) -
      daysBefore(c, firstYear(its), true) +
      monthsOfYear(c, date.year, its)
        .slice(0, date.month)
        .reduce((sum, m) => sum + m.days, 0) +
      date.day -
      1;
    const gone = base.counted + position(d, age) - position(a, startAge);
    const n = c.week.length;
    return {
      turn: Math.floor(Math.floor(gone / n) / every),
      falls: !d.extra && gone % (n * every) === 0,
    };
  }

  const years = base.years + (d.year - firstYear(age)) - (a.year - firstYear(startAge));
  const months = monthsOfYear(c, d.year, age);

  if (y.unit === "month") {
    const gone = years * c.months.length + d.month - a.month;
    const day = Math.min(a.day, months[d.month].days);
    return result(gone - (d.day < day ? 1 : 0), !d.extra && d.day === day);
  }

  const day = a.extra ? a.day : Math.min(a.day, months[a.month].days);
  const early = dayKey(d) < dayKey({ ...a, day });
  const onDay =
    d.month === a.month && d.extra === a.extra && d.n === a.n && (!!a.extra || d.day === day);
  return result(years - (early ? 1 : 0), onDay);
}

const cycleNames = (y: Cycle) => y.names.map((n) => n.trim()).filter(Boolean);

// The wording for one turn of a cycle with names.
export function cycleWording(y: Cycle, turn: number): string {
  const names = cycleNames(y);
  if (!names.length) return "";
  const name = names[turn % names.length];
  const wording = y.wording.trim();
  return wording ? wording.split("{name}").join(name) : name;
}

// What a cycle calls a day: its turn's name, or, for a cycle without names, its
// own name on the days it falls on. Empty otherwise.
export function cycleLabel(c: Calendar, y: Cycle, d: DateParts): string {
  const at = cycleAt(c, y, d);
  if (!at) return "";
  if (cycleNames(y).length) return cycleWording(y, at.turn);
  return at.falls ? y.name.trim() || "Unnamed cycle" : "";
}

// A date written out in full, followed by the periods and cycles it falls in
// that are set to show: "Kascalat, 12 Yellowing, 3A 412 (Year of the Sideways Badger)".
export function formatDate(c: Calendar, d: DateParts): string {
  const names = [
    ...periodsOverlapping(c, d, d)
      .filter((p) => p.show)
      .map((p) => p.name.trim() || "Unnamed period"),
    ...c.cycles
      .filter((y) => y.show)
      .map((y) => cycleLabel(c, y, d))
      .filter(Boolean),
  ];
  const plain = formatPlain(c, d);
  return plain && names.length ? `${plain} (${names.join(", ")})` : plain;
}

// ---- Dates kept in article fields (Born, Died) ----

// Where a day falls within its year, for putting two days of one year in order.
const dayKey = (d: DayOfYear) => d.month * 1_000_000 + d.day * 1000 + (d.extra ? 1 + d.n : 0);
const ageOrder = (c: Calendar, id: string | null) =>
  Math.max(0, realAges(c).findIndex((a) => a.id === id));

// Negative if a is earlier than b, 0 if the same day, positive if later. Works
// across Ages (and Lost Ages), which only need to be in order.
export function compareDates(c: Calendar, a: DateParts, b: DateParts): number {
  return (
    ageOrder(c, a.age) - ageOrder(c, b.age) ||
    a.year - b.year ||
    dayKey(a) - dayKey(b)
  );
}

// Whole years from a to b (a not after b), or null if that can't be worked out:
// across a Lost Age, or an Age with no last year.
export function yearsBetween(c: Calendar, a: DateParts, b: DateParts): number | null {
  const early = (x: DateParts, y: DateParts) => dayKey(y) < dayKey(x);
  if (ageOrder(c, a.age) === ageOrder(c, b.age)) {
    return b.year - a.year - (early(a, b) ? 1 : 0);
  }
  const from = findAge(c, a.age);
  const to = findAge(c, b.age);
  if (!from || !to) return null;
  const i = c.ages.indexOf(from);
  const j = c.ages.indexOf(to);
  if (j <= i) return null;
  // Years left in the first Age, one into the next, and any whole Ages between.
  if (!from.last) return null;
  let years = from.last - a.year + 1 + (b.year - firstYear(to));
  for (let k = i + 1; k < j; k++) {
    const mid = c.ages[k];
    if (mid.lost || !mid.last) return null;
    years += mid.last - firstYear(mid) + 1;
  }
  return years - (early(a, b) ? 1 : 0);
}

// A date as kept in a field: the same shape as the present day, as JSON.
export const storeDate = (c: Calendar, d: DateParts) => JSON.stringify(toPresent(c, d));

export function readStoredDate(value: string): PresentDay | null {
  if (!value.startsWith("{")) return null;
  try {
    const p = JSON.parse(value);
    return typeof p.year === "number" && typeof p.month === "string" && typeof p.day === "number"
      ? { age: p.age ?? null, year: p.year, month: p.month, day: p.day, extra: p.extra ?? null, n: p.n ?? 0, text: String(p.text ?? "") }
      : null;
  } catch {
    return null;
  }
}

// What a Born or Died field holds: nothing, text from before it took dates, a
// real date, or a date this calendar no longer has.
export type DateSlot =
  | { kind: "empty" }
  | { kind: "text"; text: string }
  | { kind: "date"; date: DateParts }
  | { kind: "gone"; text: string };

export function slotOf(c: Calendar, value: string): DateSlot {
  if (!value.trim()) return { kind: "empty" };
  const stored = readStoredDate(value);
  if (!stored) return { kind: "text", text: value.trim() };
  const date = fromPresent(c, stored);
  return date ? { kind: "date", date } : { kind: "gone", text: stored.text };
}

export type DateReport = {
  born: DateSlot;
  died: DateSlot;
  // Red notes to show under each field.
  bornNotes: string[];
  diedNotes: string[];
  // The worked-out age, "unknown" across a Lost Age, or null when there's none.
  age: string | null;
  // True if anything is wrong, for the dot in the article list.
  bad: boolean;
  // The latest birth among biological parents, and the earliest among
  // biological children, for choosing a birth date.
  parentBorn: DateParts | null;
  childBorn: DateParts | null;
};

// Biological relatives of a Character, with their Born field text.
export type Kin = {
  parents: { name: string; born: string }[];
  children: { name: string; born: string }[];
};

export function reportDates(c: Calendar, bornValue: string, diedValue: string, kin?: Kin): DateReport {
  const born = slotOf(c, bornValue);
  const died = slotOf(c, diedValue);
  const notes = (slot: DateSlot) =>
    slot.kind === "text"
      ? ["This isn't a date. Pick one with the calendar button."]
      : slot.kind === "gone"
        ? ["This date doesn't exist in the calendar in use."]
        : [];
  const bornNotes = notes(born);
  const diedNotes = notes(died);
  const present = c.presentDay ? fromPresent(c, c.presentDay) : null;
  if (born.kind === "date" && present && compareDates(c, born.date, present) > 0) {
    bornNotes.push("Born after the present day.");
  }
  if (born.kind === "date" && died.kind === "date" && compareDates(c, died.date, born.date) < 0) {
    diedNotes.push("Died before birth.");
  }
  // Family alerts: born before a parent, or after a child. Same day is fine.
  let parentBorn: DateParts | null = null;
  let childBorn: DateParts | null = null;
  for (const p of kin?.parents ?? []) {
    const s = slotOf(c, p.born);
    if (s.kind !== "date") continue;
    if (!parentBorn || compareDates(c, s.date, parentBorn) > 0) parentBorn = s.date;
    if (born.kind === "date" && compareDates(c, born.date, s.date) < 0) {
      bornNotes.push(`Born before a parent (${p.name}).`);
    }
  }
  for (const k of kin?.children ?? []) {
    const s = slotOf(c, k.born);
    if (s.kind !== "date") continue;
    if (!childBorn || compareDates(c, s.date, childBorn) < 0) childBorn = s.date;
    if (born.kind === "date" && compareDates(c, born.date, s.date) > 0) {
      bornNotes.push(`Born after a child (${k.name}).`);
    }
  }
  let age: string | null = null;
  const end = died.kind === "date" ? died.date : died.kind === "empty" ? present : null;
  if (born.kind === "date" && end && compareDates(c, end, born.date) >= 0) {
    const years = yearsBetween(c, born.date, end);
    age = years === null ? "unknown" : years < 1 ? "under 1 year" : `${years} year${years === 1 ? "" : "s"}`;
  }
  return {
    born,
    died,
    bornNotes,
    diedNotes,
    age,
    bad: bornNotes.length + diedNotes.length > 0,
    parentBorn,
    childBorn,
  };
}

// The season each day of a month is in (index into c.seasons, or -1). Seasons
// run from their start to the next one's, round the end of the year.
export function seasonsOfMonth(c: Calendar, monthIndex: number, days: number): number[] {
  const at = (m: number, d: number) => m * 10000 + d;
  const starts = c.seasons
    .map((s, i) => ({ i, key: at(c.months.findIndex((m) => m.id === s.month), s.day) }))
    .filter((s) => s.key >= 0)
    .sort((a, b) => a.key - b.key);
  if (!starts.length) return Array(days).fill(-1);
  return Array.from({ length: days }, (_, d) => {
    const key = at(monthIndex, d + 1);
    const before = starts.filter((s) => s.key <= key);
    return (before.length ? before[before.length - 1] : starts[starts.length - 1]).i;
  });
}

// Moves one item of a list to another place in it.
function moved<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

// Starts dragging a row by its grip. Rows move as you go, as fields do.
function grab(
  event: React.PointerEvent<HTMLElement>,
  index: number,
  move: (from: number, to: number) => void,
  setHeld: (row: number | null) => void
) {
  if (event.button !== 0) return;
  event.preventDefault();
  const held = event.currentTarget.closest("li")!;
  const list = held.closest("ul")!;
  setHeld(index);
  const follow = (e: PointerEvent) => {
    const rows = Array.from(list.children) as HTMLElement[];
    const from = rows.indexOf(held);
    // How many of the other rows are above the pointer.
    const to = rows.filter((row) => {
      if (row === held) return false;
      const box = row.getBoundingClientRect();
      return e.clientY > box.top + box.height / 2;
    }).length;
    if (from >= 0 && to !== from) {
      move(from, to);
      setHeld(to);
    }
  };
  const stop = () => {
    window.removeEventListener("pointermove", follow);
    window.removeEventListener("pointerup", stop);
    window.removeEventListener("pointercancel", stop);
    setHeld(null);
  };
  window.addEventListener("pointermove", follow);
  window.addEventListener("pointerup", stop);
  window.addEventListener("pointercancel", stop);
}

// Up and Down arrows on a grip move its row too.
function nudge(
  event: React.KeyboardEvent<HTMLElement>,
  index: number,
  length: number,
  move: (from: number, to: number) => void
) {
  const to =
    event.key === "ArrowUp" ? index - 1 : event.key === "ArrowDown" ? index + 1 : -1;
  if (to < 0 || to >= length) return;
  event.preventDefault();
  move(index, to);
  const grip = event.currentTarget;
  // The row has moved; keep the grip focused for the next press.
  requestAnimationFrame(() => {
    const rows = grip.closest("ul")?.children;
    (rows?.[to]?.querySelector(".cal-grip") as HTMLElement | null)?.focus();
  });
}

const SEASON_COLOURS = ["#e0a030", "#5aa040", "#d06a3a", "#4a88c8"];

// One year of a calendar: a bar per month, as long as the month, coloured by season.
function Preview({
  cal,
  year: wanted,
  setYear,
  ageId,
  setAgeId,
}: {
  cal: Calendar;
  year: number;
  setYear: (year: number) => void;
  ageId: string | null;
  setAgeId: (id: string) => void;
}) {
  const ages = realAges(cal);
  const age = findAge(cal, ageId) ?? ages[0] ?? null;
  const first = age?.first && age.first >= 1 ? age.first : 1;
  const last = age?.last && age.last >= first ? age.last : Infinity;
  const year = Math.min(Math.max(wanted, first), last);
  const months = monthsOfYear(cal, year, age);
  const longest = Math.max(1, ...months.map((m) => m.days));
  const total = yearLength(cal, year);
  const extra = total - months.reduce((s, m) => s + (m.month.days ?? 0), 0);
  const dayName = (i: number | null) =>
    i === null ? null : cal.week[i]?.name || `Day ${i + 1}`;
  return (
    <aside className="cal-preview" aria-label="Preview of one year">
      {age && (
        <select
          className="cal-age-pick"
          aria-label="Age"
          value={age.id}
          onChange={(e) => {
            setAgeId(e.target.value);
            setYear(findAge(cal, e.target.value)?.first ?? 1);
          }}
        >
          {ages.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name || a.label || "Unnamed Age"}
            </option>
          ))}
        </select>
      )}
      <div className="cal-year">
        <button title="Previous year" aria-label="Previous year" onClick={() => setYear(Math.max(first, year - 1))}>
          ‹
        </button>
        <label>
          Year{" "}
          <input
            type="number"
            min={first}
            max={last === Infinity ? undefined : last}
            step="1"
            className="cal-num"
            value={year}
            onChange={(e) => {
              const n = Math.floor(Number(e.target.value));
              if (n >= first && n <= last) setYear(n);
            }}
          />
        </label>
        <button title="Next year" aria-label="Next year" onClick={() => setYear(Math.min(last, year + 1))}>
          ›
        </button>
      </div>
      {!months.length && <p className="cal-hint">Add months to see a year.</p>}
      <ol className="cal-bars">
        {months.map((m, i) => {
          const seasons = seasonsOfMonth(cal, i, m.days);
          // Runs of days in the same season, as coloured stretches of the bar.
          const runs: { season: number; days: number }[] = [];
          for (const s of seasons) {
            const last = runs[runs.length - 1];
            if (last && last.season === s) last.days++;
            else runs.push({ season: s, days: 1 });
          }
          const added = m.counted.reduce((s, x) => s + x.count, 0);
          const outside = m.uncounted.reduce((s, x) => s + x.count, 0);
          const title = [
            ...m.counted.map((x) => `${x.name || "Extra day"} ×${x.count} (counted)`),
            ...m.uncounted.map((x) => `${x.name || "Extra day"} ×${x.count} (uncounted)`),
          ].join(", ");
          return (
            <li key={m.month.id}>
              <div
                className="cal-bar"
                style={{ width: `${(m.days / longest) * 100}%` }}
                title={runs
                  .filter((r) => r.season >= 0)
                  .map((r) => cal.seasons[r.season].name || "Season")
                  .join(", ")}
              >
                {runs.map((r, j) => (
                  <span
                    key={j}
                    style={{
                      flexGrow: r.days,
                      background: r.season >= 0 ? cal.seasons[r.season].colour + "66" : undefined,
                    }}
                  />
                ))}
                <b>
                  {m.month.name || `Month ${i + 1}`} {m.days}
                </b>
              </div>
              <small>
                {dayName(m.weekday) && <>starts {dayName(m.weekday)}</>}
                {(added > 0 || outside > 0) && (
                  <span className="cal-plus" title={title}>
                    {added > 0 && ` +${added}`}
                    {outside > 0 && ` +${outside} outside`}
                  </span>
                )}
              </small>
            </li>
          );
        })}
      </ol>
      {months.length > 0 && (
        <p className="cal-hint">
          {total} days{extra > 0 && `, ${extra} extra`}. Bar length = month length,
          colour = season.
        </p>
      )}
    </aside>
  );
}

// Drop-downs for setting a date: Age, year, month, day. For the present day all
// four are chosen. With "partial" (Born and Died) only the year is required: if
// the month or day is left empty the app picks one, and says which first.
function PresentPicker({
  cal,
  start,
  onSet,
  onClear,
  onCancel,
  onPresent,
  partial,
}: {
  cal: Calendar;
  start: DateParts | null;
  onSet: (date: DateParts) => void;
  onClear: () => void;
  onCancel: () => void;
  // Offers "Present day": something still going on.
  onPresent?: () => void;
  partial?: {
    role: "born" | "died";
    notBefore: DateParts | null;
    notAfter?: DateParts | null;
    // What "notBefore" is called, if not the usual.
    earliest?: string;
  };
}) {
  // An end (or a death) can't come before "notBefore": earlier Ages aren't
  // offered, nor earlier years, months and days. A date already set stays choosable.
  const floor = partial?.notBefore ?? null;
  const floorAt = floor ? realAges(cal).findIndex((a) => a.id === floor.age) : -1;
  const ages = realAges(cal).filter((a, i) => i >= floorAt || a.id === start?.age);
  const [ageId, setAgeId] = useState<string | null>(start?.age ?? floor?.age ?? ages[0]?.id ?? null);
  // Only an Age still offered counts: one the earliest date has since ruled
  // out (no longer in the drop-down) gives way to the first one offered.
  const age = ages.find((a) => a.id === ageId) ?? ages[0] ?? null;
  const ageFirst = age?.first && age.first >= 1 ? age.first : 1;
  // The limit applies within its own Age.
  const limited = !!floor && floor.age === (age?.id ?? null) && !(start && compareDates(cal, start, floor) < 0);
  const first = limited ? Math.max(ageFirst, floor!.year) : ageFirst;
  const last = age?.last && age.last >= first ? age.last : Infinity;
  const [yearText, setYearText] = useState(start ? String(start.year) : partial ? "" : String(first));
  const [wantedMonth, setMonth] = useState(start?.month ?? (partial ? -1 : 0));
  const keyOf = (d: DayOfYear) => `${d.day}:${d.extra ?? ""}:${d.n}`;
  const [dayKeyText, setDayKey] = useState(start ? keyOf(start) : partial ? "" : "1::0");
  // The date the app has picked, waiting for a yes.
  const [offer, setOffer] = useState<{ date: DateParts; text: string } | null>(null);
  const hasYear = yearText.trim() !== "";
  const typed = Math.floor(Number(yearText));
  const year = hasYear && Number.isFinite(typed) ? Math.min(Math.max(typed, first), last) : first;
  const months = monthsOfYear(cal, year, age);
  if (!months.length) {
    return (
      <>
        <span className="cal-hint">Add months to this calendar first.</span>
        <button onClick={onCancel}>Cancel</button>
      </>
    );
  }
  // In the limit's own year, its earlier months and days aren't offered.
  const floorYear = limited && year === floor!.year;
  const lowMonth = floorYear ? floor!.month : 0;
  const month =
    wantedMonth < 0 && partial ? -1 : Math.min(Math.max(wantedMonth, lowMonth), months.length - 1);
  const yearDays = daysOfYear(cal, year);
  const days =
    month >= 0
      ? yearDays.filter(
          (d) =>
            d.month === month &&
            !(floorYear && compareDates(cal, { ...d, age: age?.id ?? null, year }, floor!) < 0)
        )
      : [];
  const chosen = partial && dayKeyText === ""
    ? undefined
    : days.find((d) => keyOf(d) === dayKeyText) ?? days.find((d) => !d.extra) ?? days[0];
  const dayLabel = (d: DayOfYear) => {
    if (!d.extra) return String(d.day);
    const x = cal.extras.find((e) => e.id === d.extra);
    return `${x?.name || "Extra day"}${x && x.count > 1 ? ` ${d.n}` : ""} (after ${d.day})`;
  };
  const ageKey = age?.id ?? null;

  // Born and Died: a month and day chosen for the person when left empty.
  // Any valid one, at random, within the limits (Don, 18 Dec).
  function pick() {
    if (!partial) return;
    if (chosen && month >= 0) {
      onSet({ ...chosen, age: ageKey, year });
      return;
    }
    const pool = (month >= 0 ? days : yearDays).filter((d) => !d.extra);
    const list = pool.length ? pool : month >= 0 ? days : yearDays;
    const early = partial.earliest ?? (partial.role === "born" ? "a parent's birth" : "the birth");
    const late = partial.notAfter;
    const at = (d: DayOfYear): DateParts => ({ ...d, age: ageKey, year });
    // Within the same year only: another year is the user's own choice.
    const tooEarly = (d: DateParts) =>
      !!partial.notBefore &&
      partial.notBefore.age === d.age &&
      partial.notBefore.year === d.year &&
      compareDates(cal, d, partial.notBefore) < 0;
    const tooLate = (d: DateParts) =>
      !!late && late.age === d.age && late.year === d.year && compareDates(cal, d, late) > 0;
    const fits = list.filter((d) => !tooEarly(at(d)) && !tooLate(at(d)));
    let date: DateParts;
    let limit = "";
    if (fits.length) {
      date = at(fits[Math.floor(Math.random() * fits.length)]);
    } else {
      // No day fits: the nearest limit.
      date = at(list[0]);
      if (tooEarly(date)) {
        date = partial.notBefore!;
        limit = ` (no earlier than ${early})`;
      }
      if (late && tooLate(date)) {
        date = late;
        limit = " (no later than a child's birth)";
      }
    }
    const what = month >= 0 ? "day" : "month or day";
    setOffer({
      date,
      text: `No ${what} chosen, so ${formatDate(cal, date)} will be used${limit}.`,
    });
  }

  if (offer) {
    return (
      <span className="cal-picker">
        <span>{offer.text}</span>
        <button onClick={() => onSet(offer.date)}>OK</button>
        <button onClick={() => setOffer(null)}>Back</button>
      </span>
    );
  }
  return (
    <span className="cal-picker">
      {ages.length > 0 && (
        <select
          aria-label="Age"
          value={age?.id}
          onChange={(e) => {
            // The year, month and day already picked stay; a year outside
            // the new Age is moved to its nearest year in that Age.
            const next = findAge(cal, e.target.value);
            let low = next?.first && next.first >= 1 ? next.first : 1;
            if (floor && floor.age === e.target.value && !(start && compareDates(cal, start, floor) < 0))
              low = Math.max(low, floor.year);
            const high = next?.last && next.last >= low ? next.last : Infinity;
            setAgeId(e.target.value);
            if (hasYear && Number.isFinite(typed)) setYearText(String(Math.min(Math.max(typed, low), high)));
            else if (!partial) setYearText(String(low));
          }}
        >
          {ages.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name || a.label || "Unnamed Age"}
            </option>
          ))}
        </select>
      )}
      <label>
        Year{" "}
        <input
          type="text"
          inputMode="numeric"
          className="cal-num"
          placeholder={partial ? "required" : undefined}
          title={last === Infinity ? `Year ${first} or later` : `Year ${first} to ${last}`}
          value={yearText}
          onChange={(e) => setYearText(e.target.value.replace(/[^0-9]/g, ""))}
          onBlur={() => setYearText(partial && !hasYear ? "" : String(year))}
        />
      </label>
      <select
        aria-label="Month"
        value={month}
        onChange={(e) => {
          setMonth(Number(e.target.value));
          if (partial) setDayKey("");
        }}
      >
        {partial && <option value={-1}>Month (optional)</option>}
        {months.map((x, i) =>
          i < lowMonth ? null : (
            <option key={x.month.id} value={i}>
              {x.month.name || `Month ${i + 1}`}
            </option>
          )
        )}
      </select>
      <select
        aria-label="Day"
        value={chosen ? keyOf(chosen) : ""}
        disabled={month < 0}
        onChange={(e) => setDayKey(e.target.value)}
      >
        {partial && <option value="">Day (optional)</option>}
        {days.map((d) => (
          <option key={keyOf(d)} value={keyOf(d)}>
            {dayLabel(d)}
          </option>
        ))}
      </select>
      <button
        disabled={partial ? !hasYear : !chosen}
        onClick={() => (partial ? pick() : chosen && onSet({ ...chosen, age: ageKey, year }))}
      >
        Set
      </button>
      <button onClick={onCancel}>Cancel</button>
      {(start || partial) && <button title="Remove this date" onClick={onClear}>Clear</button>}
      {onPresent && <button title="Use the present day" onClick={onPresent}>Present day</button>}
    </span>
  );
}

// A Born or Died field: the date in full, with a button that opens the drop-downs.
export function DateEntry({
  cal,
  value,
  role,
  notBefore,
  notAfter,
  notes,
  readOnly,
  onChange,
  what,
  earliest,
  onPicking,
  startOpen,
  present,
}: {
  cal: Calendar | null;
  value: string;
  role: "born" | "died";
  // An end that may be "present" (still going on), offered while the
  // calendar has a present day.
  present?: boolean;
  // Opens with the drop-downs showing (a date just added).
  startOpen?: boolean;
  // For dates that aren't a birth or death: their names, and a watch on the drop-downs.
  what?: string;
  earliest?: string;
  onPicking?: (open: boolean) => void;
  notBefore: DateParts | null;
  notAfter: DateParts | null;
  notes: string[];
  readOnly: boolean;
  onChange: (value: string) => void;
}) {
  const [picking, setOpen] = useState(!!startOpen);
  const setPicking = (open: boolean) => {
    setOpen(open);
    onPicking?.(open);
  };
  const ongoing = !!present && value === "present";
  const slot = ongoing
    ? ({ kind: "empty" } as DateSlot)
    : cal
      ? slotOf(cal, value)
      : ({ kind: "text", text: value.trim() } as DateSlot);
  const shown = ongoing
    ? "The present day"
    : slot.kind === "date"
      ? cal
        ? formatDate(cal, slot.date)
        : ""
      : slot.kind === "empty"
        ? ""
        : slot.text;
  return (
    <div className="date-entry">
      {picking && cal ? (
        <PresentPicker
          cal={cal}
          start={slot.kind === "date" ? slot.date : null}
          partial={{ role, notBefore, notAfter, earliest }}
          onSet={(date) => {
            onChange(storeDate(cal, date));
            setPicking(false);
          }}
          onClear={() => {
            onChange("");
            setPicking(false);
          }}
          onCancel={() => setPicking(false)}
          onPresent={
            present && cal.presentDay
              ? () => {
                  onChange("present");
                  setPicking(false);
                }
              : undefined
          }
        />
      ) : (
        <>
          <span className={slot.kind === "date" || ongoing ? "date-text" : "date-text plain"}>{shown || "..."}</span>
          {!readOnly && cal && (
            <button
              className="make"
              aria-label={`Pick the ${what ?? (role === "born" ? "birth date" : "death date")}`}
              title="Pick a date from the calendar in use"
              onClick={() => setPicking(true)}
            >
              {slot.kind === "empty" && !ongoing ? "Pick a date" : "Change"}
            </button>
          )}
        </>
      )}
      {notes.map((n) => (
        <p className="error" key={n}>
          {n}
        </p>
      ))}
    </div>
  );
}

// One end of a named period or cycle: its date in full (without period names), and a
// button that opens the drop-downs. A start with no month or day is the first
// day of that year; an end is the last.
function PeriodDate({
  cal,
  value,
  role,
  notBefore,
  label,
  onChange,
  children,
}: {
  cal: Calendar;
  value: PresentDay | null;
  role: "born" | "died";
  notBefore: DateParts | null;
  label: string;
  onChange: (value: PresentDay | null) => void;
  children?: React.ReactNode;
}) {
  const [picking, setPicking] = useState(false);
  const date = value ? fromPresent(cal, value) : null;
  if (picking) {
    return (
      <PresentPicker
        cal={cal}
        start={date}
        partial={{ role, notBefore, earliest: "the start" }}
        onSet={(d) => {
          onChange(toPresent(cal, d));
          setPicking(false);
        }}
        onClear={() => {
          onChange(null);
          setPicking(false);
        }}
        onCancel={() => setPicking(false)}
      />
    );
  }
  return (
    <>
      <span className={date ? "date-text" : "date-text plain"}>
        {date ? formatPlain(cal, date) : value ? value.text : "not set"}
      </span>
      <button title="Pick a date from the calendar in use" className="make" aria-label={label} onClick={() => setPicking(true)}>
        {value ? "Change" : "Pick"}
      </button>
      {children}
    </>
  );
}

// ---- Search ----

// Where picking a result takes the page: a day to show (and pick, to open its
// notes), or nothing when the thing has no date yet. "n" makes a repeat of the
// same place count as new.
// Something from elsewhere in the Project with dates in the calendar in use:
// a Timeline Event or an Article's dates. Shown in the day panel on the days
// it starts and ends. "starts" and "ends" are stored dates.
export type DayItem = {
  key: string;
  title: string;
  starts: string;
  ends: string | null;
  // What the start and end days are called, like "Born" and "Died". A single
  // date uses "single".
  startWord: string;
  endWord: string;
  single: string;
  open: () => void;
  // A second place it can be opened, like the Timeline a tied date is on.
  also?: { label: string; open: () => void };
};

export type CalendarFocus = { calId: string; date: DateParts | null; pick: boolean; n: number };

type Found = {
  key: string;
  calId: string;
  calName: string;
  kind: "Age" | "Cycle" | "Period" | "Note";
  title: string;
  inTitle: [number, number][];
  note: string;
  inNote: [number, number][];
  date: DateParts | null;
  pick: boolean;
};

// Everything in one calendar that the search bars look through: Ages, cycles,
// named periods and day notes (not months, weekdays or seasons). "date" is
// where to show it on the month grid; "pick" selects that day.
export type CalendarHit = {
  id: string;
  kind: "Age" | "Cycle" | "Period" | "Note";
  title: string;
  texts: string[];
  date: DateParts | null;
  pick: boolean;
  calName: string;
};

export function calendarHits(row: CalendarRow): CalendarHit[] {
  const cal = readCalendar(row.data);
  const calName = cal.name || "Untitled";
  const out: CalendarHit[] = [];
  for (const a of cal.ages) {
    const first = a.first && a.first >= 1 ? a.first : 1;
    out.push({
      id: a.id,
      kind: "Age",
      title: a.name || a.label || "Unnamed Age",
      texts: [a.label],
      date: a.lost ? null : { age: a.id, year: first, month: 0, day: 1, extra: null, n: 0 },
      pick: false,
      calName,
    });
  }
  for (const y of cal.cycles) {
    out.push({
      id: y.id,
      kind: "Cycle",
      title: y.name || "Unnamed cycle",
      texts: [...cycleNames(y), y.wording],
      date: y.start ? fromPresent(cal, y.start) : null,
      pick: true,
      calName,
    });
  }
  for (const q of cal.periods) {
    out.push({
      id: q.id,
      kind: "Period",
      title: q.name || "Unnamed period",
      texts: [],
      date: q.start ? fromPresent(cal, q.start) : null,
      pick: true,
      calName,
    });
  }
  for (const n of readNotes(row.notes)) {
    // A repeating note is shown in its first year.
    const p = n.repeat && n.from ? { ...n.date, age: n.from.age, year: n.from.year } : n.date;
    out.push({
      id: n.id,
      kind: "Note",
      title: n.date.text,
      texts: [n.text],
      date: fromPresent(cal, p),
      pick: true,
      calName,
    });
  }
  return out;
}

// The Calendars search bar: finds Ages, cycles, named periods and day notes
// in this Project's calendars (not months, weekdays or seasons).
function CalendarSearch({
  rows,
  onPick,
}: {
  rows: CalendarRow[];
  onPick: (f: Found) => void;
}) {
  const [text, setText] = useState("");
  const [showing, setShowing] = useState(false);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const words = folded(text).text.split(/\s+/).filter(Boolean);

  const found = useMemo(() => {
    if (!words.length) return [];
    const out: Found[] = [];
    for (const row of rows) {
      for (const h of calendarHits(row)) {
        const all = folded([h.title, ...h.texts].join("\n")).text;
        if (!words.every((w) => all.includes(w))) continue;
        let note = "";
        let inNote: [number, number][] = [];
        for (const t of h.texts) {
          const marks = spans(t, words);
          if (marks.length) {
            note = t;
            inNote = marks;
            break;
          }
        }
        out.push({
          key: `${row.id} ${h.kind} ${h.id}`,
          calId: row.id,
          calName: h.calName,
          kind: h.kind,
          title: h.title,
          inTitle: spans(h.title, words),
          note,
          inNote,
          date: h.date,
          pick: h.pick,
        });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, words.join(" ")]);

  useEffect(() => setAt(0), [text]);
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  }, [at]);

  // Ctrl+F puts the cursor in the bar.
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (!e.ctrlKey || e.shiftKey || e.altKey || e.metaKey || e.key.toLowerCase() !== "f") return;
      // Always taken here, so the browser's own find bar never opens.
      e.preventDefault();
      if (document.querySelector("dialog[open]")) return;
      if (document.activeElement?.closest(".scratchpad")) return;
      input.current?.focus();
      input.current?.select();
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  function pick(i: number) {
    const f = found[i];
    if (!f) return;
    setShowing(false);
    onPick(f);
  }

  function snippet(note: string, marks: [number, number][]) {
    const first = marks[0][0];
    const from = first > 30 ? note.lastIndexOf(" ", first - 25) + 1 : 0;
    const shown = note.slice(from, from + 200).replace(/\s+/g, " ");
    return (
      <span className="art-find-note">
        {from > 0 && "…"}
        <Marked text={shown} marks={spans(shown, words)} />
      </span>
    );
  }

  return (
    <span className="art-find cal-find" role="search">
      <input
        ref={input}
        type="search"
        aria-label="Search calendars"
        placeholder="Search Ages, cycles, notes (Ctrl+F)" title="Search Ages, cycles, notes (Ctrl+F)"
        value={text}
        role="combobox"
        aria-expanded={showing && !!words.length}
        aria-controls="cal-find-list"
        onChange={(e) => {
          setText(e.target.value);
          setShowing(true);
        }}
        onFocus={() => setShowing(true)}
        onBlur={() => setShowing(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            setShowing(true);
            setAt((i) => Math.min(i + 1, Math.max(0, found.length - 1)));
          } else if (e.key === "ArrowUp") setAt((i) => Math.max(i - 1, 0));
          else if (e.key === "Enter") pick(at);
          else if (e.key === "Escape") {
            // First Esc closes the list (and clears the words); the next leaves the bar.
            if (showing && text) {
              setText("");
              setShowing(false);
            } else input.current?.blur();
          } else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      />
      {showing && words.length > 0 && (
        <ul className="art-find-list" id="cal-find-list" role="listbox" ref={list}>
          {found.length === 0 && <li className="art-find-none">Nothing matches</li>}
          {found.map((f, i) => (
            <li
              key={f.key}
              role="option"
              aria-selected={i === at}
              className={i === at ? "chosen" : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
              onPointerEnter={() => setAt(i)}
            >
              <span className="art-find-title">
                <Marked text={f.title} marks={f.inTitle} />
              </span>
              <span className="art-find-type">
                {f.kind}
                {rows.length > 1 ? `, ${f.calName}` : ""}
              </span>
              {f.inNote.length > 0 && snippet(f.note, f.inNote)}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

// The month grid. Shows the applied calendar, one month at a time. "present" is
// the calendar's present day, if it has one that still exists.
function MonthView({
  cal,
  unapplied,
  present,
  onMake,
  notes,
  setNotes,
  focus,
  items,
  host,
  seenKey,
}: {
  // The calendar's ID, for remembering where you were.
  seenKey: string;
  // Timeline Events and Article dates, for the day panel.
  items: DayItem[];
  // Where the day panel goes: the empty column beside the month.
  host: HTMLElement | null;
  cal: Calendar;
  unapplied: boolean;
  present: DateParts | null;
  onMake: (date: DateParts) => void;
  // Set by the search bar: a day to show, and maybe pick.
  focus: CalendarFocus | null;
  notes: DayNote[];
  setNotes: (change: (list: DayNote[]) => DayNote[]) => void;
}) {
  const ages = realAges(cal);
  // A search result first, then where you last were, then the present day.
  const seen = focus?.date ? undefined : lastSeen.get(seenKey);
  const start = focus?.date ?? present;
  const [ageId, setAgeId] = useState<string | null>(
    seen ? seen.ageId : start?.age ?? ages[0]?.id ?? null
  );
  const age = findAge(cal, ageId) ?? ages[0] ?? null;
  const first = age?.first && age.first >= 1 ? age.first : 1;
  const last = age?.last && age.last >= first ? age.last : Infinity;
  // Opens on the present day, if there is one.
  const [wanted, setYear] = useState(seen ? seen.year : start?.year ?? first);
  const [wantedMonth, setMonth] = useState(seen ? seen.month : start?.month ?? 0);
  // Days per row when the calendar has no week.
  const [rowLength, setRowLength] = useState(7);
  // Whether the periods list shows under the month name. Remembered, since
  // stacked months can fill the page.
  const [showPeriods, setShowPeriods] = useState(() => {
    try {
      return localStorage.getItem("ww-month-periods") !== "off";
    } catch {
      return true;
    }
  });
  const togglePeriods = (on: boolean) => {
    setShowPeriods(on);
    try {
      localStorage.setItem("ww-month-periods", on ? "on" : "off");
    } catch {
      // Not remembered; it still works for now.
    }
  };
  // The day last clicked.
  const [picked, setPicked] = useState<DateParts | null>(
    seen ? seen.picked : focus?.pick ? focus.date : null
  );
  useEffect(() => {
    remember(seenKey, { ageId, year: wanted, month: wantedMonth, picked });
  }, [seenKey, ageId, wanted, wantedMonth, picked]);
  // Events and Article dates, worked out once, as days of this calendar.
  const resolved = useMemo(() => {
    const at = (v: string | null) => {
      const p = v ? readStoredDate(v) : null;
      return p ? fromPresent(cal, p) : null;
    };
    return items.map((item) => ({ item, s: at(item.starts), e: at(item.ends) }));
  }, [cal, items]);
  const same = (a: DateParts | null, b: DateParts) =>
    !!a && a.age === b.age && a.year === b.year && a.month === b.month &&
    a.day === b.day && a.extra === b.extra && a.n === b.n;
  // What falls on a day, and what that day is to each one.
  const happenings = (d: DateParts) =>
    resolved.flatMap(({ item, s, e }) =>
      e
        ? [
            ...(same(s, d) ? [{ item, word: item.startWord }] : []),
            ...(same(e, d) ? [{ item, word: item.endWord }] : []),
          ]
        : same(s, d)
          ? [{ item, word: item.single }]
          : []
    );
  // A search result picked while this calendar shows.
  useEffect(() => {
    const d = focus?.date;
    if (!d) return;
    setAgeId(d.age);
    setYear(d.year);
    setMonth(d.month);
    setPicked(focus.pick ? d : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n]);
  const year = Math.min(Math.max(wanted, first), last);
  const months = monthsOfYear(cal, year, age);
  if (!months.length) return <p className="cal-hint">Add months to see them here.</p>;
  const index = Math.min(wantedMonth, months.length - 1);
  const m = months[index];
  const columns = cal.week.length || Math.max(1, Math.floor(rowLength) || 7);
  const ageKey = age?.id ?? null;

  const go = (step: 1 | -1) => {
    const to = index + step;
    if (to >= 0 && to < months.length) return setMonth(to);
    const y = year + step;
    if (y < first || y > last) return;
    setYear(y);
    setMonth(step > 0 ? 0 : months.length - 1);
  };
  const atStart = index === 0 && year <= first;
  const atEnd = index === months.length - 1 && year >= last;
  const goPresent = () => {
    if (!present) return;
    setAgeId(present.age);
    setYear(present.year);
    setMonth(present.month);
  };

  // A day of the month on show, as a full date.
  const spot = (d: DayOfYear): DateParts => ({ ...d, month: index, age: ageKey, year });
  const sameDay = (a: DateParts | null, d: DayOfYear) =>
    !!a &&
    a.age === ageKey &&
    a.year === year &&
    a.month === index &&
    a.day === d.day &&
    a.extra === d.extra &&
    a.n === d.n;
  // Days with a note, or a Timeline Event or Article date, get a dot.
  const noted = (d: DayOfYear) => notesOn(cal, notes, spot(d));
  const dated = (d: DayOfYear) => happenings(spot(d));
  const mark = (d: DayOfYear) =>
    (sameDay(present, d) ? " mv-today" : "") +
    (sameDay(picked, d) ? " mv-picked" : "") +
    (noted(d).length || dated(d).length ? " mv-noted" : "");

  // Cycles without names mark the days they fall on.
  const marksOn = (d: DayOfYear) =>
    cal.cycles
      .filter((y) => !cycleNames(y).length)
      .map((y) => cycleLabel(cal, y, spot(d)))
      .filter(Boolean);
  const dayTitle = (d: DayOfYear, marks: string[]) => {
    const first = noted(d).map((n) => n.text.trim().split("\n")[0]).filter(Boolean);
    return (
      [
        [...(sameDay(present, d) ? ["Present day"] : []), ...marks].join(", "),
        ...first,
        ...dated(d).map((h) => `${h.item.title}: ${h.word}`),
      ]
        .filter(Boolean)
        .join("\n") || undefined
    );
  };

  // The month's days in order, with uncounted days where they fall.
  const entries = daysOfYear(cal, year).filter((d) => d.month === index);
  const cells: React.ReactNode[] = [];
  let column = m.weekday ?? 0;
  let paused = false;
  let strip: DayOfYear[] = [];
  const closeStrip = () => {
    if (!strip.length) return;
    cells.push(
      <div className="mv-rest" key={`rest-${cells.length}`}>
        {strip.map((d) => {
          const x = cal.extras.find((e) => e.id === d.extra);
          const marks = marksOn(d);
          return (
            <button
              type="button"
              className={"mv-xday" + mark(d)}
              key={d.n}
              title={dayTitle(d, marks)}
              onClick={() => setPicked(spot(d))}
            >
              {x?.name || "Extra day"}
              {x && x.count > 1 ? ` ${d.n}` : ""}
              {marks.length > 0 && <span className="mv-mark"> • {marks.join(", ")}</span>}
            </button>
          );
        })}
      </div>
    );
    strip = [];
    paused = true;
  };
  entries.forEach((d, i) => {
    if (d.extra) {
      strip.push(d);
      return;
    }
    closeStrip();
    const place = i === 0 || paused ? { gridColumn: (column % columns) + 1 } : undefined;
    paused = false;
    const marks = marksOn(d);
    cells.push(
      <button
        type="button"
        className={"mv-day" + mark(d)}
        key={d.day}
        style={place}
        title={dayTitle(d, marks)}
        onClick={() => setPicked(spot(d))}
      >
        {d.day}
        {marks.map((mark, k) => (
          <span className="mv-mark" key={k}>
            {mark}
          </span>
        ))}
      </button>
    );
    column++;
  });
  closeStrip();

  const seasons = seasonsOfMonth(cal, index, m.days);
  const runs: { season: number; days: number }[] = [];
  for (const sn of seasons) {
    const end = runs[runs.length - 1];
    if (end && end.season === sn) end.days++;
    else runs.push({ season: sn, days: 1 });
  }
  const names = runs.filter((x) => x.season >= 0).map((x) => cal.seasons[x.season].name || "Season");
  const periodNames =
    entries.length > 0
      ? periodsOverlapping(cal, spot(entries[0]), spot(entries[entries.length - 1])).map(
          (q) => q.name.trim() || "Unnamed period"
        )
      : [];
  const named = cal.cycles.filter((y) => cycleNames(y).length);
  const cycleList = [
    ...new Set(named.flatMap((y) => entries.map((d) => cycleLabel(cal, y, spot(d))).filter(Boolean))),
  ];
  const era = age ? age.label || age.name : "";
  const title = `${m.month.name || `Month ${index + 1}`}, ${era ? era + " " : ""}${year}`;
  // The clicked day is offered only while it's on screen.
  const offer =
    picked && picked.age === ageKey && picked.year === year && picked.month === index
      ? picked
      : null;
  const offerIsToday =
    !!offer && !!present && present.age === offer.age && present.year === offer.year &&
    present.month === offer.month && present.day === offer.day &&
    present.extra === offer.extra && present.n === offer.n;

  // The day panel: everything about the clicked day.
  const daySeason = offer && !offer.extra ? seasons[offer.day - 1] ?? -1 : -1;
  const dayPeriods = offer
    ? periodsOverlapping(cal, offer, offer).map((q) => q.name.trim() || "Unnamed period")
    : [];
  const dayCycles = offer ? cal.cycles.map((y) => cycleLabel(cal, y, offer)).filter(Boolean) : [];
  const dayThings = offer ? happenings(offer) : [];
  const panel = (
    <div className="cal-day-in">
      {!offer ? (
        <p className="cal-hint">Click a day to see what's on it.</p>
      ) : (
        <>
          <h3>{formatPlain(cal, offer)}</h3>
          <p className="mv-pick" role="status">
            {offerIsToday ? (
              <span className="cal-hint">This is the present day.</span>
            ) : (
              <button title="Set this day as the present day" onClick={() => onMake(offer)}>Make this the present day</button>
            )}
          </p>
          {(daySeason >= 0 || dayPeriods.length > 0 || dayCycles.length > 0) && (
            <dl className="cal-day-facts">
              {daySeason >= 0 && (
                <>
                  <dt>Season</dt>
                  <dd>{cal.seasons[daySeason].name || "Season"}</dd>
                </>
              )}
              {dayPeriods.length > 0 && (
                <>
                  <dt>{dayPeriods.length === 1 ? "Period" : "Periods"}</dt>
                  <dd>{dayPeriods.join(", ")}</dd>
                </>
              )}
              {dayCycles.length > 0 && (
                <>
                  <dt>Cycles</dt>
                  <dd>{dayCycles.join(", ")}</dd>
                </>
              )}
            </dl>
          )}
          <h4>On this day</h4>
          {dayThings.length ? (
            <ul className="cal-day-list">
              {dayThings.map(({ item, word }) => (
                <li key={item.key + word}>
                  <button className="jump" onClick={item.open}>
                    {item.title}
                  </button>
                  <span className="cal-hint"> {word}</span>
                  {item.also && (
                    <>
                      {" \u00B7 "}
                      <button className="jump cal-day-also" onClick={item.also.open}>
                        {item.also.label}
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="cal-hint">No Timeline Events or Article dates.</p>
          )}
          <h4>Notes</h4>
          <DayNotes
            key={JSON.stringify(offer)}
            cal={cal}
            date={offer}
            notes={notesOn(cal, notes, offer)}
            setNotes={setNotes}
          />
        </>
      )}
    </div>
  );

  return (
    <div className="mv">
      {unapplied && (
        <p className="cal-hint">
          Showing the last good version. Open Edit and fix the problems listed to bring the rest in.
        </p>
      )}
      <div className="mv-bar">
        <button title="Previous month" aria-label="Previous month" disabled={atStart} onClick={() => go(-1)}>
          ‹
        </button>
        <strong>{title}</strong>
        <button title="Next month" aria-label="Next month" disabled={atEnd} onClick={() => go(1)}>
          ›
        </button>
        <button disabled={!present} title="Go to the present day" onClick={goPresent}>
          Present day
        </button>
        {(cal.periods.length > 0 || named.length > 0) && (
          <label title="Hide this if stacked months take up too much room">
            <input
              type="checkbox"
              checked={showPeriods}
              onChange={(e) => togglePeriods(e.target.checked)}
            />{" "}
            {named.length > 0 ? "Show periods and cycles" : "Show periods"}
          </label>
        )}
        <span className="mv-gap" />
        {ages.length > 0 && (
          <select
            aria-label="Age"
            value={age?.id}
            onChange={(e) => {
              setAgeId(e.target.value);
              setYear(findAge(cal, e.target.value)?.first ?? 1);
            }}
          >
            {ages.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name || a.label || "Unnamed Age"}
              </option>
            ))}
          </select>
        )}
        <label>
          Year{" "}
          <input
            type="number"
            className="cal-num"
            min={first}
            max={last === Infinity ? undefined : last}
            step="1"
            value={year}
            onChange={(e) => {
              const n = Math.floor(Number(e.target.value));
              if (n >= first && n <= last) setYear(n);
            }}
          />
        </label>
        <select
          aria-label="Month"
          value={index}
          onChange={(e) => setMonth(Number(e.target.value))}
        >
          {months.map((x, i) => (
            <option key={x.month.id} value={i}>
              {x.month.name || `Month ${i + 1}`}
            </option>
          ))}
        </select>
      </div>
      {runs.length > 0 && names.length > 0 && (
        <div className="mv-seasons" title={names.join(", ")}>
          {runs.map((x, i) => (
            <span
              key={i}
              style={{
                flexGrow: x.days,
                background: x.season >= 0 ? cal.seasons[x.season].colour + "99" : undefined,
              }}
            />
          ))}
        </div>
      )}
      {names.length > 0 && <p className="mv-note">{names.join(", ")}</p>}
      {showPeriods && periodNames.length > 0 && <p className="mv-note">Periods: {periodNames.join(", ")}</p>}
      {showPeriods && cycleList.length > 0 && <p className="mv-note">Cycles: {cycleList.join(", ")}</p>}
      <div className="mv-grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {cal.week.map((d, i) => (
          <div className="mv-head" key={d.id}>
            {d.name || `Day ${i + 1}`}
          </div>
        ))}
        {cells}
      </div>
      {host ? createPortal(panel, host) : panel}
      {!cal.week.length && (
        <label className="cal-hint">
          No week, so days run in rows of{" "}
          <input
            type="number"
            className="cal-num"
            min="1"
            step="1"
            value={rowLength}
            onChange={(e) => setRowLength(Math.max(1, Math.floor(Number(e.target.value)) || 1))}
          />
        </label>
      )}
    </div>
  );
}

const NO_ITEMS: DayItem[] = [];

// The month and day last shown for each calendar, so coming back to Calendars
// opens where you left off, even after a restart. A calendar that has since
// changed may not have that day any more: MonthView keeps the year and month
// in range, and a picked day that's gone simply isn't shown.
type Seen = { ageId: string | null; year: number; month: number; picked: DateParts | null };
const SEEN_KEY = "ww-calendar-seen";
const lastSeen = new Map<string, Seen>(
  (() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}");
      return saved && typeof saved === "object" ? Object.entries(saved as Record<string, Seen>) : [];
    } catch {
      return [];
    }
  })()
);
function remember(id: string, seen: Seen) {
  lastSeen.set(id, seen);
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(Object.fromEntries(lastSeen)));
  } catch {
    // Not remembered past a restart; it still works until then.
  }
}
// The last Project search jump acted on (see Calendars).
let usedJump = 0;

const number = (text: string) => (text.trim() === "" ? null : Number(text));

export default function Calendars({
  project,
  calendars,
  setCalendars,
  save,
  chosenId,
  setChosenId,
  jump,
  trashButton,
  dayItems,
}: {
  // Timeline Events and Article dates, for the day panel of the calendar in use.
  dayItems?: DayItem[];
  // The Trash button, at the very bottom of the list.
  trashButton?: React.ReactNode;
  // From the Project search: a place to show, as the bar here would take us.
  jump?: CalendarFocus | null;
  project: string;
  calendars: CalendarRow[];
  setCalendars: (change: (list: CalendarRow[]) => CalendarRow[]) => void;
  save: (sql: string, values: (string | number | null)[]) => void;
  // The calendar shown, kept by the app so it can be reopened next time.
  chosenId: string | null;
  setChosenId: (id: string | null) => void;
}) {
  const mine = calendars.filter((c) => c.project_id === project);
  const [choosing, setChoosing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // True while the present day's drop-downs are showing.
  const [picking, setPicking] = useState(false);
  // Calendars open on View; Edit shows the form.
  const [editing, setEditing] = useState(false);
  // The year shown in the preview.
  const [year, setYear] = useState(1);
  const [ageId, setAgeId] = useState<string | null>(null);
  // The row being dragged: [list, index].
  const [held, setHeld] = useState<[string, number] | null>(null);
  // Where the search bar last took us.
  // A Project search jump is used once, so coming back later opens where you
  // left off instead.
  const [focus, setFocus] = useState<CalendarFocus | null>(
    jump && jump.n > usedJump ? jump : null
  );
  // The empty column beside the month, where the day panel goes.
  const [dayHost, setDayHost] = useState<HTMLElement | null>(null);
  // Something picked in the Project search while this page shows.
  useEffect(() => {
    if (!jump || jump.n <= usedJump) return;
    usedJump = jump.n;
    setFocus(jump);
    setEditing(!jump.date);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump?.n]);
  const showAsModal = useCallback((box: HTMLDialogElement | null) => {
    if (box && !box.open) box.showModal();
  }, []);

  // The calendar the Project uses. Its present day is the Project's.
  const inUse = mine.find((c) => c.in_use === 1) ?? mine[0] ?? null;
  const row = mine.find((c) => c.id === chosenId) ?? inUse ?? undefined;
  const cal = row ? readCalendar(row.draft ?? row.data) : null;
  // True while edits that can't take effect yet are held back (see edit()).
  const unapplied = !!row && row.draft !== null && row.draft !== row.data;
  // What's applied: the month grid and the present day go by this.
  const applied = row ? readCalendar(row.data) : null;
  const appliedPresent =
    applied && applied.presentDay ? fromPresent(applied, applied.presentDay) : null;
  // The top line shows the calendar being viewed (its applied data).
  const useCal = applied;
  const usePresent = useCal?.presentDay ?? null;
  const useResolved = appliedPresent;
  // The latest version, so quick edits (a drag) each build on the one before.
  const latest = useRef(row);
  latest.current = row;

  function choose(id: string) {
    setChosenId(id);
    setEditing(false);
    setChoosing(false);
  }

  // The first calendar in a Project is the one in use.
  function makeCalendar(kind: "blank" | "gregorian", inUseNow: boolean) {
    const names = new Set(mine.map((c) => readCalendar(c.data).name));
    const base = kind === "blank" ? "New calendar" : "Gregorian";
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
    const made: CalendarRow = {
      id: newId(),
      project_id: project,
      data: JSON.stringify(kind === "blank" ? blank(name) : gregorian(name)),
      draft: null,
      in_use: inUseNow ? 1 : 0,
    };
    save(
      "INSERT INTO calendars (id, project_id, data, draft, in_use) VALUES ($1, $2, $3, NULL, $4)",
      [made.id, made.project_id, made.data, made.in_use]
    );
    setCalendars((list) => [...list, made]);
    choose(made.id);
  }

  const add = (kind: "blank" | "gregorian") => makeCalendar(kind, mine.length === 0);

  function setInUse(id: string) {
    save(
      "UPDATE calendars SET in_use = CASE WHEN id = $1 THEN 1 ELSE 0 END WHERE project_id = $2",
      [id, project]
    );
    setCalendars((list) =>
      list.map((c) => (c.project_id === project ? { ...c, in_use: c.id === id ? 1 : 0 } : c))
    );
  }

  // Every Project has a calendar in use: a Gregorian one if it has none yet, and
  // the first if it has some but none is marked.
  const ensured = useRef<string | null>(null);
  useEffect(() => {
    if (ensured.current === project) return;
    ensured.current = project;
    // (A Project with no calendar gets a Gregorian one from the app itself.)
    if (mine.length && !mine.some((c) => c.in_use === 1)) setInUse(mine[0].id);
    // Changes left unapplied before edits took effect at once: apply those that are fine.
    for (const c of mine) {
      if (c.draft !== null && problems(readCalendar(c.draft)).length === 0) {
        const data = c.draft;
        save("UPDATE calendars SET data = $1, draft = NULL WHERE id = $2", [data, c.id]);
        setCalendars((list) => list.map((x) => (x.id === c.id ? { ...x, data, draft: null } : x)));
      }
    }
  }, [project, mine.length]);

  // The present day lives in the calendar's data. A held-back draft gets the
  // same date, so the present day isn't lost when the draft takes effect.
  function setPresent(target: CalendarRow, date: DateParts | null) {
    const now = latest.current?.id === target.id ? latest.current : target;
    const c = readCalendar(now.data);
    const presentDay = date ? toPresent(c, date) : null;
    const data = JSON.stringify({ ...c, presentDay });
    let draft = now.draft;
    if (draft !== null) {
      draft = JSON.stringify({ ...readCalendar(draft), presentDay });
      if (draft === data) draft = null;
    }
    if (latest.current?.id === target.id) latest.current = { ...now, data, draft };
    save("UPDATE calendars SET data = $1, draft = $2 WHERE id = $3", [data, draft, target.id]);
    setCalendars((list) => list.map((x) => (x.id === target.id ? { ...x, data, draft } : x)));
  }

  // Every edit takes effect at once, and is saved. If it leaves the calendar
  // with a problem (a month with no length yet, say) it is kept as a draft and
  // the last good version stays in use until the problem is fixed.
  const history = useRef(new Map<string, { stack: string[]; at: number }>());
  const [undoable, setUndoable] = useState(0);

  function put(now: CalendarRow, json: string) {
    const ok = problems(readCalendar(json)).length === 0;
    const data = ok ? json : now.data;
    const draft = ok || json === now.data ? null : json;
    latest.current = { ...now, data, draft };
    save("UPDATE calendars SET data = $1, draft = $2 WHERE id = $3", [data, draft, now.id]);
    setCalendars((list) => list.map((c) => (c.id === now.id ? { ...c, data, draft } : c)));
  }

  // Day notes are saved apart from the calendar, so they need no applying.
  function changeNotes(change: (list: DayNote[]) => DayNote[]) {
    const now = latest.current;
    if (!now) return;
    const notes = JSON.stringify(change(readNotes(now.notes)));
    latest.current = { ...now, notes };
    save("UPDATE calendars SET notes = $1 WHERE id = $2", [notes, now.id]);
    setCalendars((list) => list.map((c) => (c.id === now.id ? { ...c, notes } : c)));
  }

  function edit(change: (c: Calendar) => Calendar) {
    const now = latest.current;
    if (!now) return;
    const before = now.draft ?? now.data;
    const json = JSON.stringify(change(readCalendar(before)));
    if (json === before) return;
    // A burst of typing is one step to undo.
    const h = history.current.get(now.id) ?? { stack: [], at: 0 };
    if (Date.now() - h.at > 800) h.stack = [...h.stack.slice(-49), before];
    h.at = Date.now();
    history.current.set(now.id, h);
    setUndoable((n) => n + 1);
    put(now, json);
  }

  function undo() {
    const now = latest.current;
    const h = now && history.current.get(now.id);
    const back = h?.stack.pop();
    if (!now || back === undefined) return;
    h!.at = 0;
    setUndoable((n) => n + 1);
    // The present day isn't part of what is undone.
    put(now, JSON.stringify({ ...readCalendar(back), presentDay: readCalendar(now.data).presentDay }));
  }

  function remove() {
    // The one in use can't go: another has to be chosen first.
    if (!row || row.in_use === 1) return;
    save("DELETE FROM calendars WHERE id = $1", [row.id]);
    setCalendars((list) => list.filter((c) => c.id !== row.id));
    setChosenId(null);
    setDeleting(false);
  }

  const moveDay = (from: number, to: number) =>
    edit((c) => ({ ...c, week: moved(c.week, from, to) }));
  const moveMonth = (from: number, to: number) =>
    edit((c) => ({ ...c, months: moved(c.months, from, to) }));
  const moveAge = (from: number, to: number) =>
    edit((c) => ({ ...c, ages: moved(c.ages, from, to) }));
  const setAge = (id: string, part: Partial<Age>) =>
    edit((c) => ({ ...c, ages: c.ages.map((a) => (a.id === id ? { ...a, ...part } : a)) }));
  const addAge = (lost: boolean) =>
    edit((c) => ({
      ...c,
      ages: [
        ...c.ages,
        { id: newId(), name: "", label: "", lost, first: lost ? null : 1, last: null, start: null },
      ],
    }));
  const setMonth = (id: string, part: Partial<Month>) =>
    edit((c) => ({
      ...c,
      months: c.months.map((m) => (m.id === id ? { ...m, ...part } : m)),
    }));

  const setExtra = (id: string, part: Partial<ExtraDay>) =>
    edit((c) => ({
      ...c,
      extras: c.extras.map((x) => (x.id === id ? { ...x, ...part } : x)),
    }));
  const setSeason = (id: string, part: Partial<Season>) =>
    edit((c) => ({
      ...c,
      seasons: c.seasons.map((x) => (x.id === id ? { ...x, ...part } : x)),
    }));
  const setPeriod = (id: string, part: Partial<NamedPeriod>) =>
    edit((c) => ({
      ...c,
      periods: c.periods.map((x) => (x.id === id ? { ...x, ...part } : x)),
    }));
  const setCycle = (id: string, part: Partial<Cycle>) =>
    edit((c) => ({
      ...c,
      cycles: c.cycles.map((x) => (x.id === id ? { ...x, ...part } : x)),
    }));
  const monthOptions = (value: string, change: (id: string) => void, label: string) => (
    <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
      {!cal?.months.some((m) => m.id === value) && <option value="">Choose a month</option>}
      {cal?.months.map((m, i) => (
        <option key={m.id} value={m.id}>
          {m.name || `Month ${i + 1}`}
        </option>
      ))}
    </select>
  );

  const issues = cal ? problems(cal) : [];
  const yearDays = cal?.months.reduce((sum, m) => sum + (m.days ?? 0), 0) ?? 0;

  const todayText = useResolved
    ? formatDate(useCal!, useResolved)
    : usePresent
      ? usePresent.text
      : "not set";

  return (
    <>
    <div className="cal-today">
      {picking && useCal && row ? (
        <PresentPicker
          key={row.id}
          cal={useCal}
          start={useResolved}
          onSet={(date) => {
            setPresent(row, date);
            setPicking(false);
          }}
          onClear={() => {
            setPresent(row, null);
            setPicking(false);
          }}
          onCancel={() => setPicking(false)}
        />
      ) : (
        <>
          <span>Present day:</span>
          <button
            className="jump"
            title="Click to change the present day"
            disabled={!useCal}
            onClick={() => setPicking(true)}
          >
            {todayText}
          </button>
          {usePresent && !useResolved && (
            <span className="error">(no longer exists in this calendar)</span>
          )}
          {inUse && row && inUse.id !== row.id && (
            <span className="cal-hint">(this calendar isn't the one in use)</span>
          )}
        </>
      )}
      <CalendarSearch
        rows={mine}
        onPick={(f) => {
          choose(f.calId);
          // Nothing dated to show: the calendar opens for editing instead.
          if (!f.date && f.kind !== "Age") setEditing(true);
          setFocus((old) => ({ calId: f.calId, date: f.date, pick: f.pick, n: (old?.n ?? 0) + 1 }));
        }}
      />
    </div>
    <div className={row && cal && !editing ? "calendars viewing" : "calendars"}>
      <div className="cal-list">
        {mine.map((c) => (
          <button
            key={c.id}
            className={c.id === row?.id ? "item selected" : "item"}
            onClick={() => choose(c.id)}
            title={c.draft !== null ? "Has a problem to fix; the last good version is in use" : undefined}
          >
            {readCalendar(c.draft ?? c.data).name || "Untitled"}
            {c.draft !== null && <span className="dot" role="img" aria-label="Has a problem" />}
            {c.id === inUse?.id && (
              <>
                {" "}
                <span className="tag" title="The calendar this Project uses">
                  in use
                </span>
              </>
            )}
          </button>
        ))}
        {choosing ? (
          <div className="cal-new">
            <button title="A calendar with nothing in it, to build yourself" onClick={() => add("blank")}>Blank</button>
            <button title="A copy of the real-world calendar, to change as you like" onClick={() => add("gregorian")}>Gregorian</button>
            <button onClick={() => setChoosing(false)}>Cancel</button>
          </div>
        ) : (
          <button title="Make a new calendar" className="new" onClick={() => setChoosing(true)}>
            New calendar
          </button>
        )}
        {/* At the bottom, as in the other modules. */}
        {row && (
          <button
            className="new cal-delete"
            disabled={row.in_use === 1}
            title={row.in_use === 1 ? "Choose another calendar to use first." : undefined}
            onClick={() => setDeleting(true)}
          >
            Delete calendar
          </button>
        )}
        {trashButton}
      </div>

      {!row || !cal ? (
        <p>Press New calendar to begin.</p>
      ) : (
        <div className="cal-form" key={row.id}>
          <div className="cal-top cal-modes">
            <button title="Look at the calendar" className={editing ? undefined : "on"} onClick={() => setEditing(false)}>
              View
            </button>
            <button title="Change the calendar's days, months, Ages and more" className={editing ? "on" : undefined} onClick={() => setEditing(true)}>
              Edit
            </button>
            <span className="mv-gap" />
            <strong className="cal-name">{cal.name || "Untitled"}</strong>
            <span className="mv-gap" />
            {row.in_use === 1 ? (
              <span className="cal-inuse">In use</span>
            ) : (
              <button title="Use this calendar for dates across the Project" onClick={() => setInUse(row.id)}>Use this calendar</button>
            )}
          </div>
          {row.in_use === 1 && (
            <p className="cal-hint">
              {mine.length > 1
                ? "In use. To delete it, choose another calendar to use first."
                : "In use. A Project always keeps one calendar."}
            </p>
          )}

          {!editing && (
            <MonthView
              // Remounts when the calendar changes, but not when only its
              // present day does, so the month on show stays put.
              key={JSON.stringify({ ...applied, presentDay: null })}
              cal={applied!}
              unapplied={unapplied}
              present={appliedPresent}
              onMake={(date) => setPresent(row, date)}
              notes={readNotes(row.notes)}
              setNotes={changeNotes}
              focus={focus && focus.calId === row.id ? focus : null}
              items={row.in_use === 1 ? dayItems ?? NO_ITEMS : NO_ITEMS}
              host={dayHost}
              seenKey={row.id}
            />
          )}

          <div hidden={!editing}>

          <section>
            <h2>Basics</h2>
            <label className="cal-line">
              <span>Name</span>
              <input
                value={cal.name}
                placeholder="Calendar name"
                onChange={(e) => edit((c) => ({ ...c, name: e.target.value }))}
              />
            </label>
            <label className="cal-line">
              <span>Hours per day</span>
              <input
                type="number"
                min="0"
                step="any"
                className="cal-num"
                placeholder="24"
                title="Only matters when converting between calendars with different day lengths. Leave empty if you don't need it."
                value={cal.hours ?? ""}
                onChange={(e) => edit((c) => ({ ...c, hours: number(e.target.value) }))}
              />
            </label>
          </section>

          <section>
            <h2>Week</h2>
            {!cal.week.length && <p className="cal-hint">No week. Add days if this calendar has one.</p>}
            <ul className="cal-rows">
              {cal.week.map((d, i) => (
                <li
                  key={d.id}
                  className={held?.[0] === "week" && held[1] === i ? "dragging" : undefined}
                >
                  <button title="Drag to move (or use the arrow keys)"
                    className="cal-grip"
                    aria-label={`Move ${d.name || "day"} (or use the arrow keys)`}
                    onPointerDown={(e) => grab(e, i, moveDay, (n) => setHeld(n === null ? null : ["week", n]))}
                    onKeyDown={(e) => nudge(e, i, cal.week.length, moveDay)}
                  >
                    ⠿
                  </button>
                  <input
                    aria-label="Day name"
                    placeholder={`Day ${i + 1}`}
                    value={d.name}
                    onChange={(e) =>
                      edit((c) => ({
                        ...c,
                        week: c.week.map((w) => (w.id === d.id ? { ...w, name: e.target.value } : w)),
                      }))
                    }
                  />
                  <button title="Remove this day"
                    className="remove"
                    aria-label={`Remove ${d.name || "day"}`}
                    onClick={() =>
                      edit((c) => {
                        const week = c.week.filter((w) => w.id !== d.id);
                        const start = c.start === d.id ? (week[0]?.id ?? null) : c.start;
                        const ages = c.ages.map((a) => (a.start === d.id ? { ...a, start: null } : a));
                        return { ...c, week, start, ages };
                      })
                    }
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <button
              className="cal-add"
              onClick={() =>
                edit((c) => {
                  const day = { id: newId(), name: "" };
                  return { ...c, week: [...c.week, day], start: c.start ?? day.id };
                })
              }
            >
              Add day
            </button>
            {cal.week.length > 0 && (
              <label className="cal-line">
                <span>{realAges(cal).length ? "Ages start on" : "Year 1 starts on"}</span>
                <select
                  value={cal.start ?? cal.week[0].id}
                  onChange={(e) => edit((c) => ({ ...c, start: e.target.value }))}
                >
                  {cal.week.map((d, i) => (
                    <option key={d.id} value={d.id}>
                      {d.name || `Day ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </section>

          <section>
            <h2>Months</h2>
            <p className="cal-hint">The top month starts the year. Drag the grips to reorder.</p>
            <ul className="cal-rows">
              {cal.months.map((m, i) => (
                <li
                  key={m.id}
                  className={held?.[0] === "months" && held[1] === i ? "dragging" : undefined}
                >
                  <button title="Drag to move (or use the arrow keys)"
                    className="cal-grip"
                    aria-label={`Move ${m.name || "month"} (or use the arrow keys)`}
                    onPointerDown={(e) => grab(e, i, moveMonth, (n) => setHeld(n === null ? null : ["months", n]))}
                    onKeyDown={(e) => nudge(e, i, cal.months.length, moveMonth)}
                  >
                    ⠿
                  </button>
                  <input
                    aria-label="Month name"
                    placeholder={`Month ${i + 1}`}
                    value={m.name}
                    onChange={(e) => setMonth(m.id, { name: e.target.value })}
                  />
                  <input
                    type="number"
                    min="1"
                    step="1"
                    className="cal-num"
                    aria-label={`Days in ${m.name || "month"}`}
                    value={m.days ?? ""}
                    onChange={(e) => setMonth(m.id, { days: number(e.target.value) })}
                  />
                  <span className="cal-unit">days</span>
                  <button title="Remove this month"
                    className="remove"
                    aria-label={`Remove ${m.name || "month"}`}
                    onClick={() =>
                      edit((c) => ({ ...c, months: c.months.filter((x) => x.id !== m.id) }))
                    }
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <button
              className="cal-add"
              onClick={() =>
                edit((c) => ({
                  ...c,
                  months: [...c.months, { id: newId(), name: "", days: null }],
                }))
              }
            >
              Add month
            </button>
            {cal.months.length > 0 && (
              <p className="cal-hint">
                {yearDays} {yearDays === 1 ? "day" : "days"} in a year, before extra days.
              </p>
            )}
          </section>

          <section>
            <h2>Extra days</h2>
            <p className="cal-hint">
              Leap days and the like. Counted days are numbered in their month and week
              (like 29 February); uncounted days stand outside both, and the week pauses.
            </p>
            {cal.extras.map((x, i) => (
              <div className="cal-extra" key={x.id}>
                <div className="cal-extra-row">
                  <input
                    aria-label="Extra day name"
                    placeholder={`Extra day ${i + 1}`}
                    value={x.name}
                    onChange={(e) => setExtra(x.id, { name: e.target.value })}
                  />
                  <button title="Remove this extra day"
                    className="remove"
                    aria-label={`Remove ${x.name || "extra day"}`}
                    onClick={() =>
                      edit((c) => ({ ...c, extras: c.extras.filter((y) => y.id !== x.id) }))
                    }
                  >
                    ×
                  </button>
                </div>
                <div className="cal-extra-row">
                  <input
                    type="number"
                    min="1"
                    step="1"
                    className="cal-num"
                    aria-label="How many days"
                    value={x.count ?? ""}
                    onChange={(e) => setExtra(x.id, { count: number(e.target.value) as number })}
                  />
                  <select
                    aria-label="Counted or uncounted"
                    value={x.counted ? "counted" : "uncounted"}
                    onChange={(e) => setExtra(x.id, { counted: e.target.value === "counted" })}
                  >
                    <option value="counted">counted</option>
                    <option value="uncounted">uncounted</option>
                  </select>
                  <span className="cal-unit">after day</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    className="cal-num"
                    aria-label="After day"
                    value={x.after ?? ""}
                    onChange={(e) => setExtra(x.id, { after: number(e.target.value) as number })}
                  />
                  <span className="cal-unit">of</span>
                  {monthOptions(x.month, (month) => setExtra(x.id, { month }), "Month")}
                </div>
                <div className="cal-extra-row">
                  <select
                    aria-label="How often"
                    value={x.every === null ? "yearly" : "every"}
                    onChange={(e) =>
                      setExtra(
                        x.id,
                        e.target.value === "yearly"
                          ? { every: null, first: null }
                          : { every: 4, first: 4 }
                      )
                    }
                  >
                    <option value="yearly">every year</option>
                    <option value="every">every few years</option>
                  </select>
                  {x.every !== null && (
                    <>
                      <span className="cal-unit">every</span>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        className="cal-num"
                        aria-label="Every how many years"
                        value={x.every ?? ""}
                        onChange={(e) => setExtra(x.id, { every: number(e.target.value) })}
                      />
                      <span className="cal-unit">years, first in year</span>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        className="cal-num"
                        aria-label="First year"
                        value={x.first ?? ""}
                        onChange={(e) => setExtra(x.id, { first: number(e.target.value) })}
                      />
                    </>
                  )}
                </div>
                {cal.gregorian && x.every !== null && (
                  <p className="cal-hint">
                    Gregorian rule: skipped in century years unless divisible by 400.
                  </p>
                )}
              </div>
            ))}
            <button
              className="cal-add"
              onClick={() =>
                edit((c) => ({
                  ...c,
                  extras: [
                    ...c.extras,
                    {
                      id: newId(),
                      name: "",
                      count: 1,
                      counted: false,
                      month: c.months[0]?.id ?? "",
                      after: c.months[0]?.days ?? 0,
                      every: null,
                      first: null,
                    },
                  ],
                }))
              }
            >
              Add extra day
            </button>
          </section>

          <section>
            <h2>Seasons</h2>
            {!cal.seasons.length && (
              <p className="cal-hint">No seasons. Add some if you want them shown.</p>
            )}
            <ul className="cal-rows">
              {cal.seasons.map((x, i) => (
                <li key={x.id}>
                  <input
                    type="color"
                    className="cal-colour"
                    aria-label={`Colour of ${x.name || "season"}`}
                    value={x.colour}
                    onChange={(e) => setSeason(x.id, { colour: e.target.value })}
                  />
                  <input
                    aria-label="Season name"
                    placeholder={`Season ${i + 1}`}
                    value={x.name}
                    onChange={(e) => setSeason(x.id, { name: e.target.value })}
                  />
                  <span className="cal-unit">from</span>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    className="cal-num"
                    aria-label="Start day"
                    value={x.day ?? ""}
                    onChange={(e) => setSeason(x.id, { day: number(e.target.value) as number })}
                  />
                  {monthOptions(x.month, (month) => setSeason(x.id, { month }), "Start month")}
                  <button title="Remove this season"
                    className="remove"
                    aria-label={`Remove ${x.name || "season"}`}
                    onClick={() =>
                      edit((c) => ({ ...c, seasons: c.seasons.filter((y) => y.id !== x.id) }))
                    }
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <button
              className="cal-add"
              onClick={() =>
                edit((c) => ({
                  ...c,
                  seasons: [
                    ...c.seasons,
                    {
                      id: newId(),
                      name: "",
                      month: c.months[0]?.id ?? "",
                      day: 1,
                      colour: SEASON_COLOURS[c.seasons.length % SEASON_COLOURS.length],
                    },
                  ],
                }))
              }
            >
              Add season
            </button>
          </section>

          <section>
            <h2>Named periods</h2>
            <p className="cal-hint">
              Any span, from a day to a century. Overlaps are fine, and the shortest shows
              first. The month view always lists them; "Show in dates" also adds the name
              after long dates.
            </p>
            {cal.periods.map((x, i) => {
              const a = x.start ? fromPresent(cal, x.start) : null;
              const b = endOf(cal, x);
              const notes: string[] = [];
              if (!x.start || (!x.end && !x.endPresent)) {
                notes.push("Pick a start and an end for this to take effect.");
              }
              if (x.endPresent && !b) notes.push("The calendar has no present day to end on.");
              if ((x.start && !a) || (x.end && !x.endPresent && !b)) {
                notes.push("A date here doesn't exist in this calendar.");
              }
              if (a && b && compareDates(cal, a, b) > 0) notes.push("It ends before it starts.");
              return (
                <div className="cal-extra" key={x.id}>
                  <div className="cal-extra-row">
                    <input
                      aria-label="Period name"
                      placeholder={`Period ${i + 1}`}
                      value={x.name}
                      onChange={(e) => setPeriod(x.id, { name: e.target.value })}
                    />
                    <button title="Remove this period"
                      className="remove"
                      aria-label={`Remove ${x.name || "period"}`}
                      onClick={() =>
                        edit((c) => ({ ...c, periods: c.periods.filter((y) => y.id !== x.id) }))
                      }
                    >
                      ×
                    </button>
                  </div>
                  <div className="cal-extra-row">
                    <span className="cal-unit">from</span>
                    <PeriodDate
                      cal={cal}
                      value={x.start}
                      role="born"
                      notBefore={null}
                      label={`Pick the start of ${x.name || "period"}`}
                      onChange={(start) => setPeriod(x.id, { start })}
                    />
                    <span className="cal-unit">to</span>
                    {x.endPresent ? (
                      <>
                        <span className="date-text">
                          the present day{b ? ` (${formatPlain(cal, b)})` : ""}
                        </span>
                        <button title="Give this period a fixed end date"
                          className="make"
                          aria-label={`Pick a fixed end for ${x.name || "period"}`}
                          onClick={() => setPeriod(x.id, { endPresent: false })}
                        >
                          Pick a date
                        </button>
                      </>
                    ) : (
                      <PeriodDate
                        cal={cal}
                        value={x.end}
                        role="died"
                        notBefore={a}
                        label={`Pick the end of ${x.name || "period"}`}
                        onChange={(end) => setPeriod(x.id, { end })}
                      >
                        <button
                          className="make"
                          disabled={!cal.presentDay}
                          title="End on the present day, and follow it if it changes"
                          aria-label={`End ${x.name || "period"} on the present day`}
                          onClick={() => setPeriod(x.id, { end: null, endPresent: true })}
                        >
                          Present day
                        </button>
                      </PeriodDate>
                    )}
                  </div>
                  <div className="cal-extra-row">
                    <label>
                      <input
                        type="checkbox"
                        checked={x.show}
                        onChange={(e) => setPeriod(x.id, { show: e.target.checked })}
                      />{" "}
                      Show in dates
                    </label>
                  </div>
                  {notes.map((n) => (
                    <p className="error cal-hint" key={n}>
                      {n}
                    </p>
                  ))}
                </div>
              );
            })}
            <button
              className="cal-add"
              onClick={() =>
                edit((c) => ({
                  ...c,
                  periods: [...c.periods, { id: newId(), name: "", start: null, end: null, endPresent: false, show: false }],
                }))
              }
            >
              Add period
            </button>
          </section>

          <section>
            <h2>Repeating cycles</h2>
            <p className="cal-hint">
              With a list of names, each turn takes the next one, like a zodiac. Without,
              the month view marks the days the cycle falls on.
            </p>
            {cal.cycles.map((x, i) => {
              const dates = cycleDates(cal, x);
              const a = x.start ? fromPresent(cal, x.start) : null;
              const what = x.name || "cycle";
              const names = cycleNames(x);
              return (
                <div className="cal-extra" key={x.id}>
                  <div className="cal-extra-row">
                    <input
                      aria-label="Cycle name"
                      placeholder={`Cycle ${i + 1}`}
                      value={x.name}
                      onChange={(e) => setCycle(x.id, { name: e.target.value })}
                    />
                    <button title="Remove this cycle"
                      className="remove"
                      aria-label={`Remove ${what}`}
                      onClick={() =>
                        edit((c) => ({ ...c, cycles: c.cycles.filter((y) => y.id !== x.id) }))
                      }
                    >
                      ×
                    </button>
                  </div>
                  <div className="cal-extra-row">
                    <span className="cal-unit">every</span>
                    <input
                      type="number"
                      className="cal-num"
                      min="1"
                      step="1"
                      aria-label={`How often ${what} repeats`}
                      value={x.every ?? ""}
                      onChange={(e) => setCycle(x.id, { every: number(e.target.value) })}
                    />
                    <select
                      aria-label={`Unit for ${what}`}
                      value={x.unit}
                      onChange={(e) => setCycle(x.id, { unit: e.target.value as CycleUnit })}
                    >
                      <option value="day">days</option>
                      <option value="week">weeks</option>
                      <option value="month">months</option>
                      <option value="year">years</option>
                    </select>
                  </div>
                  <div className="cal-extra-row">
                    <span className="cal-unit">from</span>
                    <PeriodDate
                      cal={cal}
                      value={x.start}
                      role="born"
                      notBefore={null}
                      label={`Pick the start of ${what}`}
                      onChange={(start) => setCycle(x.id, { start })}
                    />
                    <span className="cal-unit">to (optional)</span>
                    <PeriodDate
                      cal={cal}
                      value={x.end}
                      role="died"
                      notBefore={a}
                      label={`Pick the end of ${what}`}
                      onChange={(end) => setCycle(x.id, { end })}
                    />
                  </div>
                  <textarea
                    className="cal-names"
                    aria-label={`Names ${what} rotates through`}
                    placeholder="Names to rotate through, one per line (optional)"
                    rows={Math.min(12, Math.max(2, x.names.length))}
                    value={x.names.join("\n")}
                    onChange={(e) =>
                      setCycle(x.id, { names: e.target.value ? e.target.value.split("\n") : [] })
                    }
                  />
                  {names.length > 0 && (
                    <>
                      <div className="cal-extra-row">
                        <span className="cal-unit">wording</span>
                        <input
                          aria-label={`Wording for ${what}`}
                          placeholder="Year of the {name}"
                          value={x.wording}
                          onChange={(e) => setCycle(x.id, { wording: e.target.value })}
                        />
                      </div>
                      <p className="cal-hint">First turn reads: {cycleWording(x, 0)}</p>
                    </>
                  )}
                  <div className="cal-extra-row">
                    <label>
                      <input
                        type="checkbox"
                        checked={x.show}
                        onChange={(e) => setCycle(x.id, { show: e.target.checked })}
                      />{" "}
                      Show in dates
                    </label>
                  </div>
                  {"why" in dates && <p className="error cal-hint">{dates.why}</p>}
                  {names.length > 0 && x.wording.trim() !== "" && !x.wording.includes("{name}") && (
                    <p className="error cal-hint">
                      Put {"{name}"} in the wording where each name should go.
                    </p>
                  )}
                </div>
              );
            })}
            <button
              className="cal-add"
              onClick={() =>
                edit((c) => ({
                  ...c,
                  cycles: [
                    ...c.cycles,
                    { id: newId(), name: "", every: 1, unit: "year", start: null, end: null, names: [], wording: "", show: false },
                  ],
                }))
              }
            >
              Add cycle
            </button>
          </section>

          <section>
            <h2>Ages</h2>
            <p className="cal-hint">
              Oldest first; drag the grips to reorder. Lost Ages are dark periods with no
              calendar of their own. Without Ages, years are shown on their own.
            </p>
            <ul className="cal-rows">
              {cal.ages.map((a, i) => (
                <li
                  key={a.id}
                  className={
                    held?.[0] === "ages" && held[1] === i ? "cal-extra dragging" : "cal-extra"
                  }
                >
                  <div className="cal-extra-row">
                    <button title="Drag to move (or use the arrow keys)"
                      className="cal-grip"
                      aria-label={`Move ${a.name || "Age"} (or use the arrow keys)`}
                      onPointerDown={(e) => grab(e, i, moveAge, (n) => setHeld(n === null ? null : ["ages", n]))}
                      onKeyDown={(e) => nudge(e, i, cal.ages.length, moveAge)}
                    >
                      ⠿
                    </button>
                    <select
                      aria-label="Age or Lost Age"
                      value={a.lost ? "lost" : "age"}
                      onChange={(e) =>
                        setAge(a.id, { lost: e.target.value === "lost", first: a.first ?? 1 })
                      }
                    >
                      <option value="age">Age</option>
                      <option value="lost">Lost Age</option>
                    </select>
                    <input
                      aria-label="Age name"
                      placeholder={a.lost ? "Lost Age name" : `Age ${i + 1}`}
                      value={a.name}
                      onChange={(e) => setAge(a.id, { name: e.target.value })}
                    />
                    <input
                      className="cal-num"
                      aria-label="Short label"
                      placeholder="Label"
                      title="Short form used in dates, like 3A. Optional."
                      value={a.label}
                      onChange={(e) => setAge(a.id, { label: e.target.value })}
                    />
                    <button title="Remove this Age"
                      className="remove"
                      aria-label={`Remove ${a.name || "Age"}`}
                      onClick={() =>
                        edit((c) => ({ ...c, ages: c.ages.filter((x) => x.id !== a.id) }))
                      }
                    >
                      ×
                    </button>
                  </div>
                  {a.lost ? (
                    <p className="cal-hint">No calendar of its own, and takes no time.</p>
                  ) : (
                    <div className="cal-extra-row">
                      <span className="cal-unit">years</span>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        className="cal-num"
                        aria-label="First year"
                        value={a.first ?? ""}
                        onChange={(e) => setAge(a.id, { first: number(e.target.value) })}
                      />
                      <span className="cal-unit">to</span>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        className="cal-num"
                        aria-label="Last year"
                        placeholder="no end"
                        value={a.last ?? ""}
                        onChange={(e) => setAge(a.id, { last: number(e.target.value) })}
                      />
                      {cal.week.length > 0 && (
                        <>
                          <span className="cal-unit">starts on</span>
                          <select
                            aria-label="Weekday its first year starts on"
                            value={a.start ?? ""}
                            onChange={(e) => setAge(a.id, { start: e.target.value || null })}
                          >
                            <option value="">
                              as calendar (
                              {cal.week.find((d) => d.id === cal.start)?.name ||
                                cal.week[0].name ||
                                "Day 1"}
                              )
                            </option>
                            {cal.week.map((d, j) => (
                              <option key={d.id} value={d.id}>
                                {d.name || `Day ${j + 1}`}
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <button title="Add an Age to the calendar's history" className="cal-add" onClick={() => addAge(false)}>
              Add Age
            </button>{" "}
            <button title="Add an Age whose length isn't known" className="cal-add" onClick={() => addAge(true)}>
              Add Lost Age
            </button>
          </section>

          <div className="cal-apply">
            {issues.length > 0 && (
              <>
                <p className="error">
                  Not in use yet: the calendar is still the last good version until this is fixed.
                </p>
                <ul className="error">
                  {issues.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </>
            )}
            <div className="choices">
              <span className="cal-hint">Changes are saved as you make them.</span>
              <button title="Undo your last change to this calendar"
                onClick={undo}
                disabled={!(history.current.get(row.id)?.stack.length ?? 0) || undoable < 0}
              >
                Undo last change
              </button>
            </div>
          </div>
          </div>
        </div>
      )}

      {row && cal && !editing && <aside className="cal-day" aria-label="The day picked" ref={setDayHost} />}
      {row && cal && editing && <Preview cal={cal} year={year} setYear={setYear} ageId={ageId} setAgeId={setAgeId} />}

      {deleting && row && cal && (
        <dialog ref={showAsModal} onClose={() => setDeleting(false)}>
          <p>
            Delete {cal.name || "this calendar"}? This action cannot be undone.
          </p>
          <div className="choices">
            <button onClick={() => setDeleting(false)}>Cancel</button>
            <button title="Delete this calendar (asks first)" onClick={remove}>Delete</button>
          </div>
        </dialog>
      )}
    </div>
    </>
  );
}