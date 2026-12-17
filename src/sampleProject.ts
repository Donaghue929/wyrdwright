// The example Project (Help, and the Welcome card): a small sample world with
// at least one of everything Wyrdwright allows for: a calendar with two Ages
// and a Lost Age, Articles in categories, Connections, dates on Timelines,
// two Bloodlines (one an elven family whose generations are centuries apart),
// Desk chapters that mention the Articles, bookmarks, Scratchpad Notes, a word
// list, a village map with pins and labels, and something in the Trash. Each
// press makes a fresh copy, so it is safe to experiment in.
import {
  daysOfYear,
  storeDate,
  toPresent,
  type Calendar,
  type DateParts,
  type DayNote,
  type PresentDay,
} from "./Calendars";
import { GRID_COL, GRID_ROW } from "./bloodlineData";
import { DEFAULT_PIN_TYPES } from "./Maps";
// Don's village map (made in Inkarnate), 1254 by 1254 pixels.
import villageMap from "./assets/example-village.jpg";

type Run = (sql: string, values: (string | number | null)[]) => Promise<unknown>;
// An Article's fields as saved: a person's (Born / Died, name and group
// fields), or a plain Article's, with a Start / End pair if "pair" is given.
type FieldsFor = (kind: "person" | "thing", values: Record<string, string>, pair?: string) => string;

const id = () => crypto.randomUUID();
const paraId = () => {
  const letters = "abcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => letters[b % letters.length]).join("");
};

// ---- The calendar: the Reckoning of Vael ----

const M = ["Thaw", "Seedfall", "Greening", "Bloom", "Highsun", "Goldmoor", "Harvest", "Rustleaf", "Frostwane", "Deepdark"];

function makeCalendar(): Calendar {
  const week = ["Rootday", "Brookday", "Emberday", "Gaelday", "Highday", "Restday"].map((name) => ({ id: id(), name }));
  const months = M.map((name) => ({ id: id(), name, days: 36 }));
  const month = (name: string) => months[M.indexOf(name)].id;
  return {
    name: "Reckoning of Vael",
    hours: 24,
    week,
    start: week[0].id,
    months,
    extras: [
      // Outside the weeks and months' numbering, at the end of every year.
      { id: id(), name: "Turning Day", count: 5, counted: false, month: month("Deepdark"), after: 36, every: null, first: null },
      // A leap night every fourth year, numbered like 29 February.
      { id: id(), name: "Leap Night", count: 1, counted: true, month: month("Seedfall"), after: 36, every: 4, first: 4 },
    ],
    seasons: [
      { id: id(), name: "Spring", month: month("Thaw"), day: 1, colour: "#5aa040" },
      { id: id(), name: "Summer", month: month("Bloom"), day: 1, colour: "#e0a030" },
      { id: id(), name: "Autumn", month: month("Harvest"), day: 1, colour: "#d06a3a" },
      { id: id(), name: "Winter", month: month("Frostwane"), day: 1, colour: "#4a88c8" },
    ],
    ages: [
      { id: "age-roots", name: "Age of Roots", label: "AR", lost: false, first: 1, last: 1180, start: null },
      { id: "age-lost", name: "The Sundering", label: "", lost: true, first: null, last: null, start: null },
      { id: "age-crowns", name: "Age of Crowns", label: "AC", lost: false, first: 1, last: null, start: null },
    ],
    periods: [],
    cycles: [],
  };
}

// [Age ("AR" or "AC"), year, month name, day]
type When = ["AR" | "AC", number, string, number];
const AGE = { AR: "age-roots", AC: "age-crowns" } as const;

function parts(c: Calendar, [age, year, month, day]: When): DateParts {
  const m = M.indexOf(month);
  const found = daysOfYear(c, year).find((d) => d.month === m && d.day === day && !d.extra);
  if (!found) throw new Error(`Sample project: no such day ${day} ${month} ${age} ${year}`);
  return { ...found, age: AGE[age], year };
}
const stored = (c: Calendar, w: When) => storeDate(c, parts(c, w));
const present = (c: Calendar, w: When): PresentDay => toPresent(c, parts(c, w));

// ---- People and other Articles ----

type Person = {
  key: string;
  title: string;
  first: string;
  family: string;
  lineage: string;
  dynasty: string;
  born: When | null;
  died?: When;
  summary: string;
  category: string;
  knownAs?: string;
  otherNames?: string;
  tags?: string;
  body?: string;
};

const ELVES = { family: "Ilvaren", lineage: "Ilvaren", dynasty: "Elder Courts", category: "Elves" };
const THORNE = { family: "Thorne", lineage: "Thorne", dynasty: "Crown of Vael", category: "Humans" };
const ASHCOMBE = { family: "Ashcombe", lineage: "Ashcombe", dynasty: "", category: "Humans" };

const PEOPLE: Person[] = [
  // The Ilvaren: elves, each generation centuries after the last.
  { key: "aerandil", title: "Aerandil Ilvaren", first: "Aerandil", ...ELVES, born: ["AR", 112, "Bloom", 4], died: ["AC", 40, "Frostwane", 30],
    summary: "First lord of Silverwood; lived through the Sundering.", tags: "Elf, Founder" },
  { key: "lithiel", title: "Lithiel Ilvaren", first: "Lithiel", ...ELVES, born: ["AR", 140, "Thaw", 18],
    summary: "Aerandil's wife, a singer of the old trees.", tags: "Elf" },
  { key: "caelir", title: "Caelir Ilvaren", first: "Caelir", ...ELVES, born: ["AR", 610, "Harvest", 2],
    summary: "Warden of Silverwood after his father.", tags: "Elf" },
  { key: "sorwen", title: "Sorwen Ilvaren", first: "Sorwen", ...ELVES, born: ["AR", 590, "Goldmoor", 21],
    summary: "Married into the Ilvaren from the river elves.", tags: "Elf" },
  { key: "elowen", title: "Elowen Ilvaren", first: "Elowen", ...ELVES, born: ["AR", 1050, "Highsun", 18],
    summary: "Founder of the Lantern Order; mother of Wren.", knownAs: "the Lantern Maiden", otherNames: "Elowen, Lady of Lanterns",
    tags: "Elf, Lantern Order",
    body: "Elowen carried the last lantern of the old trees out of the Sundering. Nobody living knows what it cost her." },
  { key: "thalas", title: "Thalas Ilvaren", first: "Thalas", ...ELVES, born: ["AC", 15, "Rustleaf", 9],
    summary: "Elowen's younger brother, born after the Sundering.", tags: "Elf" },
  { key: "nimriel", title: "Nimriel Ilvaren", first: "Nimriel", ...ELVES, born: ["AC", 320, "Seedfall", 12],
    summary: "Thalas's daughter; keeps the Silverwood gate.", tags: "Elf" },
  // House Thorne and House Ashcombe: humans.
  { key: "aldous", title: "Aldous Thorne", first: "Aldous", ...THORNE, born: ["AC", 300, "Greening", 3], died: ["AC", 371, "Rustleaf", 5],
    summary: "King of Vael; fell at Greyford.", tags: "Royalty" },
  { key: "maren", title: "Maren Thorne", first: "Maren", ...THORNE, born: ["AC", 349, "Thaw", 7],
    summary: "Queen of Vael, Aldous's daughter.", knownAs: "Maren the Bright", tags: "Royalty",
    body: "Maren was twenty-two when the crown came to her, and she has never once worn it indoors." },
  { key: "tobin", title: "Tobin Thorne", first: "Tobin", ...THORNE, born: ["AC", 342, "Bloom", 30], died: ["AC", 372, "Deepdark", 1],
    summary: "Aldous's son, who loved an elf.", tags: "Royalty" },
  { key: "wren", title: "Wren Thorne", first: "Wren", ...THORNE, category: "Half-elves", born: ["AC", 370, "Highsun", 18],
    summary: "Half-elven daughter of Tobin and Elowen. The story follows her.", knownAs: "Wren", otherNames: "Little Lantern, Wren of the Wood",
    tags: "Half-elf, Main character",
    body: "Raised by Gammer Fenn in Silverwood until her tenth year. Does not yet know who her mother is." },
  { key: "edric", title: "Edric Ashcombe", first: "Edric", ...ASHCOMBE, born: ["AC", 345, "Harvest", 14],
    summary: "Maren's husband; master of the royal stables." },
  { key: "cass", title: "Cass Thorne", first: "Cass", ...THORNE, born: ["AC", 396, "Seedfall", 37],
    summary: "Heir to Vael, born on a Leap Night.", tags: "Royalty" },
  { key: "hollis", title: "Hollis Ashcombe", first: "Hollis", ...ASHCOMBE, born: ["AC", 318, "Thaw", 1], died: ["AC", 398, "Frostwane", 2],
    summary: "Edric's father.", knownAs: "Hollis the Elder" },
  { key: "beatrix", title: "Beatrix Ashcombe", first: "Beatrix", ...ASHCOMBE, born: ["AC", 320, "Goldmoor", 8],
    summary: "Edric's mother, who runs the house." },
  // No family at all, and no dates.
  { key: "fenn", title: "Gammer Fenn", first: "", family: "", lineage: "", dynasty: "", category: "Humans", born: null,
    summary: "Hedge-witch of Silverwood; Wren's guardian.", knownAs: "Gammer" },
];

type Thing = {
  key: string;
  title: string;
  summary: string;
  category: string;
  pair?: "Founded/Fell" | "Began/Ended";
  start?: When;
  end?: When;
  // One-day Events in the Article: [date, what happens]
  events?: [When, string][];
  otherNames?: string;
  tags?: string;
  body?: string;
};

const THINGS: Thing[] = [
  { key: "thornhold", title: "Thornhold", summary: "Capital of Vael, on the river Grey.", category: "Places",
    pair: "Founded/Fell", start: ["AC", 12, "Greening", 1], tags: "City",
    body: "Built on the ruins of an elven ford. The old stones still hum on Turning Days." },
  { key: "silverwood", title: "Silverwood", summary: "The last old forest; home of the Ilvaren.", category: "Woods",
    otherNames: "the Silver Wood", tags: "Forest, Elves" },
  { key: "order", title: "The Lantern Order", summary: "Keepers of the old light, founded by Elowen.", category: "Organisations",
    pair: "Began/Ended", start: ["AR", 1100, "Highsun", 18], otherNames: "Lanterners",
    events: [[["AC", 200, "Deepdark", 20], "The Order goes into hiding"]] },
  { key: "sundering", title: "The Sundering", summary: "The lost years between the Ages. Nobody can count them.", category: "History",
    otherNames: "The Breaking", body: "No calendar survives from the Sundering, so it has no dates. It sits between the Age of Roots and the Age of Crowns." },
  { key: "greyford", title: "Battle of Greyford", summary: "Where King Aldous fell.", category: "History",
    pair: "Began/Ended", start: ["AC", 371, "Rustleaf", 3], end: ["AC", 371, "Rustleaf", 5] },
  { key: "village", title: "Greyford", summary: "A river village on the Grey, a day's ride from Thornhold.", category: "Places",
    tags: "Village", body: "Greyford grew up where the Grey runs narrow enough to bridge. Its map is in Maps." },
  { key: "bridge", title: "The Old Bridge", summary: "Greyford's wooden bridge over the Grey, rebuilt after the battle.", category: "Places",
    tags: "Landmark" },
  { key: "green", title: "Greyford Green", summary: "The round green at the heart of Greyford, where the village meets.", category: "Places",
    tags: "Landmark", otherNames: "the Green" },
  { key: "market", title: "Greyford Market", summary: "Stalls and carts on the far bank, busiest on market day.", category: "Places",
    tags: "Market" },
  { key: "moonwine", title: "Moonwine", summary: "A silver drink the elves won't share.", category: "",
    tags: "Food and drink" },
];

// Connections: [first, second, word for the first, word for the second]. Empty
// words: just linked.
type Link = [string, string, string, string];
const kids = (a: string, b: string | null, list: string[]): Link[] =>
  list.flatMap((c) => [[a, c, "parent", "child"] as Link, ...(b ? [[b, c, "parent", "child"] as Link] : [])]);
const LINKS: Link[] = [
  ["aerandil", "lithiel", "spouse", "spouse"],
  ["caelir", "sorwen", "spouse", "spouse"],
  ...kids("aerandil", "lithiel", ["caelir"]),
  ...kids("caelir", "sorwen", ["elowen", "thalas"]),
  ...kids("thalas", null, ["nimriel"]),
  ["elowen", "tobin", "partner", "partner"],
  ...kids("elowen", "tobin", ["wren"]),
  ...kids("aldous", null, ["tobin", "maren"]),
  ["maren", "edric", "spouse", "spouse"],
  ...kids("maren", "edric", ["cass"]),
  ["hollis", "beatrix", "spouse", "spouse"],
  ...kids("hollis", "beatrix", ["edric"]),
  ["fenn", "wren", "guardian", "ward"],
  ["tobin", "maren", "sibling", "sibling"],
  // Not people: words of your own, and plain links.
  ["elowen", "order", "founder", "founded by"],
  ["maren", "thornhold", "", ""],
  ["wren", "silverwood", "", ""],
  ["aldous", "greyford", "", ""],
  ["greyford", "village", "", ""],
  ["bridge", "village", "", ""],
  ["green", "village", "", ""],
  ["market", "village", "", ""],
];

// ---- The Desk ----

type Inline = { type: "text"; text: string; marks?: { type: string; attrs?: Record<string, string> }[] };
const t = (text: string, ...marks: string[]): Inline =>
  marks.length ? { type: "text", text, marks: marks.map((type) => ({ type })) } : { type: "text", text };

// What the first Article says.
const ABOUT_SUMMARY = "Start here. This example Project is yours to play with.";
const ABOUT_BODY =
  "This is a small made-up world, the kingdom of Vael, with a bit of everything Wyrdwright can do: " +
  "a story on the Writer's Desk, Articles, a calendar, Timelines, Bloodlines, a map and a few Scratchpad Notes.\n\n" +
  "It is safe to experiment. Change, move or delete anything you like. " +
  "Each time you press Open the example Project, you get a fresh copy, and your own Projects are never touched.\n\n" +
  "When you have finished with it, you can delete it like any other Project.";

// Stores a picture's contents in a Project and gives back the stored file's name.
type StoreImage = (project: string, id: string, bytes: Uint8Array) => Promise<string>;

export async function buildExampleProject(run: Run, name: string, fieldsFor: FieldsFor, storeImage: StoreImage) {
  const project = id();
  const now = new Date().toISOString();
  await run("INSERT INTO projects (id, name) VALUES ($1, $2)", [project, name]);

  // The calendar, with its present day, named periods, cycles and day notes.
  const cal = makeCalendar();
  cal.presentDay = present(cal, ["AC", 412, "Greening", 10]);
  cal.periods = [
    { id: id(), name: "Reign of Queen Maren", start: present(cal, ["AC", 393, "Thaw", 1]), end: null, endPresent: true, show: true },
    { id: id(), name: "The Long Peace", start: present(cal, ["AR", 600, "Thaw", 1]), end: present(cal, ["AR", 950, "Deepdark", 36]), endPresent: false, show: false },
  ];
  cal.cycles = [
    { id: id(), name: "Year names", every: 1, unit: "year", start: present(cal, ["AC", 1, "Thaw", 1]), end: null,
      names: ["Hare", "Stag", "Owl", "Boar", "Heron", "Wolf"], wording: "Year of the {name}", show: true },
    { id: id(), name: "Market day", every: 9, unit: "day", start: present(cal, ["AC", 1, "Thaw", 1]), end: null,
      names: [], wording: "", show: false },
  ];
  const notes: DayNote[] = [
    { id: id(), date: present(cal, ["AC", 1, "Highsun", 18]), text: "Lantern Festival: lanterns floated on the Grey.", repeat: true,
      from: { age: AGE.AC, year: 1 }, until: null },
    { id: id(), date: present(cal, ["AC", 412, "Greening", 10]), text: "Wren reaches Thornhold.", repeat: false, from: null, until: null },
  ];
  await run("INSERT INTO calendars (id, project_id, data, draft, in_use, notes) VALUES ($1, $2, $3, NULL, 1, $4)", [
    id(), project, JSON.stringify(cal), JSON.stringify(notes),
  ]);

  // Categories, with subcategories.
  const cats = new Map<string, string>();
  for (const [catName, parent] of [
    ["People", ""], ["Elves", "People"], ["Humans", "People"], ["Half-elves", "People"],
    ["Places", ""], ["Woods", "Places"], ["Organisations", ""], ["History", ""],
  ]) {
    const cat = id();
    cats.set(catName, cat);
    await run("INSERT INTO categories (id, project_id, name, parent) VALUES ($1, $2, $3, $4)", [
      cat, project, catName, parent ? cats.get(parent)! : "",
    ]);
  }

  // Family, Lineage and Dynasty names, remembered for the drop-downs.
  const groups = new Set<string>();
  for (const p of PEOPLE) {
    for (const [level, groupName, parent] of [
      ["Family", p.family, p.lineage], ["Lineage", p.lineage, p.dynasty], ["Dynasty", p.dynasty, ""],
    ]) {
      if (!groupName || groups.has(level + groupName)) continue;
      groups.add(level + groupName);
      await run("INSERT INTO char_groups (id, project_id, level, name, parent) VALUES ($1, $2, $3, $4, $5)", [
        id(), project, level, groupName, parent,
      ]);
    }
  }

  // The Articles.
  const ids = new Map<string, string>();
  const titles = new Map<string, string>();
  const article = async (
    key: string, title: string, summary: string, fields: string, category: string,
    other = "", tags = "", body = ""
  ) => {
    const made = id();
    ids.set(key, made);
    titles.set(key, title);
    await run(
      `INSERT INTO articles (id, project_id, title, type, summary, fields, other_names, tags, body, edited_at, category)
       VALUES ($1, $2, $3, 'Experimental', $4, $5, $6, $7, $8, $9, $10)`,
      [made, project, title, summary, fields, other, tags, body, now, category ? cats.get(category)! : null]
    );
  };
  for (const p of PEOPLE) {
    const values: Record<string, string> = {
      "First name": p.first,
      "Family name": p.family,
      "Known as": p.knownAs ?? "",
      Family: p.family,
      Lineage: p.lineage,
      Dynasty: p.dynasty,
      Born: p.born ? stored(cal, p.born) : "",
      Died: p.died ? stored(cal, p.died) : "",
    };
    await article(p.key, p.title, p.summary, fieldsFor("person", values), p.category, p.otherNames, p.tags, p.body);
  }
  // Events inside Articles, to put on the Timeline: [article key, field key, date, words]
  const inArticle: [string, string, When, string][] = [];
  for (const th of THINGS) {
    const values: Record<string, string> = {
      Born: th.start ? stored(cal, th.start) : "",
      Died: th.end ? stored(cal, th.end) : "",
    };
    let fields = fieldsFor("thing", values, th.pair);
    if (th.events) {
      const list = JSON.parse(fields) as Record<string, unknown>[];
      for (const [when, words] of th.events) {
        const key = `event ${id()}`;
        list.push({ key, name: "Event", value: words, suggestion: "Event", date: stored(cal, when) });
        inArticle.push([th.key, key, when, words]);
      }
      fields = JSON.stringify(list);
    }
    await article(th.key, th.title, th.summary, fields, th.category, th.otherNames, th.tags, th.body);
  }
  // The first Article: what this Project is. Edited last, so it tops Recent.
  const about = id();
  await run(
    `INSERT INTO articles (id, project_id, title, type, summary, fields, other_names, tags, body, edited_at, category)
     VALUES ($1, $2, $3, 'Experimental', $4, $5, '', '', $6, $7, NULL)`,
    [about, project, "About this example", ABOUT_SUMMARY, fieldsFor("thing", {}), ABOUT_BODY,
      new Date(Date.now() + 1000).toISOString()]
  );
  // One in the Trash.
  await run(
    `INSERT INTO articles (id, project_id, title, type, summary, fields, body, edited_at, deleted_at)
     VALUES ($1, $2, $3, 'Experimental', $4, $5, '', $6, $6)`,
    [id(), project, "Captain Vos (old draft)", "Cut from the story. Deleted things wait in the Trash until you restore them.", fieldsFor("thing", {}), now]
  );

  for (const [a, b, word, back] of LINKS) {
    await run(
      `INSERT INTO family (id, parent_id, parent_name, child_id, child_name, relationship, kind, counterpart)
       VALUES ($1, $2, $3, $4, $5, $6, 'family', $7)`,
      [id(), ids.get(a)!, titles.get(a)!, ids.get(b)!, titles.get(b)!, word, back]
    );
  }

  // Timelines: "History of Vael" (two columns), and a short second one.
  const history = id();
  const elvesColumn = id();
  const crownColumn = id();
  await run("INSERT INTO timelines (id, project_id, name, view, columns) VALUES ($1, $2, $3, NULL, $4)", [
    history, project, "History of Vael",
    JSON.stringify([
      { id: elvesColumn, name: "Elves", width: 246, pinned: false },
      { id: crownColumn, name: "The Crown", width: 246, pinned: false },
    ]),
  ]);
  const journey = id();
  await run("INSERT INTO timelines (id, project_id, name, view, columns) VALUES ($1, $2, $3, NULL, NULL)", [
    journey, project, "Wren's journey",
  ]);
  const events = new Map<string, string>();
  const event = async (
    key: string, timeline: string, column: string | null, title: string, starts: When, ends: When | null,
    more: { colour?: string; note?: string; spotlight?: number; source?: string; link?: string; deleted?: boolean } = {}
  ) => {
    const e = id();
    events.set(key, e);
    await run(
      `INSERT INTO events (id, project_id, timeline_id, title, starts, ends, column_id, note, colour, spotlight, source, deleted_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [e, project, timeline, title, stored(cal, starts), ends ? stored(cal, ends) : null, column, more.note ?? "",
        more.colour ?? null, more.spotlight ?? 0, more.source ?? null, more.deleted ? now : null]
    );
    if (more.link) await run("INSERT INTO event_links (event_id, article_id) VALUES ($1, $2)", [e, ids.get(more.link)!]);
  };
  // Made from Articles' dates (they follow the Articles).
  const elowen = PEOPLE.find((p) => p.key === "elowen")!;
  await event("elowen", history, elvesColumn, "Elowen Ilvaren", elowen.born!, null,
    { source: `${ids.get("elowen")}|pair`, link: "elowen", colour: "purple" });
  const greyford = THINGS.find((x) => x.key === "greyford")!;
  await event("greyford", history, crownColumn, "Battle of Greyford", greyford.start!, greyford.end!,
    { source: `${ids.get("greyford")}|pair`, link: "greyford", colour: "red" });
  for (const [key, field, when, words] of inArticle) {
    await event(field, history, elvesColumn, words, when, null, { source: `${ids.get(key)}|${field}`, link: key });
  }
  // Made on the Timeline.
  await event("trees", history, elvesColumn, "The first trees are sung", ["AR", 5, "Thaw", 1], null,
    { colour: "green", note: "The oldest date anyone remembers." });
  await event("peace", history, elvesColumn, "The Long Peace", ["AR", 600, "Thaw", 1], ["AR", 950, "Deepdark", 36], { colour: "blue" });
  await event("founding", history, crownColumn, "Thornhold founded", ["AC", 12, "Greening", 1], null, { link: "thornhold" });
  await event("crowned", history, crownColumn, "Aldous crowned", ["AC", 330, "Thaw", 1], null, { link: "aldous" });
  await event("death", history, crownColumn, "Death of King Aldous", ["AC", 371, "Rustleaf", 5], null, { link: "aldous" });
  await event("riots", history, crownColumn, "Market riots", ["AC", 371, "Rustleaf", 10], null, {});
  await event("fire", history, crownColumn, "Fire at the docks", ["AC", 371, "Rustleaf", 12], null, { colour: "orange" });
  await event("maren", history, crownColumn, "Maren crowned", ["AC", 393, "Thaw", 1], null,
    { colour: "yellow", spotlight: 1, link: "maren", note: "Two years of regency before this." });
  await event("lost", history, crownColumn, "Wren goes missing", ["AC", 411, "Frostwane", 3], null, { link: "wren" });
  await event("binned", history, crownColumn, "Comet seen (cut)", ["AC", 400, "Bloom", 1], null, { deleted: true });
  await event("leave", journey, null, "Wren leaves Silverwood", ["AC", 411, "Frostwane", 3], null, { link: "wren" });
  await event("arrive", journey, null, "Wren reaches Thornhold", ["AC", 412, "Greening", 10], null, { link: "wren", colour: "green" });
  const relations: [string, string, string, number][] = [
    ["greyford", "death", "led to", 1], ["death", "maren", "", 0], ["riots", "fire", "caused", 0], ["leave", "arrive", "", 0],
  ];
  for (const [from, to, label, always] of relations) {
    await run("INSERT INTO event_relations (id, from_id, to_id, label, always_show) VALUES ($1, $2, $3, $4, $5)", [
      id(), events.get(from)!, events.get(to)!, label, always,
    ]);
  }

  // Bloodlines. Cards sit in rows by generation: [key, column, row, colour].
  const bloodline = async (
    blName: string,
    cards: [string, number, number, string | null][],
    // Cards of their own, not linked to an Article: [name, summary, column, row]
    own: [string, string, number, number][]
  ) => {
    const bl = id();
    await run("INSERT INTO bloodlines (id, project_id, name, view) VALUES ($1, $2, $3, $4)", [
      bl, project, blName, JSON.stringify({ x: -60, y: -60, zoom: 0.5, grid: true }),
    ]);
    const cardIds = new Map<string, string>();
    for (const [key, col, row, colour] of cards) {
      const card = id();
      cardIds.set(key, card);
      await run(
        `INSERT INTO bl_cards (id, project_id, bloodline_id, name, born, died, summary, x, y, deleted_at, article_id, own, picture, colour)
         VALUES ($1, $2, $3, '', '', '', '', $4, $5, NULL, $6, '[]', 1, $7)`,
        [card, project, bl, col * GRID_COL, row * GRID_ROW, ids.get(key)!, colour]
      );
    }
    for (const [ownName, summary, col, row] of own) {
      await run(
        `INSERT INTO bl_cards (id, project_id, bloodline_id, name, born, died, summary, x, y, deleted_at, article_id, own, picture, colour)
         VALUES ($1, $2, $3, $4, '', '', $5, $6, $7, NULL, NULL, '[]', 1, NULL)`,
        [id(), project, bl, ownName, summary, col * GRID_COL, row * GRID_ROW]
      );
    }
    for (const [a, b, word] of LINKS) {
      if (!cardIds.has(a) || !cardIds.has(b) || !word) continue;
      await run(
        `INSERT INTO bl_lines (id, project_id, bloodline_id, parent_id, child_id, relationship, from_end, to_end)
         VALUES ($1, $2, $3, $4, $5, $6, NULL, NULL)`,
        [id(), project, bl, cardIds.get(a)!, cardIds.get(b)!, word]
      );
    }
    return bl;
  };
  const houses = await bloodline("Houses of Vael", [
    ["hollis", 0, 0, null], ["beatrix", 2, 0, null], ["aldous", 6, 0, "yellow"],
    ["edric", 1, 1, null], ["maren", 4, 1, "yellow"], ["tobin", 7, 1, null], ["elowen", 9, 1, "purple"], ["fenn", 12, 1, "green"],
    ["cass", 3, 2, "yellow"], ["wren", 8, 2, "blue"],
  ], [["Wren's wet-nurse", "Name unknown; a Card with no Article.", 11, 2]]);
  // One Card in the Trash.
  await run(
    `INSERT INTO bl_cards (id, project_id, bloodline_id, name, born, died, summary, x, y, deleted_at, article_id, own, picture, colour)
     VALUES ($1, $2, $3, 'Stillborn twin (cut)', '', '', 'Cut from the family tree; waiting in the Trash.', $4, $5, $6, NULL, '[]', 1, NULL)`,
    [id(), project, houses, 10 * GRID_COL, 2 * GRID_ROW, now]
  );
  await bloodline("The Ilvaren", [
    ["aerandil", 0, 0, "purple"], ["lithiel", 2, 0, null],
    ["caelir", 1, 1, null], ["sorwen", 3, 1, null],
    ["elowen", 1, 2, "purple"], ["thalas", 5, 2, null], ["tobin", 3, 2, null],
    ["wren", 2, 3, "blue"], ["nimriel", 5, 3, null],
  ], []);

  // Maps: Don's village map of Greyford, with pins linked to Articles and two
  // labels. The picture goes in the Gallery too, as every map's does.
  const bytes = new Uint8Array(await (await fetch(villageMap)).arrayBuffer());
  const image = id();
  const file = await storeImage(project, image, bytes);
  await run("INSERT INTO images (id, project_id, file, name) VALUES ($1, $2, $3, $4)", [
    image, project, file, "Greyford village map",
  ]);
  const map = id();
  await run("INSERT INTO maps (id, project_id, name, image_id, view) VALUES ($1, $2, $3, $4, NULL)", [
    map, project, "Greyford", image,
  ]);
  // The starting pin types, and one of the extra ones.
  const types = new Map<string, string>();
  for (const t of [...DEFAULT_PIN_TYPES, { name: "Market", colour: "yellow", symbol: "shop" }]) {
    const type = id();
    types.set(t.name, type);
    await run("INSERT INTO pin_types (id, project_id, name, colour, symbol, hidden) VALUES ($1, $2, $3, $4, $5, 0)", [
      type, project, t.name, t.colour, t.symbol,
    ]);
  }
  await run("INSERT OR REPLACE INTO settings (key, value) VALUES ($1, $2)", [`pintypes:${project}`, "1"]);
  // [name, x, y (in the picture's pixels), type, Article]
  const pins: [string, number, number, string, string][] = [
    ["The Old Bridge", 792, 836, "Landmark", "bridge"],
    ["Greyford Green", 447, 980, "Village", "green"],
    ["Greyford Market", 1066, 905, "Market", "market"],
    ["Battle of Greyford", 930, 1010, "Battle", "greyford"],
  ];
  for (const [pinName, x, y, type, key] of pins) {
    await run(
      `INSERT INTO pins (id, project_id, map_id, name, x, y, type_id, article_id, link_map)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL)`,
      [id(), project, map, pinName, x, y, types.get(type)!, ids.get(key)!]
    );
  }
  // [text, x, y, size, bold, italic, angle]
  const labels: [string, number, number, string, number, number, number][] = [
    ["Greyford", 330, 560, "h", 1, 0, 0],
    ["River Grey", 1060, 560, "l", 0, 1, 0],
  ];
  for (const [text, x, y, size, bold, italic, angle] of labels) {
    await run(
      `INSERT INTO map_labels (id, project_id, map_id, text, x, y, size, bold, italic, colour, angle)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, $10)`,
      [id(), project, map, text, x, y, size, bold, italic, angle]
    );
  }

  // The Desk: two chapters that mention the Articles (and a lowercase "wren",
  // the bird, which shouldn't count).
  const pid = { p1: paraId(), p2: paraId(), p3: paraId(), p4: paraId(), p5: paraId(), p6: paraId(), p7: paraId() };
  const para = (p: string, ...content: Inline[]) => ({ type: "paragraph", attrs: { pid: p }, content });
  const heading = (level: number, text: string) => ({ type: "heading", attrs: { level, pid: paraId() }, content: [t(text)] });
  const rangeId = "bm-" + paraId();
  const doc = {
    type: "doc",
    attrs: { bookmarks: { [pid.p4]: "Wren leaves home", [rangeId]: "The Order is banned" } },
    content: [
      heading(1, "Part One: Silverwood"),
      heading(2, "Chapter 1: The Lantern Road"),
      para(pid.p1, t("A wren sang in the hedge as Wren laced her boots. Gammer Fenn watched from the doorway, saying nothing, which was how Gammer said most things.")),
      para(pid.p2, t("“Your mother,” Gammer said at last, “was called "), t("the Lantern Maiden", "italic"), t(" by people who never met her. Silverwood remembers her by another name.”")),
      { type: "blockquote", content: [para(pid.p3, t("Carry the light where the old trees cannot. — saying of the Lantern Order"))] },
      { type: "horizontalRule" },
      heading(2, "Chapter 2: Thornhold"),
      para(pid.p4, t("Wren", "bold"), t(" left Silverwood on the third of Frostwane, with moonwine in one pocket and a stolen map in the other.")),
      para(pid.p5,
        t("The gates of Thornhold were shut. Above them hung the banner of Queen Maren, and below it a notice: "),
        { type: "text", text: "the Lantern Order is not welcome here", marks: [{ type: "bookmarkRange", attrs: { id: rangeId, colour: "green" } }] },
        t(".")),
      { type: "bulletList", content: [
        { type: "listItem", content: [para(paraId(), t("Find the Lanterners."))] },
        { type: "listItem", content: [para(paraId(), t("Do not mention Elowen."))] },
      ] },
      para(pid.p6, t("Maren the Bright had not smiled since Greyford, they said. Wren thought she looked more tired than grim.")),
      para(pid.p7, t("Somewhere behind her, Elowen Ilvaren’s lantern was still burning.")),
    ],
  };
  await run("INSERT INTO desk (project_id, content) VALUES ($1, $2)", [project, JSON.stringify(doc)]);

  // Scratchpad: a free Note and one attached to a paragraph.
  await run("INSERT INTO scratchpad (project_id, notes) VALUES ($1, $2)", [
    project,
    JSON.stringify([
      { id: id(), x: 0, y: 0, text: "Does Wren know Elowen is alive? Decide before Chapter 3." },
      { id: id(), x: 0, y: 0, text: "Foreshadow the comet here.", pid: pid.p5 },
    ]),
  ]);
  await run("INSERT INTO word_lists (project_id, words) VALUES ($1, $2)", [
    project, JSON.stringify(["Lanterners", "gloamlight", "moonwine", "Vael", "Wyrdwright"]),
  ]);
  return { project, about };
}