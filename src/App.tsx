import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
} from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ACCENTS, applyAccent, applyMode, type Mode, savedAccent, savedMode } from "./theme";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import Database from "@tauri-apps/plugin-sql";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  useEditor,
  useEditorState,
  EditorContent,
  Extension,
  Mark,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import type { EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { Fragment, Slice } from "@tiptap/pm/model";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { Mapping } from "@tiptap/pm/transform";
import type { Transaction } from "@tiptap/pm/state";
import Calendars, {
  calendarHits,
  type CalendarFocus,
  type DayItem,
  DateEntry,
  formatDate,
  gregorian,
  readCalendar,
  reportDates,
  slotOf,
  compareDates,
  type Calendar,
  type Kin,
  type CalendarRow,
} from "./Calendars";
import Timelines, {
  type EventLink,
  type EventRelation,
  type EventRow,
  shortDate,
  type TimelineRow,
} from "./Timelines";
import Bloodlines, { type BloodlineRow, type CardRow, type Character, type LineRow } from "./Bloodlines";
import {
  CARD_COLUMNS,
  GRID_COL,
  GRID_ROW,
  gridOn,
  lifeOf,
  LINE_COLUMNS,
  shownCard,
} from "./bloodlineData";
import Maps, {
  DEFAULT_PIN_TYPES,
  type MapRow,
  MAP_COLUMNS,
  type PinRow,
  PIN_COLUMNS,
  type PinTypeRow,
  PIN_TYPE_COLUMNS,
  type LabelRow,
  LABEL_COLUMNS,
} from "./Maps";
import { buildExampleProject } from "./sampleProject";
import Welcome from "./Welcome";
import Quote from "./Quote";
import { QUOTES } from "./quotes";
import FeaturePanel from "./FeaturePanel";
import Gallery, { GALLERY_DEFAULTS, type GalleryPrefs, sortPictures } from "./Gallery";
import GalleryCats, { categoryTree, withInside } from "./GalleryCats";
import ArticleSearch, { revealMatch, type Searchable } from "./ArticleSearch";
import Trash from "./Trash";
import Settings, {
  type SettingsSection,
  NUDGE_CHOICES,
  NUDGE_DEFAULT,
  BACKUP_EVERY_CHOICES,
  BACKUP_EVERY_DEFAULT,
  KEEP_CHOICES,
  KEEP_DEFAULT,
} from "./Settings";
import SummaryPreview from "./SummaryPreview";
import { LinkTextBox, RelabelButton } from "./LinkText";
import ProjectSearch, {
  type SearchItem,
  type SearchState,
  type SearchTarget,
} from "./ProjectSearch";
import { spans } from "./searchText";
import { RELATION_WORDS, ANCESTORS, PARTNERS, SIBLINGS, DESCENDANTS, counterpartOf, newWord } from "./relations";
import SpecialChars, { RECENT_MAX } from "./SpecialChars";
import Lookup from "./Lookup";
import { caretSpot, indexAtPoint, matchCase as likeCase, wordAround } from "./words";
import { shortWord } from "./Spelling";
import Scratchpad, { type Note, freedPlace, deskChanged } from "./Scratchpad";
import Help from "./Help";
import { logError } from "./errorLog";
import Tour, { find as findShowing } from "./Tour";
import { TOURS, type TourStep } from "./tours";
import {
  Spelling,
  Autocomplete,
  SpellArea,
  SpellChoices,
  DIALECTS,
  SPELL_DEFAULTS,
  type SpellSettings,
  type DialectName,
  type Flag,
  readSpellSettings,
  WordListBox,
  spellChanged,
  wordKey,
  wordsIn,
  flagAt,
  applyFix,
  ignore,
} from "./Spelling";
import "./App.css";

type Article = {
  id: string;
  title: string;
  body: string;
  deleted_at: string | null;
  project_id: string;
  type: string | null; // null means Unsorted
  other_names: string; // separated by commas, as typed
  tags: string; // likewise
  summary: string;
  fields: string | null; // null means just the type's blank suggestions
  layout: string | null; // null means one unnamed section
  // Set when the article goes to the Trash with links: what to do with its
  // name where it's linked, once it's deleted forever. Restoring clears it.
  name_choice: NameChoice | null;
  // When its text last changed, for the Recent list. Older articles have none.
  edited_at?: string | null;
  // The id of the user-made category it's in; none means Uncategorised.
  category?: string | null;
};

// A user-made Article category. "parent" is the category it sits inside
// ("" for the top level).
type Category = { id: string; project_id: string; name: string; parent: string };

type Field = {
  key: string;
  name: string;
  value: string;
  suggestion: string | null; // null means you added it yourself
  // A deleted Other names, Honorific or Suffix, remembered so it stays deleted.
  removed?: boolean;
  include?: boolean; // Honorific and Suffix: whether the heading shows them
  pair?: string; // Experimental, on Born: its label pair, like "Began/Ended"
  date?: string; // Experimental, on an Event: its date (value holds its few words)
  // Experimental, on Born: the person's name and group fields have been given
  // (so one you delete stays deleted). Cleared when the dates stop being a life.
  named?: boolean;
  section?: string; // none means the last section
  col?: number; // from 0, left to right
  row?: number; // shared by the section's columns; none means the bottom
  // A field you made: the article it links to (value keeps the name it had).
  link?: string;
  // The text the linked article's page shows for this article, in its list of
  // fields that link to it, instead of this article's title.
  backShown?: string;
  // The text such a link shows instead of the article's title, like
  // "Avalonian" for Avalon. None means the title, which follows renames.
  shown?: string;
};

type Section = {
  id: string;
  name: string;
  divider: boolean;
  columns?: number; // 1 to 4; none means 1
};

type Layout = {
  sections: Section[]; // top to bottom; never empty
  // Where deleted default fields were, so restoring can put them back.
  gone?: Record<
    string,
    {
      section: string;
      col?: number;
      row?: number;
      alone?: boolean; // nothing else was in its row
      at?: number; // its place in the list, from before columns
    }
  >;
};

// A template you saved from an Article's layout: its sections and where its
// fields sit, with nothing typed in them. Kept for the whole app, so every
// Project can use them; changing one later leaves Articles made from it alone.
type ArticleTemplate = {
  id: string;
  name: string;
  fields: Field[];
  layout: Layout;
};

const layoutOf = (a: Article): Layout =>
  a.layout
    ? (JSON.parse(a.layout) as Layout)
    : { sections: [{ id: "first", name: "", divider: true }] };

// The fields in each section, top to bottom. Fields with no section (new ones)
// go at the bottom of the last.
function arrange(fields: Field[], sections: Section[]): Field[][] {
  if (sections.length === 1) return [fields];
  const placed = (f: Field) => sections.some((s) => s.id === f.section);
  return sections.map((section, i) => [
    ...fields.filter((f) => f.section === section.id),
    ...(i === sections.length - 1 ? fields.filter((f) => !placed(f)) : []),
  ]);
}

// Gives every field in a section its column and row. Wholly empty rows close
// up, fields without a row go at the bottom, and two that would share a space
// (after losing a column, say) get a row each.
function cells(group: Field[], columns = 1): Field[] {
  const sorted = [...group].sort(
    (a, b) =>
      (a.row ?? 1e9) - (b.row ?? 1e9) || (a.col ?? 0) - (b.col ?? 0)
  );
  const used = new Set<number>();
  let row = -1;
  let last: number | undefined;
  return sorted.map((f) => {
    const col = Math.min(f.col ?? 0, columns - 1);
    if (f.row === undefined || f.row !== last || used.has(col)) {
      row++;
      used.clear();
    }
    used.add(col);
    last = f.row;
    return { ...f, col, row };
  });
}

// Writes down where each field is, ready to save. They end up in reading order:
// across the columns, then down.
const pin = (groups: Field[][], sections: Section[]): Field[] =>
  groups.flatMap((group, i) =>
    cells(group, sections[i].columns).map((f) => ({
      ...f,
      section: sections[i].id,
    }))
  );

// Moves rows from "row" downwards, to make room.
const pushDown = (group: Field[], row: number, by = 1) =>
  group.map((f) => (f.row! >= row ? { ...f, row: f.row! + by } : f));

// Moves a field to a space in a section. With "push", that row and those below
// it move down first.
function placeField(
  fields: Field[],
  sections: Section[],
  key: string,
  to: number,
  col: number,
  row: number,
  push: boolean
): Field[] {
  const moving = fields.find((f) => f.key === key)!;
  const groups = arrange(fields, sections).map((group, i) =>
    cells(group, sections[i].columns).filter((f) => f.key !== key)
  );
  if (push) groups[to] = pushDown(groups[to], row);
  groups[to].push({ ...moving, col, row });
  return pin(groups, sections);
}

// How far each arrow key moves a field: across, then down.
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

// A to Z, ignoring capitals and accents, with numbers in number order. One
// shared comparer: making a new one for each comparison was slow.
const nameOrder = new Intl.Collator(undefined, { sensitivity: "base", numeric: true }).compare;

// Changes whenever a field changes its place.
const orderOf = (fields: Field[]) =>
  fields.map((f) => `${f.key}/${f.section}/${f.col}/${f.row}`).join();

// The fields each type suggests. Edit these lists to change the suggestions.
// Since 14 Dec 2026 there is one Article type, stored as "Experimental" (its
// name while on trial). The old categories (Characters, Places...) are gone.
// Dates come from the Key date button: a pair (kept as Born, Died and Age, so
// Bloodlines and Age read them, labelled by the pair on Born) or any number
// of Events.
const ARTICLE = "Experimental";
const TEMPLATES: Record<string, string[]> = {
  [ARTICLE]: ["Connections"],
};

// Experimental: the label pairs Start and End can wear. Other lets you type both.
const DATE_PAIRS = ["Born/Died", "Began/Ended", "Founded/Fell"];
const pairOf = (fields: Field[]) =>
  (fields.find((f) => f.suggestion === "Born")?.pair || DATE_PAIRS[0]).split("/");

// Experimental: stands in for the type when the fields a person may have are
// wanted (Restore fields). Never an article's own type.
const PERSON_TEMPLATE = "Experimental person";

// Fields every article has. Their text is kept with the article itself, so the
// field list only records where they sit.
const LIST_FIELDS = ["Other names", "Tags"] as const;

const listColumn = (f: Field) =>
  f.suggestion === "Other names"
    ? "other_names"
    : f.suggestion === "Tags"
      ? "tags"
      : undefined;

const isListName = (name: string) =>
  (LIST_FIELDS as readonly string[]).includes(name);

// Wyrdwright will do things with these fields, so their names are fixed.
const LOCKED: string[] = [
  ...LIST_FIELDS,
  "Honorific",
  "First name",
  "Family name",
  "Suffix",
  "Known as",
  "Relationships",
  "Family",
  "Lineage",
  "Dynasty",
  "Born",
  "Died",
  "Age",
  "Nationality",
  "Nationals",
  "Event",
  "Connections",
];

const isLocked = (f: Field) =>
  f.suggestion !== null && LOCKED.includes(f.suggestion);

const sameName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.toLowerCase();

function suggestedFields(type: string | null): Field[] {
  const names =
    type === PERSON_TEMPLATE
      ? [...NAME_PARTS, "Connections", ...GROUPS]
      : [...(TEMPLATES[type ?? ""] ?? [])];
  // After Known as on a person, first otherwise.
  const at = type === PERSON_TEMPLATE ? names.indexOf("Known as") + 1 : 0;
  names.splice(at, 0, ...LIST_FIELDS);
  return names.map((name) => ({
    key: name,
    name,
    value: "",
    suggestion: name,
  }));
}

// Gives an article saved before Other names and Tags were fields those two. An
// empty field of yours with either name becomes it; one with text stays yours.
function withListFields(fields: Field[], type: string | null): Field[] {
  const next = [...fields];
  const find = (name: string) => next.findIndex((f) => f.suggestion === name);
  // They follow the last of these that the article has.
  const before = TEMPLATES[type ?? ""] ?? [];
  const anchor = [...before]
    .reverse()
    .map(find)
    .find((at) => at >= 0);
  let after = anchor ?? -1;
  for (const name of LIST_FIELDS) {
    let at = find(name);
    if (at < 0) {
      at = next.findIndex((f) => sameName(f.name, name) && !f.value.trim());
      if (at >= 0) {
        next[at] = { ...next[at], name, suggestion: name };
      } else {
        at = after + 1;
        next.splice(at, 0, { key: name, name, value: "", suggestion: name });
      }
    }
    after = at;
  }
  return next;
}

// The fields that hold links to other articles. Each link has two ends, stored
// as "parent" and "child". For nationality the Place is the parent end. Relationships
// links are listed from either end: the older person of a pair is the parent end.
const SIDES = ["Relationships", "Nationality", "Nationals", "Connections"] as const;
type Side = (typeof SIDES)[number];

const LINK_FIELDS = {
  Relationships: { kind: "family", end: "either", type: null, noun: "relative" },
  Nationality: { kind: "nationality", end: "child", type: null, noun: "nationality" },
  Nationals: { kind: "nationality", end: "parent", type: null, noun: "national" },
  // Experimental: links to any article, each with a word for each end. They
  // are family links, so Relationships and Bloodlines see them too.
  Connections: { kind: "family", end: "either", type: null, noun: "connection" },
} as const;

const sideOf = (f: Field) => SIDES.find((side) => f.suggestion === side);

// The groups a Character can belong to, biggest last: a Family sits in a
// Lineage, which sits in a Dynasty.
const GROUPS = ["Family", "Lineage", "Dynasty"] as const;
type Group = (typeof GROUPS)[number];

// The fields that can be left out of the heading, each with a checkbox.
const OPTIONAL_PARTS = ["Honorific", "Suffix"];

const isOptionalPart = (f: Field) =>
  f.suggestion !== null && OPTIONAL_PARTS.includes(f.suggestion);

// The heading a Character's name fields make. Empty if they say nothing.
function headingFrom(fields: Field[]): string {
  const part = (name: string) => {
    const f = fields.find((f) => f.suggestion === name && !f.removed);
    if (!f || (isOptionalPart(f) && !f.include)) return "";
    return f.value.replace(/\s+/g, " ").trim();
  };
  const name = ["Honorific", "First name", "Family name"]
    .map(part)
    .filter(Boolean)
    .join(" ");
  const suffix = part("Suffix");
  // A suffix typed with its own comma sits right against the name.
  const gap = name && suffix && !suffix.startsWith(",") ? " " : "";
  return name + gap + suffix;
}

// fieldsOf's answers, by saved text. Working them out again for every article
// on every change slowed the app in big Projects.
const fieldsSeen = new Map<string, Field[]>();

function fieldsOf(article: Article): Field[] {
  if (!article.fields) return suggestedFields(article.type);
  const seenKey = `${article.type ?? ""}\n${article.fields}`;
  const seen = fieldsSeen.get(seenKey);
  if (seen) return seen.slice();
  const worked = workOutFields(article.fields, article.type);
  if (fieldsSeen.size > 5000) fieldsSeen.clear();
  fieldsSeen.set(seenKey, worked);
  return worked.slice();
}

function workOutFields(text: string, type: string | null): Field[] {
  // A fixed field that was renamed earlier gets its proper name back.
  const saved = (JSON.parse(text) as Field[]).map((f) =>
    isLocked(f) ? { ...f, name: f.suggestion! } : f
  );
  // Old Relationships and Nationality fields show as Connections.
  const fields = withListFields(saved, type).filter(
    (f) =>
      !OLD_LINK_FIELDS.includes(f.suggestion ?? "") &&
      !DROPPED_PARTS.includes(f.suggestion ?? "")
  );
  return withPersonFields(withKeyDates(fields));
}

const OLD_LINK_FIELDS = ["Relationships", "Nationality", "Nationals"];

// Experimental: the fields a person has, as on Characters. They come with a
// Born / Died pair and go (the empty ones) when the dates stop being a life.
// Honorific and Suffix were dropped (Don, 16 Dec): Known as does their job.
const NAME_PARTS = ["First name", "Family name", "Known as"];
const DROPPED_PARTS = ["Honorific", "Suffix"];
const PERSON_FIELDS = [...NAME_PARTS, ...GROUPS];

// Whether an Experimental Article's dates are a life: Born / Died.
const isPerson = (fields: Field[]) =>
  fields.some((f) => f.suggestion === "Born") && pairOf(fields)[0] === "Born";

// Experimental: a person not yet given their name and group fields gets them.
// The name parts go first, Family, Lineage and Dynasty after Connections.
function withPersonFields(fields: Field[]): Field[] {
  const born = fields.find((f) => f.suggestion === "Born");
  if (!born || born.named || !isPerson(fields)) return fields;
  // A deleted name part, remembered from before, comes back.
  let next = fields
    .filter((f) => !(f.removed && PERSON_FIELDS.includes(f.suggestion ?? "")))
    .map((f) => (f === born ? { ...f, named: true } : f));
  const has = (name: string) => next.some((f) => f.suggestion === name);
  const adopt = (name: string) => {
    // A field you added with one of these names becomes it.
    const own = next.findIndex((f) => f.suggestion === null && sameName(f.name, name));
    if (own < 0) return false;
    next[own] = { ...next[own], name, suggestion: name };
    return true;
  };
  const make = (name: string, near: Field | undefined, row: number | undefined): Field => ({
    key: `${name} person`,
    name,
    value: "",
    suggestion: name,
    ...(near?.row === undefined || row === undefined
      ? {}
      : { section: near.section, col: near.col, row }),
  });
  // Each name part goes after the one before it (First name, Family name...),
  // else before the first of the name parts, Other names, Tags or Connections.
  NAME_PARTS.forEach((name, i) => {
    if (has(name) || adopt(name)) return;
    const find = (n: string) => next.findIndex((f) => f.suggestion === n);
    const after = NAME_PARTS.slice(0, i).reverse().map(find).find((at) => at >= 0);
    if (after !== undefined) {
      const near = next[after];
      next.splice(after + 1, 0, make(name, near, near.row === undefined ? undefined : near.row + 0.1));
      return;
    }
    const before = [...NAME_PARTS.slice(i + 1), "Other names", "Tags", "Connections"]
      .map(find)
      .find((at) => at >= 0) ?? 0;
    const near = next[before];
    next.splice(before, 0, make(name, near, near?.row === undefined ? undefined : near.row - 0.5));
  });
  // After Connections, else after Tags.
  let at = ["Connections", "Tags"].map((n) => next.findIndex((f) => f.suggestion === n)).find((i) => i >= 0) ?? next.length - 1;
  const links = next[at];
  GROUPS.forEach((name, i) => {
    if (has(name) || adopt(name)) return;
    next.splice(++at, 0, make(name, links, links?.row === undefined ? undefined : links.row + (i + 1) / 4));
  });
  return next;
}

// A new person's fields: a Born / Died pair, with the name and group fields
// it brings. For Bloodlines Cards and the sample project.
function personFields(): Field[] {
  const field = (name: string, part: Partial<Field> = {}): Field => ({
    key: name,
    name,
    value: "",
    suggestion: name,
    ...part,
  });
  const fields = [
    ...suggestedFields(ARTICLE),
    field("Born", { pair: DATE_PAIRS[0] }),
    field("Died"),
    field("Age"),
  ];
  return fieldsOf({ type: ARTICLE, fields: JSON.stringify(fields) } as Article);
}

// The template an article's Restore fields offers: an Experimental person's
// includes the name and group fields.
const templateOf = (article: Article, fields: Field[]) =>
  article.type === "Experimental" && isPerson(fields) ? PERSON_TEMPLATE : article.type;

// Experimental: once the dates stop being a life, the person fields with
// nothing in them go. Ones with text stay, for you to delete.
const withoutPersonFields = (fields: Field[]) =>
  fields
    .filter((f) => !(PERSON_FIELDS.includes(f.suggestion ?? "") && !f.value.trim()))
    .map((f) => (f.suggestion === "Born" ? { ...f, named: false } : f));

// Experimental Articles made before the Key date button (13 Dec 2026): the
// Key dates list becomes Events, and Start, End and Age that came with the
// article and were never filled in go.
function withKeyDates(fields: Field[]): Field[] {
  return fields.flatMap((f) => {
    if (f.suggestion === "Key dates") {
      const old = (f as Field & { items?: { id: string; date: string; text: string }[] }).items;
      const lines = old ?? (f.value.trim() ? [{ id: f.key, date: "", text: f.value }] : []);
      return lines.map((i) => ({
        key: `event ${i.id}`,
        name: "Event",
        value: i.text,
        suggestion: "Event",
        date: i.date,
        section: f.section,
        col: f.col,
      }));
    }
    const unused =
      !fields.some((g) => g.suggestion === "Born" && (g.pair || g.value.trim())) &&
      !fields.some((g) => g.suggestion === "Died" && g.value.trim());
    if (unused && (f.suggestion === "Born" || f.suggestion === "Died" || f.suggestion === "Age")) return [];
    return [f];
  });
}

// Adds the type's default fields that are missing (or just those picked), each
// after the one that comes before it in the template. Yours keep their order.
function withDefaults(
  fields: Field[],
  type: string | null,
  picked?: string[]
): Field[] {
  const next = [...fields];
  let after = 0;
  for (const wanted of suggestedFields(type)) {
    const name = wanted.name;
    let at = next.findIndex((f) => f.suggestion === name);
    if (at < 0 && picked && !picked.includes(name)) continue;
    // Other names and Tags never take over a field of yours that has text.
    if (at < 0 && !isListName(name)) {
      at = next.findIndex((f) => sameName(f.name, name));
      // A field you added with a fixed field's name becomes that field.
      if (at >= 0 && LOCKED.includes(name)) {
        next[at] = { ...next[at], name, suggestion: name };
      }
    }
    if (at < 0) {
      at = after;
      next.splice(at, 0, { ...wanted, key: crypto.randomUUID() });
    }
    after = at + 1;
  }
  return next;
}

// The names of the type's default fields that an article doesn't have.
const missingDefaults = (fields: Field[], type: string | null) =>
  suggestedFields(type)
    .map((f) => f.name)
    .filter(
      (name) =>
        !fields.some(
          (f) =>
            f.suggestion === name ||
            (!LOCKED.includes(name) && sameName(f.name, name))
        )
    );

// A link joins two articles. It's stored once, with the lower ID first.
// Saved fields with each link to an article moved to that article's new ID
// (restoring a backup gives every article a new one). A link to an article
// that didn't come along keeps its text and stops being a link.
function relinkFields(text: string, ids: Map<string, string>): string {
  try {
    const fields = JSON.parse(text) as Field[];
    if (!fields.some((f) => f.link)) return text;
    return JSON.stringify(
      fields.map((f) => {
        if (!f.link) return f;
        const link = ids.get(f.link);
        return link ? { ...f, link } : { ...f, link: undefined, shown: undefined, backShown: undefined };
      })
    );
  } catch {
    return text;
  }
}

// a_label and b_label: the text each end shows, seen from the other end's
// article, instead of its title (21 Dec 2026). Empty means the title.
type Link = { a: string; b: string; a_label?: string; b_label?: string };

// The text a link shows for the other end, seen from an article.
const linkLabel = (l: Link, from: string) => (l.a === from ? l.b_label : l.a_label) ?? "";

const linkBetween = (x: string, y: string): Link =>
  x < y ? { a: x, b: y } : { a: y, b: x };

// An entry in a Related list that is just a name: what's left of an article
// that was deleted forever with "Keep name".
type NameLink = { id: string; article_id: string; name: string };

// What to do with an article's name where it's linked, on Delete forever.
type NameChoice = "keep" | "remove";

// The line in the pop-up saying how many links there are.
function linkCount(name: string, live: number, trashed: number) {
  const links = (n: number) => `${n} ${n === 1 ? "link" : "links"}`;
  const start = `${name} still has ${links(live || trashed)}`;
  if (!trashed) return `${start}.`;
  if (live) {
    const where = trashed === 1 ? "an article" : "articles";
    return `${start}, plus ${trashed} with ${where} in the Trash.`;
  }
  return trashed === 1
    ? `${start}, with an article in the Trash.`
    : `${start}, all with articles in the Trash.`;
}

// Every name an article can be found by when linking.
const namesOf = (a: Article) => [
  a.title,
  ...a.other_names.split(","),
  fieldsOf(a).find((f) => f.suggestion === "Known as")?.value ?? "",
];

// Puts typed tags into one shape: separated by a comma and a space, with no
// repeats. Hashtags are accepted: "#Mum #Dragon_Lady" becomes "Mum, Dragon
// Lady". Underscores and "#" inside other tags are left as typed.
function tidyTags(text: string): string {
  const tags = text.split(/[,;]/).flatMap((piece) => {
    const tag = piece.trim();
    if (!tag.startsWith("#")) return [tag];
    return tag
      .split(/\s+(?=#)/)
      .map((t) => t.replace(/^#+/, "").replace(/[_\s]+/g, " ").trim());
  });
  const seen = new Set<string>();
  return tags
    .filter((tag) => {
      const key = tag.toLowerCase();
      if (!tag || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join(", ");
}

// Tidies a Tags box when you leave it, never while you're typing, and only if
// you changed it.
const tidiesTags = (value: string, apply: (tidy: string) => void) => ({
  onFocus: (e: FocusEvent<HTMLInputElement>) => {
    e.currentTarget.dataset.before ??= value;
  },
  onBlur: (e: FocusEvent<HTMLInputElement>) => {
    const box = e.currentTarget;
    // Switching to another window isn't leaving the box.
    if (document.activeElement === box) return;
    const { before } = box.dataset;
    delete box.dataset.before;
    if (before === undefined || before === value) return;
    const tidy = tidyTags(value);
    if (tidy !== value) apply(tidy);
  },
});

// Shown when the mouse rests on the "user" tag.
const USER_NOTE = "A field you created, not one of Wyrdwright's defaults.";

// Shown when the mouse rests on the Known as field.
// Experimental: the label of Start, End or Age. The drop-down of pairs sits
// under the End's label ("menu"), or under Start's while End is hidden.
function PairLabel({
  field,
  pair,
  readOnly,
  menu,
  onPair,
}: {
  field: Field;
  pair: string[];
  readOnly: boolean;
  menu: boolean;
  onPair: (pair: string) => void;
}) {
  if (field.suggestion === "Age")
    return <span className="pair-label">{pair[0] === "Born" ? "Age" : "Length"}</span>;
  const label = <span className="pair-label">{field.suggestion === "Died" ? pair[1] : pair[0]}</span>;
  if (!menu) return label;
  const joined = pair.join("/");
  return (
    <span className="pair-stack">
    {label}
    <select
      className="pair-pick"
      aria-label="Date labels"
      title="What these dates are called"
      disabled={readOnly}
      value={joined}
      onChange={(e) => onPair(e.target.value)}
    >
      {[...new Set([...DATE_PAIRS, joined])].map((p) => (
        <option key={p} value={p}>
          {p.replace("/", " / ")}
        </option>
      ))}
    </select>
    </span>
  );
}

// Experimental: puts dates on a Timeline as an Event linked to the article.
// One Timeline (or none yet): a button. Several: a drop-down to pick one.
// Timelines that already have that Event can't be picked again.
function AddToTimeline({
  timelines,
  taken,
  disabled,
  onAdd,
}: {
  timelines: TimelineRow[];
  taken: Set<string>;
  disabled: boolean;
  onAdd: (timeline: string | null) => void;
}) {
  const note = disabled ? "Pick a date first" : undefined;
  if (timelines.length < 2) {
    const only = timelines[0];
    const done = !!only && taken.has(only.id);
    return (
      <button
        className="to-timeline"
        disabled={disabled || done}
        title={done ? `Already on ${only.name || "Untitled Timeline"}` : (note ?? (only ? undefined : "Makes a new Timeline"))}
        onClick={() => onAdd(only?.id ?? null)}
      >
        {done ? "On Timeline" : "Add to Timeline"}
      </button>
    );
  }
  return (
    <select
      className="to-timeline"
      aria-label="Add to Timeline"
      title={note}
      disabled={disabled || timelines.every((t) => taken.has(t.id))}
      value=""
      onChange={(e) => e.target.value && onAdd(e.target.value)}
    >
      <option value="">Add to Timeline...</option>
      {timelines.map((t) => (
        <option key={t.id} value={t.id} disabled={taken.has(t.id)}>
          {t.name || "Untitled Timeline"}
          {taken.has(t.id) ? " (already on it)" : ""}
        </option>
      ))}
    </select>
  );
}

// Experimental: the Key date button. Its menu adds a pair of dates (only
// while the article has none) or an Event.
function KeyDateMenu({
  pair,
  onPick,
}: {
  // The article's pair of dates, like "Began/Ended", or null if it has none.
  pair: string | null;
  onPick: (choice: string) => void; // a pair, like "Born/Died"
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  // Events are made with Create event, in the Events section. With dates
  // already set the button is off (they're changed beside the dates).
  const choices = DATE_PAIRS;
  return (
    <span className="key-date-menu" ref={box}>
      <button
        aria-expanded={open}
        disabled={!!pair}
        title={pair ? "This article already has its key dates" : undefined}
        onClick={() => setOpen(!open)}
      >
        Key date
      </button>
      {open && (
        <span className="key-date-list" role="menu">
          {choices.map((c) => (
            <button
              key={c}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onPick(c);
              }}
            >
              {c.replace("/", " / ")}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

// Edit layout's Change template button: a menu of Blank and your templates.
// Picking one gives the open Article that template's layout.
function ChangeTemplateButton({
  templates,
  onPick,
}: {
  templates: ArticleTemplate[];
  onPick: (template: ArticleTemplate | null) => void; // null means Blank
}) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const box = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !menu.current?.contains(t)) setAt(null);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setAt(null);
    };
    const shut = () => setAt(null);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc, true);
    window.addEventListener("resize", shut);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc, true);
      window.removeEventListener("resize", shut);
    };
  }, [at]);
  const pick = (t: ArticleTemplate | null) => {
    setAt(null);
    onPick(t);
  };
  return (
    <>
      <button
        ref={box}
        aria-expanded={!!at}
        title="Give this article the layout of one of your templates"
        onClick={(e) => {
          if (at) return setAt(null);
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ left: r.left, top: r.bottom + 2 });
        }}
      >
        Change template {"\u25BE"}
      </button>
      {at && (
        <div
          className="desk-menu tpl-menu"
          role="menu"
          ref={menu}
          style={{ left: at.left, top: at.top }}
        >
          <div className="tpl-row">
            <button role="menuitem" className="tpl-name" onClick={() => pick(null)}>
              Blank
            </button>
          </div>
          {templates.length > 0 && <hr />}
          {templates.map((t) => (
            <div className="tpl-row" key={t.id}>
              <button role="menuitem" className="tpl-name" onClick={() => pick(t)}>
                {t.name}
              </button>
            </div>
          ))}
          {templates.length === 0 && (
            <p>Save one with Save as template, in Edit layout.</p>
          )}
        </div>
      )}
    </>
  );
}

// The New article button. Pressed, it makes an Article from the default
// template (Blank if none); its arrow opens the menu: Blank, then your
// templates, each of which can be made the default, renamed or deleted.
function NewArticleButton({
  templates,
  defaultId,
  disabled,
  onNew,
  onSetDefault,
  onRename,
  onDelete,
}: {
  templates: ArticleTemplate[];
  defaultId: string; // "" means Blank
  disabled: boolean;
  onNew: (template: ArticleTemplate | null) => void; // null means Blank
  onSetDefault: (id: string) => void;
  onRename: (template: ArticleTemplate) => void;
  onDelete: (template: ArticleTemplate) => void;
}) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !menu.current?.contains(t)) setAt(null);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setAt(null);
    };
    const shut = () => setAt(null);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc, true);
    window.addEventListener("resize", shut);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc, true);
      window.removeEventListener("resize", shut);
    };
  }, [at]);
  useEffect(() => {
    if (disabled) setAt(null);
  }, [disabled]);
  const chosen = templates.find((t) => t.id === defaultId);
  const star = (id: string, name: string) => (
    <button
      className={id === defaultId ? "tpl-star on" : "tpl-star"}
      aria-pressed={id === defaultId}
      aria-label={`Use ${name} when New article is pressed`}
      title={id === defaultId ? "Used when New article is pressed" : "Use when New article is pressed"}
      onClick={() => onSetDefault(id)}
    >
      {id === defaultId ? "\u2605" : "\u2606"}
    </button>
  );
  return (
    <div className="new new-split" ref={box}>
      <button
        disabled={disabled}
        title={chosen ? `Uses the template ${chosen.name}` : undefined}
        onClick={() => {
          setAt(null);
          onNew(chosen ?? null);
        }}
      >
        New article
      </button>
      <button
        className="new-more"
        disabled={disabled}
        aria-expanded={!!at}
        aria-label="New article from a template"
        title="Templates"
        onClick={(e) => {
          if (at) return setAt(null);
          const r = e.currentTarget.parentElement!.getBoundingClientRect();
          setAt({ left: r.left, top: r.bottom + 2 });
        }}
      >
        {"\u25BE"}
      </button>
      {at && (
        <div
          className="desk-menu tpl-menu"
          role="menu"
          ref={menu}
          style={{ left: at.left, top: at.top }}
        >
          <div className="tpl-row">
            <button
              role="menuitem"
              className="tpl-name"
              onClick={() => {
                setAt(null);
                onNew(null);
              }}
            >
              Blank
            </button>
            {star("", "Blank")}
          </div>
          {templates.length > 0 && <hr />}
          {templates.map((t) => (
            <div className="tpl-row" key={t.id}>
              <button
                role="menuitem"
                className="tpl-name"
                onClick={() => {
                  setAt(null);
                  onNew(t);
                }}
              >
                {t.name}
              </button>
              {star(t.id, t.name)}
              <button
                className="tpl-tool"
                aria-label={`Rename ${t.name}`}
                title="Rename"
                onClick={() => {
                  setAt(null);
                  onRename(t);
                }}
              >
                {"\u270E"}
              </button>
              <button
                className="tpl-tool"
                aria-label={`Delete ${t.name}`}
                title="Delete"
                onClick={() => {
                  setAt(null);
                  onDelete(t);
                }}
              >
                {"\u00D7"}
              </button>
            </div>
          ))}
          {templates.length === 0 && (
            <p>Save one with Save as template, in Edit layout.</p>
          )}
        </div>
      )}
    </div>
  );
}

// What a built-in field does, shown when the mouse rests on its name.
const FIELD_NOTES: Record<string, string> = {
  "Other names": "Other names for this. Search finds them, links can use them, and they count in \"Appears in\".",
  Tags: "Words to sort and find articles by. Search finds them.",
  "First name": "With Family name, names this person's Bloodlines Card when Known as is blank.",
  "Family name": "With First name, names this person's Bloodlines Card when Known as is blank.",
  Relationships: "Links to related people, with the word for each. Bloodlines lines update them.",
  Connections: "Links to any other article. Each one links back from the other article too.",
  Family: "The family this person belongs to. Bloodlines groups Cards by it when zoomed out.",
  Lineage: "The lineage this person's Family belongs to. Bloodlines groups Cards by it when zoomed out.",
  Dynasty: "The dynasty this person's Lineage belongs to. Bloodlines groups Cards by it when zoomed out.",
  Nationality: "Links to the place or nation this belongs to.",
  Nationals: "Links to the people or things that belong to this place.",
};

const KNOWN_AS_NOTE =
  "Names this person's Bloodlines Card. If blank, First name and Family name are used.";

// Shown when the mouse rests on an "In heading" checkbox.
const INCLUDE_NOTE = "Tick to show this in the article's heading.";

// A link between two articles with a direction: a parent and child, or a Place
// and one of its nationals. Stored once. Either one (not both) may be just a
// name, with no article, in which case its ID is null.
type Family = {
  kind: "family" | "nationality";
  id: string;
  parent_id: string | null;
  parent_name: string;
  child_id: string | null;
  child_name: string;
  // Family only: what the parent end is to the child end ("parent"), and what
  // the child end is to the parent end ("child").
  relationship: string;
  counterpart: string;
  // The text each end shows, seen from the other end's article, instead of its
  // title: Arthur's link to Avalon can read "Avalonian". Empty means the title.
  parent_label: string;
  child_label: string;
};

const FAMILY_COLUMNS =
  "id, parent_id, parent_name, child_id, child_name, relationship, kind, counterpart, parent_label, child_label";

// The text an entry shows for the relative, seen from an article: its own
// label if it has one, else nothing (meaning the title).
const labelIn = (r: Family, from: string) =>
  (r.parent_id === from ? r.child_label : r.parent_label) ?? "";

// Links saved before 10 Dec 2026 lose father, mother and so on, and gain the
// child's word. A word someone typed was the parent's, so the child is "child".
function upgradeFamily(r: Family): Family {
  if (r.kind !== "family" || r.counterpart) return r;
  const relationship = newWord(r.relationship);
  return { ...r, relationship, counterpart: counterpartOf(relationship) ?? "child" };
}

// The entries listed in one of an article's link fields.
function entriesFor(family: Family[], id: string, side: Side) {
  const { kind, end } = LINK_FIELDS[side];
  return family.filter(
    (r) =>
      r.kind === kind &&
      (end === "either" ? r.parent_id === id || r.child_id === id : r[`${end}_id`] === id)
  );
}

// Whether an entry links these two, either way round.
const joins = (r: Family, a: string | null, b: string | null) =>
  (r.parent_id === a && r.child_id === b) || (r.parent_id === b && r.child_id === a);

// Which end of an entry the relative is at, seen from an article.
const relativeEnd = (r: Family, from: string): "parent" | "child" =>
  r.parent_id === from ? "child" : "parent";

// The relative at the other end of an entry.
const relativeIn = (r: Family, from: string) => {
  const end = relativeEnd(r, from);
  return { id: r[`${end}_id`], name: r[`${end}_name`] };
};

// What the relative is, and what the article is, in a family entry.
const wordsOf = (r: Family, from: string) =>
  relativeEnd(r, from) === "parent"
    ? { theirs: r.relationship, mine: r.counterpart }
    : { theirs: r.counterpart, mine: r.relationship };

// Characters always have Relationships. Other link fields that aren't part of
// the article show only while there's something in them, so a link is never
// hidden. Nationality is an ordinary field in that you can delete it.
function shownFields(
  article: Article,
  family: Family[],
  removed: Family[]
): Field[] {
  const fields = fieldsOf(article).filter((f) => !f.removed);
  const always = (side: Side) =>
    side === "Nationality" ||
    side === "Connections";
  const used = (side: Side) =>
    entriesFor(family, article.id, side).length > 0 ||
    entriesFor(removed, article.id, side).length > 0;
  const shown = fields.filter((f) => {
    const side = sideOf(f);
    return !side || always(side) || !!f.value.trim() || used(side);
  });
  // Connections and Relationships share their links: they show as Connections.
  const skip: Side = "Relationships";
  for (const side of SIDES) {
    if (side === skip) continue;
    if (used(side) && !shown.some((f) => f.suggestion === side)) {
      shown.push({ key: side, name: side, value: "", suggestion: side });
    }
  }
  return shown;
}

// The drop-down's "Other..." choice (any value that isn't a word).
const OTHER = "\u0000other";

// The drop-down for what a relative is: "Alice, [child of] Bob". The article's
// own word follows it ("child" there makes this article "parent"). Other...
// asks for both words.
function Relationship({
  theirs,
  mine,
  name,
  here,
  label,
  onChange,
}: {
  theirs: string;
  mine: string;
  name: string; // the relative's
  here: string; // this article's
  label: string;
  onChange: (theirs: string, mine: string) => void;
}) {
  // Set while you're typing a relationship of your own.
  const [typing, setTyping] = useState<{ theirs: string; mine: string } | null>(null);
  const second = useRef<HTMLInputElement>(null);
  const first = useRef<HTMLInputElement>(null);

  if (typing !== null) {
    const ready = !!typing.theirs.trim() && !!typing.mine.trim();
    const save = () => {
      onChange(typing.theirs.trim(), typing.mine.trim());
      setTyping(null);
    };
    const keys = (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setTyping(null);
      }
      if (e.key !== "Enter") return;
      e.preventDefault();
      if (ready) save();
      else if (!typing.theirs.trim()) first.current?.focus();
      else second.current?.focus();
    };
    return (
      <span
        className="own-pair"
        title="Enter to save, Esc to cancel"
        onBlur={(e) => {
          // Leaving both boxes saves, once both have a word.
          if (!e.currentTarget.contains(e.relatedTarget as Node) && ready) save();
        }}
      >
        <span>
          <input
            ref={first}
            className="own"
            aria-label={`What ${name} is`}
            placeholder="type a word"
            autoFocus
            maxLength={40}
            value={typing.theirs}
            onChange={(e) => setTyping({ ...typing, theirs: e.target.value })}
            onKeyDown={keys}
          />{" "}
          of {here}
        </span>
        <span>
          {here},{" "}
          <input
            ref={second}
            className="own"
            aria-label={`What ${here} is`}
            placeholder="type a word"
            maxLength={40}
            value={typing.mine}
            onChange={(e) => setTyping({ ...typing, mine: e.target.value })}
            onKeyDown={keys}
          />{" "}
          of {name}
        </span>
      </span>
    );
  }
  // Grouped, as in Bloodlines.
  const group = (heading: string, list: string[]) => (
    <optgroup label={heading}>
      {list.map((o) => (
        <option key={o} value={o}>
          {o} of
        </option>
      ))}
    </optgroup>
  );
  return (
    <span className="relation">
      <select
        aria-label={label}
        title={RELATION_WORDS.includes(theirs) || !theirs ? undefined : `${here}: ${mine} of ${name}`}
        value={theirs}
        onChange={(e) => {
          const word = e.target.value;
          if (word === theirs) return;
          // Empty: just linked, no relationship (Connections start so).
          if (!word) onChange("", "");
          else if (RELATION_WORDS.includes(word)) onChange(word, counterpartOf(word)!);
          else setTyping({ theirs: "", mine: "" });
        }}
      >
        <option value="">linked to</option>
        {group("Parents", ANCESTORS)}
        {group("Children", DESCENDANTS)}
        {group("Siblings", SIBLINGS)}
        {group("Partners", PARTNERS)}
        {theirs && !RELATION_WORDS.includes(theirs) && <option value={theirs}>{theirs} of</option>}
        <option value={OTHER}>Other...</option>
      </select>{" "}
      {here}
    </span>
  );
}

// Every name that might mean an article is already someone's: the usual ones,
// plus First name and Family name, as the heading may add to those.
function sameAs(a: Article, name: string) {
  const fields = fieldsOf(a);
  const part = (wanted: string) =>
    fields.find((f) => f.suggestion === wanted)?.value.trim() ?? "";
  const plain = [part("First name"), part("Family name")]
    .filter(Boolean)
    .join(" ");
  return [...namesOf(a), plain].some((n) => sameName(n, name.trim()));
}

// The button beside a link that is only a name.
function CreateArticle({
  article,
  side,
  entry,
  articles,
  family,
  onCreate,
  onLink,
  showAsModal,
}: {
  article: Article;
  side: Side;
  entry: Family;
  articles: Article[]; // everything in this Project
  family: Family[];
  onCreate: (entry: Family) => void;
  onLink: (entry: Family, id: string) => void;
  showAsModal: (box: HTMLDialogElement | null) => void;
}) {
  // Set while asking about an article it might duplicate.
  const [asking, setAsking] = useState(false);

  const { name } = relativeIn(entry, article.id);
  const { type } = LINK_FIELDS[side];
  const entries = entriesFor(family, article.id, side);
  const taken = new Set(entries.map((r) => relativeIn(r, article.id).id));
  // Articles that could already be this person.
  const matches = articles.filter(
    (a) =>
      a.id !== article.id &&
      (type === null || a.type === type || a.type === null) &&
      sameAs(a, name)
  );

  function create() {
    setAsking(false);
    onCreate(entry);
  }

  return (
    <>
      <button
        className="make"
        aria-label={`Create article for ${name}`}
        title="Make an article for this name"
        onClick={() => (matches.length ? setAsking(true) : create())}
      >
        Create article
      </button>
      {asking && (
        <dialog ref={showAsModal} onClose={() => setAsking(false)}>
          <p>
            There is already an article called <strong>{name}</strong>.
          </p>
          {matches.map((a) => {
            const title = a.title || "Untitled";
            return (
              <p key={a.id}>
                {a.deleted_at ? (
                  `${title} is in the Trash.`
                ) : taken.has(a.id) ? (
                  `${title} is already listed here.`
                ) : (
                  <button
                    onClick={() => {
                      setAsking(false);
                      onLink(entry, a.id);
                    }}
                  >
                    Link to {title}
                  </button>
                )}
              </p>
            );
          })}
          <div className="choices">
            <button onClick={() => setAsking(false)}>Cancel</button>
            <button onClick={create}>Create a new one</button>
          </div>
        </dialog>
      )}
    </>
  );
}

// What goes in a link field, such as Relationships or Nationality.
// Connections sorted by their word: menu order first, your own words A to Z,
// then plain links ("linked to") last. Each type keeps the order links were added.
function sortByType(entries: Family[], from: string) {
  const wordOf = (r: Family) => newWord(wordsOf(r, from).theirs.trim());
  const rank = (w: string) =>
    !w ? Infinity : RELATION_WORDS.includes(w) ? RELATION_WORDS.indexOf(w) : RELATION_WORDS.length;
  return entries
    .map((r, i) => ({ r, i, w: wordOf(r) }))
    .sort((x, y) => rank(x.w) - rank(y.w) || x.w.localeCompare(y.w) || x.i - y.i)
    .map((x) => x.r);
}

function Relatives({
  article,
  side,
  articles,
  family,
  removed,
  readOnly,
  onAdd,
  onRelationship,
  onRemove,
  onUndo,
  onJump,
  onCreate,
  onLink,
  showAsModal,
  onNew,
  onLabel,
}: {
  article: Article;
  side: Side;
  articles: Article[]; // everything in this Project
  family: Family[];
  removed: Family[]; // removed since you opened this article, newest last
  readOnly: boolean;
  onAdd: (id: string | null, name: string) => void;
  onRelationship: (entry: Family, theirs: string, mine: string) => void;
  onRemove: (entry: Family) => void;
  onUndo: (entry: Family) => void;
  onJump: (id: string) => void;
  onCreate: (entry: Family) => void;
  onLink: (entry: Family, id: string) => void;
  showAsModal: (box: HTMLDialogElement | null) => void;
  onNew?: (name: string) => void; // makes an article of that name and links it
  onLabel?: (entry: Family, text: string) => void; // "" shows the title
}) {
  const [query, setQuery] = useState("");
  // The entry whose shown text is being changed.
  const [relabelling, setRelabelling] = useState<string | null>(null);
  // Which choice Enter would pick.
  const [choice, setChoice] = useState(0);
  const box = useRef<HTMLInputElement>(null);

  const { kind, type, noun } = LINK_FIELDS[side];
  const entries = entriesFor(family, article.id, side);
  const taken = new Set(entries.map((r) => relativeIn(r, article.id).id));
  const gone = entriesFor(removed, article.id, side);
  const last = gone[gone.length - 1];

  // The article's own title, or the name of a name-only entry.
  const realTitleOf = (r: Family) => {
    const { id, name } = relativeIn(r, article.id);
    if (!id) return name;
    return articles.find((a) => a.id === id)?.title || "Untitled";
  };
  // What the entry shows: its own text if it has one.
  const titleOf = (r: Family) =>
    (relativeIn(r, article.id).id && labelIn(r, article.id)) || realTitleOf(r);

  const typed = query.trim();
  const wanted = typed.toLowerCase();
  const isExact = (a: Article) =>
    namesOf(a).some((n) => n.trim().toLowerCase() === wanted);
  // Only the right type, and Unsorted articles, can be picked.
  const matches = typed
    ? articles
        .filter(
          (a) =>
            !a.deleted_at &&
            a.id !== article.id &&
            !taken.has(a.id) &&
            (type === null || a.type === type || a.type === null) &&
            namesOf(a).some((n) => n.trim().toLowerCase().includes(wanted))
        )
        // Exact names first, so Enter picks the one you typed.
        .sort((x, y) => Number(isExact(y)) - Number(isExact(x)))
        .slice(0, 8)
    : [];
  const choices = matches.map((a) => ({
    key: a.id,
    label: a.title || "Untitled",
    hint: "",
    pick: () => onAdd(a.id, ""),
  }));
  // Connections: with no article of that name, offer to make one.
  if (typed && onNew && !matches.some(isExact)) {
    choices.push({
      key: "new",
      label: `Create article "${typed}"`,
      hint: "",
      pick: () => onNew(typed),
    });
  }
  if (typed) {
    choices.push({
      key: "name",
      label: `Add "${typed}" as a name only`,
      hint: "",
      pick: () => onAdd(null, typed),
    });
  }
  const current = Math.min(choice, choices.length - 1);

  function pick(i: number) {
    choices[i].pick();
    setQuery("");
    setChoice(0);
    box.current?.focus();
  }

  function entryRow(r: Family) {
            const { id } = relativeIn(r, article.id);
            const other = articles.find((a) => a.id === id);
            const name = titleOf(r);
            const canRelabel = !readOnly && !!onLabel && !!other && !other.deleted_at;
            return (
              <li key={r.id}>
                {canRelabel && relabelling === r.id ? (
                  <LinkTextBox
                    title={realTitleOf(r)}
                    shown={labelIn(r, article.id)}
                    onDone={(text) => {
                      setRelabelling(null);
                      if (text !== null && text !== labelIn(r, article.id)) onLabel!(r, text);
                    }}
                  />
                ) : !readOnly && other && !other.deleted_at ? (
                  <button
                    className="jump"
                    data-article={other.id}
                    onClick={() => onJump(other.id)}
                  >
                    {name}
                  </button>
                ) : (
                  <span>
                    {name}
                    {other?.deleted_at && " (in Trash)"}
                  </span>
                )}
                {canRelabel && relabelling !== r.id && (
                  <RelabelButton title={realTitleOf(r)} onClick={() => setRelabelling(r.id)} />
                )}
                {kind === "family" && <span className="comma">,</span>}
                {!readOnly && !id && (
                  <CreateArticle
                    article={article}
                    side={side}
                    entry={r}
                    articles={articles}
                    family={family}
                    onCreate={onCreate}
                    onLink={onLink}
                    showAsModal={showAsModal}
                  />
                )}
                {kind === "family" &&
                  (readOnly ? (
                    <small>
                      {wordsOf(r, article.id).theirs
                        ? `${wordsOf(r, article.id).theirs} of`
                        : "linked to"}{" "}
                      {article.title || "Untitled"}
                    </small>
                  ) : (
                    <Relationship
                      theirs={wordsOf(r, article.id).theirs}
                      mine={wordsOf(r, article.id).mine}
                      name={name}
                      here={article.title || "Untitled"}
                      label={`What ${name} is`}
                      onChange={(theirs, mine) => onRelationship(r, theirs, mine)}
                    />
                  ))}
                {!readOnly && (
                  <button
                    className="remove"
                    aria-label={`Remove ${noun} ${name}`}
                    title="Remove (any article stays)"
                    onClick={() => onRemove(r)}
                  >
                    {"\u00d7"}
                  </button>
                )}
              </li>
            );
  }

  return (
    <div className="family">
      {entries.length > 0 && (
        // Connections sit together by type (no headings).
        <ul>
          {(kind === "family" ? sortByType(entries, article.id) : entries).map(entryRow)}
        </ul>
      )}
      {!readOnly && (
        // Always present, so screen readers announce what appears in it.
        <div role="status">
          {last && (
            <p>
              Removed {noun} {titleOf(last)}.{" "}
              <button title="Undo (Ctrl+Z)" onClick={() => onUndo(last)}>Undo</button>
            </p>
          )}
        </div>
      )}
      {!readOnly && (
        <input
          ref={box}
          aria-label={`Add ${noun}`}
          placeholder="Add: type a name"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setChoice(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQuery("");
            if (!choices.length) return;
            if (e.key === "Enter") {
              e.preventDefault();
              pick(current);
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const by = e.key === "ArrowDown" ? 1 : -1;
              setChoice((current + by + choices.length) % choices.length);
            }
          }}
        />
      )}
      {choices.length > 0 && (
        <div className="choose">
          {choices.map((c, i) => (
            <button
              key={c.key}
              className={i === current ? "item selected" : "item"}
              data-article={c.key === "new" || c.key === "name" ? undefined : c.key}
              onClick={() => pick(i)}
            >
              {c.label} <small>{c.hint}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// How far apart two words are: the fewest letters added, removed or changed
// to turn one into the other. Stops counting past most.
function lettersApart(a: string, b: string, most: number) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

// The value of a field you made: free text, or one link to an article. While
// you type, articles whose names match (or nearly match) are offered; with no
// exact match, so is "Create article". Picking one turns the field into a link.
function LinkableValue({
  article,
  field,
  articles,
  readOnly,
  onText,
  onLink,
  onUnlink,
  onCreate,
  onJump,
  onShown,
}: {
  article: Article;
  field: Field;
  articles: Article[]; // everything in this Project
  readOnly: boolean;
  onText: (value: string) => void;
  onLink: (target: Article) => void;
  onUnlink: () => void;
  onCreate: (title: string) => void;
  onJump: (id: string) => void;
  onShown: (text: string) => void; // "" shows the title
}) {
  const [typing, setTyping] = useState(false);
  const [relabelling, setRelabelling] = useState(false);
  // Which offer Enter would pick; -1 means none (Enter types a new line).
  const [choice, setChoice] = useState(-1);
  const linked = field.link ? articles.find((a) => a.id === field.link) : undefined;
  if (linked) {
    const title = linked.title || "Untitled";
    const shown = field.shown || title;
    const canRelabel = !readOnly && !linked.deleted_at;
    return (
      <div className="field-link">
        {canRelabel && relabelling ? (
          <LinkTextBox
            title={title}
            shown={field.shown ?? ""}
            onDone={(text) => {
              setRelabelling(false);
              if (text !== null && text !== (field.shown ?? "")) onShown(text);
            }}
          />
        ) : !readOnly && !linked.deleted_at ? (
          <button className="jump" data-article={linked.id} onClick={() => onJump(linked.id)}>
            {shown}
          </button>
        ) : (
          <span>
            {shown}
            {linked.deleted_at && " (in Trash)"}
          </span>
        )}
        {canRelabel && !relabelling && (
          <RelabelButton title={title} onClick={() => setRelabelling(true)} />
        )}
        {!readOnly && (
          <button
            className="remove"
            aria-label={`Remove the link to ${title}`}
            title="Remove the link (the article stays)"
            onClick={onUnlink}
          >
            {"\u00d7"}
          </button>
        )}
      </div>
    );
  }
  const typed = field.value.trim();
  const wanted = typed.toLowerCase();
  const names = (a: Article) => namesOf(a).map((n) => n.trim().toLowerCase()).filter(Boolean);
  const isExact = (a: Article) => names(a).includes(wanted);
  const most = wanted.length >= 7 ? 2 : wanted.length >= 4 ? 1 : 0;
  const isClose = (a: Article) =>
    names(a).some((n) => n.includes(wanted) || (most > 0 && lettersApart(n, wanted, most) <= most));
  const matches =
    typing && typed && !readOnly && !typed.includes("\n")
      ? articles
          .filter((a) => !a.deleted_at && a.id !== article.id && isClose(a))
          .sort((x, y) => Number(isExact(y)) - Number(isExact(x)))
          .slice(0, 6)
      : [];
  const offers = matches.map((a) => ({ key: a.id, label: a.title || "Untitled", pick: () => onLink(a) }));
  if (typing && typed && !readOnly && !typed.includes("\n") && !matches.some(isExact)) {
    offers.push({ key: "new", label: `Create article "${typed}"`, pick: () => onCreate(typed) });
  }
  const current = choice < offers.length ? choice : -1;
  return (
    <div className="field-linkable">
      <textarea
        aria-label={field.name}
        rows={1}
        placeholder="..."
        readOnly={readOnly}
        value={field.value}
        onFocus={() => setTyping(true)}
        // Late, so a click on an offer lands first.
        onBlur={() => setTimeout(() => setTyping(false), 150)}
        onChange={(e) => {
          onText(e.target.value);
          setChoice(-1);
        }}
        onKeyDown={(e) => {
          if (!offers.length) return;
          if (e.key === "Escape") {
            e.stopPropagation();
            setTyping(false);
          } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const by = e.key === "ArrowDown" ? 1 : -1;
            // Steps through the offers and back to none (just typing).
            const next = current + by;
            setChoice(next >= offers.length ? -1 : next < -1 ? offers.length - 1 : next);
          } else if (e.key === "Enter" && current >= 0) {
            e.preventDefault();
            offers[current].pick();
            setTyping(false);
          }
        }}
      />
      {offers.length > 0 && (
        <div className="choose">
          {offers.map((c, i) => (
            <button
              key={c.key}
              className={i === current ? "item selected" : "item"}
              data-article={c.key === "new" ? undefined : c.key}
              title={c.key === "new" ? "Make a new article with this name, and link to it" : "Link to this article"}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                c.pick();
                setTyping(false);
              }}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// A Family, Lineage or Dynasty box: type a name, or pick one already used.
// Nothing is saved until Enter, a pick, or leaving the box.
function GroupBox({
  label,
  value,
  options,
  hints,
  forgettable,
  readOnly,
  onCommit,
  onForget,
}: {
  label: string;
  value: string;
  options: string[];
  hints: Record<string, string>; // beside a choice, such as "the McCall Family's Lineage"
  forgettable: string[]; // names no Character uses, which can be deleted
  readOnly: boolean;
  onCommit: (value: string) => void;
  onForget: (name: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(-1);
  const wanted = draft.trim().toLowerCase();
  const shown = options.filter(
    (o) => !wanted || o.toLowerCase().includes(wanted) || o.trim() === draft.trim()
  );
  // A name typed in another case is the one already used.
  const spelled = (text: string) =>
    options.find((o) => o.toLowerCase() === text.trim().toLowerCase()) ?? text.trim();

  function commit(text: string) {
    setOpen(false);
    setChoice(-1);
    const next = spelled(text);
    setDraft(next);
    if (next !== value.trim()) onCommit(next);
  }

  return (
    <div className="group-box">
      <input
        aria-label={label}
        placeholder="..."
        readOnly={readOnly}
        value={draft}
        onFocus={() => !readOnly && setOpen(true)}
        onBlur={() => !readOnly && commit(draft)}
        onChange={(e) => {
          setDraft(e.target.value);
          setChoice(-1);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setDraft(value);
            setOpen(false);
          } else if (e.key === "Enter") {
            e.preventDefault();
            commit(choice >= 0 && shown[choice] ? shown[choice] : draft);
          } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && shown.length) {
            e.preventDefault();
            setOpen(true);
            const last = shown.length - 1;
            setChoice(
              e.key === "ArrowDown"
                ? choice >= last ? 0 : choice + 1
                : choice <= 0 ? last : choice - 1
            );
          }
        }}
      />
      {open && shown.length > 0 && (
        <div className="choose">
          {shown.map((o, i) => (
            <div key={o} className="group-choice">
              <button
                className={i === choice ? "item selected" : "item"}
                // Before the box loses focus, so the pick isn't lost.
                onMouseDown={(e) => {
                  e.preventDefault();
                  commit(o);
                }}
              >
                {o} {hints[o] && <small>{hints[o]}</small>}
              </button>
              {forgettable.includes(o) && (
                <button
                  className="remove"
                  aria-label={`Delete ${o} from the list`}
                  title="Delete this name"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setChoice(-1);
                    onForget(o);
                  }}
                >
                  {"\u00d7"}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// A change to Family, Lineage or Dynasty that puts a Character in a group
// whose other members are in a different bigger group, e.g. a McCall in the
// German Lineage when the McCalls are Irish.
type GroupClash = {
  article: Article;
  change: Partial<Record<Group, string>>;
  small: Group; // "Family"
  big: Group; // "Lineage"
  name: string; // "McCall"
  wanted: string; // "German"
  already: string; // "Irish"
};

const sameGroup = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

// A Family, Lineage or Dynasty name, remembered even once no Character uses
// it, with the bigger group it was last in ("parent": a Family's Lineage, a
// Lineage's Dynasty; empty for none).
type GroupName = { id: string; project_id: string; level: string; name: string; parent: string };

// Where "Add to Bloodline" puts a Character: a Bloodline, or a new one by name.
export type BloodlineTarget = { id: string } | { name: string };
// How many relatives "Add family to Bloodline" would bring: those in the
// article's Family field, and everyone further out in the family tree.
type FamilyCount = { close: number; further: number };

// The Bloodlines Cards linked to an article, and (for a Character) the buttons
// that put it, or its family, on a Bloodline.
function ArticleCards({
  cards,
  bloodlines,
  readOnly,
  onOpen,
  canAdd,
  title,
  countFamily,
  onAdd,
  showAsModal,
}: {
  cards: CardRow[];
  bloodlines: BloodlineRow[];
  readOnly: boolean;
  onOpen: (card: CardRow) => void;
  canAdd: boolean;
  title: string;
  countFamily: (bloodline: string | null) => FamilyCount;
  onAdd: (target: BloodlineTarget, who: "one" | "close" | "tree") => void;
  showAsModal: (box: HTMLDialogElement | null) => void;
}) {
  // Which button's menu is open.
  const [menu, setMenu] = useState<"one" | "family" | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  // "Add family": asked first when the tree reaches further than the Family field.
  const [asking, setAsking] = useState<{ target: BloodlineTarget; count: FamilyCount } | null>(null);
  const [whole, setWhole] = useState(false);
  const menuBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => {
      if (!menuBox.current?.contains(e.target as Node)) {
        setMenu(null);
        setNaming(null);
      }
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setMenu(null);
      setNaming(null);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [menu]);
  if (!cards.length && !canAdd) return null;
  const on = new Set(cards.map((c) => c.bloodline_id));

  function choose(target: BloodlineTarget) {
    const kind = menu;
    setMenu(null);
    setNaming(null);
    if (kind === "one") return onAdd(target, "one");
    const count = countFamily("id" in target ? target.id : null);
    if (count.further > 0) {
      setWhole(false);
      setAsking({ target, count });
      return;
    }
    onAdd(target, "close");
  }

  const menuOf = (kind: "one" | "family") =>
    menu === kind && (
      <div className="bl-menu" role="menu">
        {bloodlines.map((b) => {
          const there = kind === "one" && on.has(b.id);
          return (
            <button
              key={b.id}
              role="menuitem"
              disabled={there}
              title={there ? "Already on this Bloodline" : undefined}
              onClick={() => choose({ id: b.id })}
            >
              {b.name || "Untitled Bloodline"}
              {there && <small> (already there)</small>}
            </button>
          );
        })}
        {naming === null ? (
          <button role="menuitem" onClick={() => setNaming("New Bloodline")}>
            New Bloodline...
          </button>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              choose({ name: naming.trim() || "New Bloodline" });
            }}
          >
            <input
              autoFocus
              aria-label="Name of the new Bloodline"
              value={naming}
              maxLength={80}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setNaming(e.target.value)}
            />
            <button type="submit">Create</button>
          </form>
        )}
      </div>
    );

  return (
    <section className="related" aria-label="Bloodlines">
      <h2>Bloodlines</h2>
      {canAdd && !readOnly && (
        <div className="bl-add" ref={menuBox}>
          <span>
            <button title="Add this person to a Bloodline" onClick={() => setMenu(menu === "one" ? null : "one")} aria-expanded={menu === "one"}>
              Add to Bloodline
            </button>
            {menuOf("one")}
          </span>
          <span>
            <button title="Add this person and their family to a Bloodline"
              onClick={() => setMenu(menu === "family" ? null : "family")}
              aria-expanded={menu === "family"}
            >
              Add family to Bloodline
            </button>
            {menuOf("family")}
          </span>
        </div>
      )}
      {asking && (
        <dialog ref={showAsModal} onClose={() => setAsking(null)}>
          <p>
            This adds <strong>{title || "Untitled"}</strong>
            {asking.count.close > 0 &&
              ` and ${asking.count.close} ${asking.count.close === 1 ? "relative" : "relatives"} from the Relationships field`}
            .
          </p>
          <label className="tick">
            <input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} />
            Also bring in their relatives, and theirs (the whole family tree)
          </label>
          {whole && (
            <p className="warning">
              That adds {asking.count.further} more {asking.count.further === 1 ? "Card" : "Cards"}, 
              {" "}{asking.count.close + asking.count.further + 1} in all.
            </p>
          )}
          <div className="choices">
            <button onClick={() => setAsking(null)}>Cancel</button>
            <button
              onClick={() => {
                const { target } = asking;
                setAsking(null);
                onAdd(target, whole ? "tree" : "close");
              }}
            >
              Add
            </button>
          </div>
        </dialog>
      )}
      <ul>
        {cards.map((c) => {
          const name =
            bloodlines.find((b) => b.id === c.bloodline_id)?.name ||
            "Untitled Bloodline";
          return (
            <li key={c.id}>
              {readOnly ? (
                <span>{name}</span>
              ) : (
                <button
                  className="jump"
                  title="Show this Card on its Bloodline"
                  onClick={() => onOpen(c)}
                >
                  {name}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// The Related list under an article's fields.
// The Events an article is linked to, in date order.
function ArticleEvents({
  events,
  timelines,
  calendar,
  readOnly,
  onOpen,
}: {
  events: EventRow[];
  timelines: TimelineRow[];
  calendar: Calendar | null;
  readOnly: boolean;
  onOpen: (event: EventRow) => void;
}) {
  if (!events.length) return null;
  const dated = events.map((e) => {
    const slot = calendar ? slotOf(calendar, e.starts) : null;
    const date = slot?.kind === "date" ? slot.date : null;
    return { e, date };
  });
  dated.sort((x, y) =>
    x.date && y.date && calendar
      ? compareDates(calendar, x.date, y.date)
      : x.date
        ? -1
        : y.date
          ? 1
          : 0
  );
  return (
    <section className="related" aria-label="Events">
      <h2>Events</h2>
      <ul>
        {dated.map(({ e, date }) => {
          const title = e.title || "Untitled Event";
          const timeline =
            timelines.find((t) => t.id === e.timeline_id)?.name ||
            "Untitled Timeline";
          return (
            <li key={e.id}>
              {readOnly ? (
                <span>{title}</span>
              ) : (
                <button
                  className="jump"
                  title="Open this Event on its Timeline"
                  onClick={() => onOpen(e)}
                >
                  {title}
                </button>
              )}
              <small>
                {date && calendar ? shortDate(calendar, date) : "date not on this calendar"}
                {" \u00b7 "}
                {timeline}
              </small>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Related({
  article,
  articles,
  links,
  names,
  readOnly,
  onLink,
  onCreate,
  onUnlink,
  onRemoveName,
  onRestoreName,
  onJump,
  onLabel,
}: {
  article: Article;
  articles: Article[]; // everything in this Project
  links: Link[];
  names: NameLink[]; // this article's name-only entries
  readOnly: boolean;
  onLink: (id: string) => void;
  onCreate: (title: string) => void;
  onUnlink: (id: string) => void;
  onRemoveName: (entry: NameLink) => void;
  onRestoreName: (entry: NameLink) => void;
  onJump: (id: string) => void;
  onLabel: (id: string, text: string) => void; // "" shows the title
}) {
  const [query, setQuery] = useState("");
  // The linked article whose shown text is being changed.
  const [relabelling, setRelabelling] = useState<string | null>(null);
  // The text each linked article shows here, if not its title.
  const labels = new Map(
    links.flatMap((l) =>
      l.a === article.id || l.b === article.id
        ? [[l.a === article.id ? l.b : l.a, linkLabel(l, article.id)] as const]
        : []
    )
  );
  // Which choice Enter would pick.
  const [choice, setChoice] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  // Entries removed since you opened this article, newest last. An article's
  // link is remembered by its ID, a name-only entry as it was.
  const [removed, setRemoved] = useState<(string | NameLink)[]>([]);

  const ids = new Set(
    links.flatMap((l) =>
      l.a === article.id ? [l.b] : l.b === article.id ? [l.a] : []
    )
  );
  // Articles in the Trash drop out of the list until they're restored.
  const linked = articles
    .filter((a) => ids.has(a.id) && (readOnly || !a.deleted_at))
    .sort((x, y) => x.title.localeCompare(y.title));

  // The newest removal that hasn't been linked again some other way.
  const undoable = removed.filter((r) => typeof r !== "string" || !ids.has(r));
  const newest = undoable[undoable.length - 1];
  const last =
    typeof newest === "string"
      ? articles.find((a) => a.id === newest)
      : newest;
  const lastName =
    last && ("name" in last ? last.name : last.title || "Untitled");

  function unlink(id: string) {
    onUnlink(id);
    setRemoved([...undoable.filter((other) => other !== id), id]);
  }

  function removeName(entry: NameLink) {
    onRemoveName(entry);
    setRemoved([...undoable, entry]);
  }

  function undo() {
    if (typeof newest === "string") onLink(newest);
    else onRestoreName(newest);
    setRemoved(undoable.slice(0, -1));
  }

  const typed = query.trim();
  const wanted = typed.toLowerCase();
  const isExact = (a: Article) =>
    namesOf(a).some((n) => n.trim().toLowerCase() === wanted);
  const matches = typed
    ? articles
        .filter(
          (a) =>
            !a.deleted_at &&
            a.id !== article.id &&
            !ids.has(a.id) &&
            namesOf(a).some((n) => n.trim().toLowerCase().includes(wanted))
        )
        // Exact names first, so Enter picks the one you typed.
        .sort((x, y) => Number(isExact(y)) - Number(isExact(x)))
        .slice(0, 8)
    : [];
  const exact = typed ? articles.filter(isExact) : [];
  // Only offered when no article outside the Trash already has that name.
  const canCreate = !!typed && exact.every((a) => a.deleted_at);

  const choices = matches.map((a) => ({
    key: a.id,
    label: a.title || "Untitled",
    hint: "",
    pick: () => onLink(a.id),
  }));
  if (canCreate) {
    choices.push({
      key: "new",
      label: `Create "${typed}" and link`,
      hint: exact.length ? "One by that name is in the Trash" : "",
      pick: () => onCreate(typed),
    });
  }
  const current = Math.min(choice, choices.length - 1);

  function pick(i: number) {
    choices[i].pick();
    setQuery("");
    setChoice(0);
    box.current?.focus();
  }

  return (
    <section className="related" aria-label="Related">
      <h2>Related</h2>
      {linked.length + names.length > 0 && (
        <ul>
          {linked.map((a) => (
            <li key={a.id}>
              {readOnly ? (
                <span>
                  {labels.get(a.id) || a.title || "Untitled"}
                  {a.deleted_at && " (in Trash)"}
                </span>
              ) : (
                <>
                  {relabelling === a.id ? (
                    <LinkTextBox
                      title={a.title || "Untitled"}
                      shown={labels.get(a.id) ?? ""}
                      onDone={(text) => {
                        setRelabelling(null);
                        if (text !== null && text !== (labels.get(a.id) ?? "")) onLabel(a.id, text);
                      }}
                    />
                  ) : (
                    <>
                      <button
                        className="jump"
                        data-article={a.id}
                        onClick={() => onJump(a.id)}
                      >
                        {labels.get(a.id) || a.title || "Untitled"}
                      </button>
                      <RelabelButton title={a.title || "Untitled"} onClick={() => setRelabelling(a.id)} />
                    </>
                  )}
                  <button
                    className="remove"
                    aria-label={`Remove link to ${a.title || "Untitled"}`}
                    title="Remove link (the article stays)"
                    onClick={() => unlink(a.id)}
                  >
                    {"\u00d7"}
                  </button>
                </>
              )}
            </li>
          ))}
          {names.map((n) => (
            <li key={n.id}>
              <span>{n.name}</span>
              <small>name only</small>
              {!readOnly && (
                <button
                  className="remove"
                  aria-label={`Remove name ${n.name}`}
                  title="Remove name"
                  onClick={() => removeName(n)}
                >
                  {"\u00d7"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        // Always present, so screen readers announce what appears in it.
        <div role="status">
          {last && (
            <p className="undo">
              Removed link to {lastName}.{" "}
              <button title="Undo (Ctrl+Z)" onClick={undo}>Undo</button>
            </p>
          )}
        </div>
      )}
      {!readOnly && (
        <input
          ref={box}
          aria-label="Add link"
          placeholder="Add link: type a name"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setChoice(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQuery("");
            if (!choices.length) return;
            if (e.key === "Enter") {
              e.preventDefault();
              pick(current);
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const by = e.key === "ArrowDown" ? 1 : -1;
              setChoice((current + by + choices.length) % choices.length);
            }
          }}
        />
      )}
      {choices.length > 0 && (
        <div className="choose">
          {choices.map((c, i) => (
            <button
              key={c.key}
              className={i === current ? "item selected" : "item"}
              data-article={c.key === "new" || c.key === "name" ? undefined : c.key}
              onClick={() => pick(i)}
            >
              {c.label} <small>{c.hint}</small>
            </button>
          ))}
        </div>
      )}
      {typed && !choices.length && (
        <p>
          <small>
            {exact.some((a) => a.id === article.id)
              ? "That's this article."
              : "Already linked."}
          </small>
        </p>
      )}
    </section>
  );
}

type Project = { id: string; name: string };

// A picture copied into a Project. It's stored once, however many articles use it.
type Picture = {
  id: string;
  project_id: string;
  file: string;
  name: string;
  caption: string; // these two are general, for the Gallery
  tags: string;
  deleted_at: string | null; // set while it's in the Trash
  // The id of the Gallery category it's in; none means Uncategorised.
  category?: string | null;
};

// A picture's place in one article.
type ArticleImage = {
  id: string;
  article_id: string;
  image_id: string;
  is_main: number; // 1 for the article's main image, otherwise 0
  caption: string; // these two are for this article only
  tags: string; // separated by commas, as typed
};

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
};

// Shows a stored picture. Its size comes from the stylesheet.
// An image on its way into a Project. "store" copies it in and gives back the
// stored file's name.
type Incoming = {
  name: string;
  store: (project: string, id: string) => Promise<string>;
};

// A file on disk: one you chose or dropped.
const fromPath = (path: string): Incoming => ({
  name: path.split(/[\\/]/).pop()!,
  store: (project, id) =>
    invoke<string>("import_image", { project, path, id }),
});

// Something pasted, which arrives as contents rather than a place on disk.
const fromClipboard = (file: File): Incoming => ({
  // Screenshots and copied pictures all arrive called "image.png".
  name:
    !file.name || /^image\.\w+$/i.test(file.name)
      ? `Pasted image ${new Date().toLocaleString("sv-SE").replace(/:/g, "-")}`
      : file.name,
  store: async (project, id) =>
    invoke<string>("paste_image", new Uint8Array(await file.arrayBuffer()), {
      headers: { project, id },
    }),
});

function Photo({ picture }: { picture: Picture }) {
  const [url, setUrl] = useState("");
  const [missing, setMissing] = useState(false);
  const { project_id, file } = picture;

  useEffect(() => {
    let wanted = true;
    let made = "";
    setMissing(false);
    invoke<ArrayBuffer>("read_image", { project: project_id, file })
      .then((bytes) => {
        if (!wanted) return;
        const type = IMAGE_TYPES[file.split(".").pop() ?? ""];
        made = URL.createObjectURL(new Blob([bytes], { type }));
        setUrl(made);
      })
      .catch(() => {
        if (wanted) setMissing(true);
      });
    return () => {
      wanted = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [project_id, file]);

  if (missing) {
    return <span className="missing">Can't find {picture.name}</span>;
  }
  return url ? <img src={url} alt={picture.name} title={picture.name} /> : null;
}

// A Project's Writer's Desk text, kept as Tiptap's JSON.
type Desk = { project_id: string; content: string };
// A Project's Scratchpad: its Notes, as JSON.
type Pad = { project_id: string; notes: string };
const EMPTY_WORDS: string[] = [];
// Each Project's spelling word list: a JSON list of words.
type WordList = { project_id: string; words: string };

function readWords(saved: string): string[] {
  try {
    const list = JSON.parse(saved);
    return Array.isArray(list) ? list.filter((w) => typeof w === "string") : [];
  } catch {
    return [];
  }
}

function readNotes(json: string): Note[] {
  try {
    const list = JSON.parse(json);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

// Where you last were on a Project's Writer's Desk: the selection, and how far
// the page was scrolled.
type DeskPlace = { anchor: number; head: number; scroll: number };

// What you last had open in a Project's Worldbuilding side: an article, and
// whether the Gallery was showing.
type ViewPlace = {
  article: string | null;
  gallery: boolean;
  // On the Calendars page, and which calendar.
  calendars?: boolean;
  calendar?: string | null;
  // On the Timelines page, and which Timeline.
  timelines?: boolean;
  timeline?: string | null;
  // On the Bloodlines page, and which Bloodline.
  bloodlines?: boolean;
  bloodline?: string | null;
  // On the Maps page, and which map.
  maps?: boolean;
  map?: string | null;
};

// The manuscript standard, for the page count at the bottom of the Desk.
const WORDS_PER_PAGE = 250;

function countWords(text: string) {
  return text.split(/\s+/).filter(Boolean).length;
}

// Words in saved Desk text (Tiptap's JSON), counted the same way as on the
// page: every block and break counts as a space between words.
function countSavedWords(content: string | undefined) {
  if (!content) return 0;
  type Saved = { type?: string; text?: string; content?: Saved[] };
  const text = (node: Saved): string =>
    node.type === "text"
      ? node.text ?? ""
      : node.content
        ? ` ${node.content.map(text).join("")} `
        : " ";
  try {
    return countWords(text(JSON.parse(content)));
  } catch {
    return 0;
  }
}

// Ctrl+F on the Writer's Desk. Matches are highlighted, and the one you're on
// is the one selected in the text.
type FindOptions = { query: string; matchCase: boolean; wholeWords: boolean };
type Match = { from: number; to: number };
type FindState = FindOptions & {
  matches: Match[];
  decorations: DecorationSet;
};
const findKey = new PluginKey<FindState>("find");

// Every match, one paragraph at a time. A match can't run between paragraphs.
function findMatches(doc: PMNode, options: FindOptions): Match[] {
  if (!options.query) return [];
  const escaped = options.query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const letter = "[\\p{L}\\p{N}_]";
  const source = options.wholeWords
    ? `(?<!${letter})${escaped}(?!${letter})`
    : escaped;
  const pattern = new RegExp(source, options.matchCase ? "gu" : "giu");
  const matches: Match[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // The paragraph's text, and where each run of it starts in the document.
    let text = "";
    const runs: { at: number; pos: number }[] = [];
    node.forEach((child, offset) => {
      runs.push({ at: text.length, pos: pos + 1 + offset });
      text += child.isText ? child.text : "\n";
    });
    const place = (index: number) => {
      let run = runs[0];
      for (const r of runs) {
        if (r.at > index) break;
        run = r;
      }
      return run.pos + index - run.at;
    };
    for (const found of text.matchAll(pattern)) {
      if (!found[0]) continue;
      const from = place(found.index ?? 0);
      matches.push({ from, to: from + found[0].length });
    }
    return false;
  });
  return matches;
}

function isOn(match: Match, state: EditorState) {
  const { from, to } = state.selection;
  return match.from === from && match.to === to;
}

const Find = Extension.create({
  name: "find",
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findKey,
        state: {
          init: () => ({
            query: "",
            matchCase: false,
            wholeWords: false,
            matches: [],
            decorations: DecorationSet.empty,
          }),
          apply(tr, old, _, state) {
            const options: FindOptions | undefined = tr.getMeta(findKey);
            if (!options && !tr.docChanged && !tr.selectionSet) return old;
            if (!options && !old.query) return old;
            const o = options ?? old;
            const matches =
              options || tr.docChanged ? findMatches(state.doc, o) : old.matches;
            return {
              query: o.query,
              matchCase: o.matchCase,
              wholeWords: o.wholeWords,
              matches,
              decorations: DecorationSet.create(
                state.doc,
                matches.map((m) =>
                  Decoration.inline(m.from, m.to, {
                    class: isOn(m, state) ? "find-match find-current" : "find-match",
                  })
                )
              ),
            };
          },
        },
        props: {
          decorations: (state) => findKey.getState(state)?.decorations,
        },
      }),
    ];
  },
});

// Every paragraph and heading on the Desk has a hidden ID, so things (Notes,
// later) can be attached to it. Nothing on screen changes.
const ID_TYPES = ["paragraph", "heading"];
const paraIdKey = new PluginKey("paraIds");

function newParaId(taken: Set<string>) {
  const letters = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  do {
    const bytes = crypto.getRandomValues(new Uint8Array(10));
    id = Array.from(bytes, (b) => letters[b % letters.length]).join("");
  } while (taken.has(id));
  taken.add(id);
  return id;
}

// IDs in use.
function takenIds(doc: PMNode) {
  const taken = new Set<string>();
  doc.descendants((node) => {
    if (node.attrs.pid && node.content.size) taken.add(node.attrs.pid);
    return !node.isTextblock;
  });
  return taken;
}

// Gives an ID to every paragraph with words in it, and makes sure no two
// share one. Empty lines have none: an ID is given when you type in one, and
// taken away when its last word goes. When a paragraph is split, the top half
// keeps the ID. Returns null if all is in order.
function fillParaIds(state: EditorState) {
  const seen = new Map<string, number[]>();
  const needing: number[] = [];
  const clearing: number[] = [];
  state.doc.descendants((node, pos) => {
    if (!ID_TYPES.includes(node.type.name)) return !node.isTextblock;
    const id: string | null = node.attrs.pid;
    if (node.content.size === 0) {
      if (id) clearing.push(pos);
    } else if (!id) needing.push(pos);
    else {
      const list = seen.get(id) ?? [];
      list.push(pos);
      seen.set(id, list);
    }
    return false;
  });
  for (const list of seen.values()) needing.push(...list.slice(1));
  if (!needing.length && !clearing.length) return null;
  const taken = new Set(seen.keys());
  const tr = state.tr;
  for (const pos of clearing) tr.setNodeAttribute(pos, "pid", null);
  for (const pos of needing) tr.setNodeAttribute(pos, "pid", newParaId(taken));
  return tr;
}

// Copies of a paragraph get new IDs. A paragraph that was cut and pasted
// keeps its own, since it has only moved.
function clearTakenIds(fragment: Fragment, taken: Set<string>): PMNode[] {
  const nodes: PMNode[] = [];
  fragment.forEach((node) => {
    if (node.isText) {
      nodes.push(node);
      return;
    }
    const attrs =
      node.attrs.pid && taken.has(node.attrs.pid)
        ? { ...node.attrs, pid: null }
        : node.attrs;
    nodes.push(
      node.type.create(attrs, clearTakenIds(node.content, taken), node.marks)
    );
  });
  return nodes;
}

// What happened to paragraphs that have Notes attached (or had, before a
// join, erase or cut): the App moves the Notes to match.
type ParaEvent =
  // Joined to the paragraph above or below: its words are now in "to".
  | { kind: "moved"; from: string; to: string }
  // Its words are gone. "cut" if they were cut (or dragged) to go elsewhere.
  | { kind: "erased"; pid: string; cut: boolean }
  // It's back (Ctrl+Z on the Desk, or pasting what was cut).
  | { kind: "back"; pid: string };
const paraWatch = { pids: new Set<string>(), events: [] as ParaEvent[] };
// Notes deleted along with their paragraph, for each Project: Ctrl+Z on the
// Desk brings them back with it. Forgotten when WW closes.
const erasedNotes = new Map<string, Note[]>();

function findParaEvents(transactions: readonly Transaction[], oldDoc: PMNode, newDoc: PMNode) {
  const had = takenIds(oldDoc);
  const has = takenIds(newDoc);
  const mapping = new Mapping();
  for (const tr of transactions) mapping.appendMapping(tr.mapping);
  const cut = transactions.some((tr) => {
    const how = tr.getMeta("uiEvent");
    return how === "cut" || how === "drop";
  });
  for (const pid of paraWatch.pids) {
    if (!had.has(pid) && has.has(pid)) {
      paraWatch.events.push({ kind: "back", pid });
      continue;
    }
    if (!had.has(pid) || has.has(pid)) continue;
    let at = -1;
    let size = 0;
    oldDoc.descendants((node, pos) => {
      if (at >= 0) return false;
      if (node.attrs.pid === pid && node.content.size) {
        at = pos;
        size = node.content.size;
        return false;
      }
      return !node.isTextblock;
    });
    if (at < 0) continue;
    // Where its words went, if any are left.
    const start = mapping.map(at + 1, 1);
    const end = mapping.map(at + 1 + size, -1);
    const block = end > start ? newDoc.resolve(start).parent : null;
    const into: string | null = block?.isTextblock ? block.attrs.pid : null;
    if (into) paraWatch.events.push({ kind: "moved", from: pid, to: into });
    else paraWatch.events.push({ kind: "erased", pid, cut });
  }
}

const ParagraphIds = Extension.create({
  name: "paragraphIds",
  addGlobalAttributes() {
    return [
      {
        types: ID_TYPES,
        attributes: {
          pid: {
            default: null,
            parseHTML: (element) => element.getAttribute("data-pid"),
            renderHTML: (attributes) =>
              attributes.pid ? { "data-pid": attributes.pid } : {},
          },
        },
      },
    ];
  },
  // Text written before IDs existed gets them when its page first opens. An
  // empty page waits until you type, so opening it isn't counted as a change.
  onCreate() {
    const { state, view } = this.editor;
    if (!state.doc.textContent) return;
    const tr = fillParaIds(state);
    if (tr) view.dispatch(tr.setMeta("addToHistory", false));
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: paraIdKey,
        appendTransaction: (transactions, oldState, state) => {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          const fill = fillParaIds(state);
          // Notes on paragraphs that joined, went or came back.
          if (paraWatch.pids.size) {
            findParaEvents(
              fill ? [...transactions, fill] : transactions,
              oldState.doc,
              fill ? fill.doc : state.doc
            );
          }
          return fill;
        },
        props: {
          // Selecting all of one paragraph's words copies the paragraph too,
          // so cutting and pasting it onto an empty line moves it whole.
          transformCopied: (slice, view) => {
            const { $from, $to } = view.state.selection;
            const block = $from.parent;
            const whole =
              slice.openStart === 0 &&
              slice.openEnd === 0 &&
              $from.sameParent($to) &&
              ID_TYPES.includes(block.type.name) &&
              $from.parentOffset === 0 &&
              $to.parentOffset === block.content.size &&
              block.content.size > 0;
            if (!whole) return slice;
            const content = view.state.schema.topNodeType.create(null, [
              block.copy(slice.content),
            ]).content;
            const Kind = slice.constructor as typeof Slice;
            return new Kind(content, 1, 1);
          },
          transformPasted: (slice, view) => {
            const nodes = clearTakenIds(slice.content, takenIds(view.state.doc));
            const content = view.state.schema.topNodeType.create(null, nodes).content;
            const Kind = slice.constructor as typeof Slice;
            return new Kind(content, slice.openStart, slice.openEnd);
          },
          // Cut paragraphs pasted onto an empty line take that line's place,
          // so they keep their own IDs rather than the line's.
          handlePaste: (view, _, slice) => {
            const { selection } = view.state;
            const { $from } = selection;
            const nodes: PMNode[] = [];
            slice.content.forEach((n) => nodes.push(n));
            const moved =
              selection.empty &&
              $from.parent.type.name === "paragraph" &&
              $from.parent.content.size === 0 &&
              slice.openStart <= 1 &&
              slice.openEnd <= 1 &&
              nodes.length > 0 &&
              nodes.every((n) => n.isTextblock) &&
              !!nodes[0].attrs.pid;
            if (!moved) return false;
            const start = $from.before();
            const tr = view.state.tr.replaceWith(start, $from.after(), slice.content);
            const end = start + slice.content.size;
            tr.setSelection(TextSelection.near(tr.doc.resolve(end), -1));
            view.dispatch(tr.setMeta("uiEvent", "paste").scrollIntoView());
            return true;
          },
        },
      }),
    ];
  },
});

// Bookmarks on the Desk: a name for each bookmarked paragraph's hidden ID,
// kept with the text. They follow a paragraph that's cut and pasted, and
// Ctrl+Z undoes them like typing.
type Bookmarks = Record<string, string>;

function bookmarksOf(doc: PMNode): Bookmarks {
  return doc.attrs.bookmarks ?? {};
}

// A bookmark on a range of text is a highlight (a mark) carrying the
// bookmark's ID; the name is kept with the others in "bookmarks". Place
// bookmarks use their paragraph's ID. Range IDs start with "bm-".
const isRangeId = (id: string) => id.startsWith("bm-");

const BookmarkRange = Mark.create({
  name: "bookmarkRange",
  // Typing at either edge doesn't stretch it; typing inside keeps it.
  inclusive: false,
  // Highlights may overlap.
  excludes: "",
  addAttributes() {
    return { id: { default: "" }, colour: { default: "" } };
  },
  parseHTML() {
    return [
      {
        tag: "span[data-bm]",
        getAttrs: (el) => ({
          id: (el as HTMLElement).getAttribute("data-bm") || "",
          colour: (el as HTMLElement).getAttribute("data-bm-colour") || "",
        }),
      },
    ];
  },
  // Pasted text keeps its bookmark only if the bookmark is no longer in the
  // text (the whole passage was cut and moved). A copy, or part of a passage,
  // arrives as plain text, so one bookmark never turns into two passages.
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          transformPasted(slice, view) {
            const here = new Set(rangeStarts(view.state.doc).keys());
            if (!here.size) return slice;
            const strip = (frag: Fragment): Fragment => {
              const out: PMNode[] = [];
              frag.forEach((node) => {
                if (node.isText) {
                  out.push(
                    node.mark(
                      node.marks.filter(
                        (m) => !(m.type.name === "bookmarkRange" && here.has(m.attrs.id))
                      )
                    )
                  );
                } else {
                  out.push(node.copy(strip(node.content)));
                }
              });
              return Fragment.fromArray(out);
            };
            return new Slice(strip(slice.content), slice.openStart, slice.openEnd);
          },
        },
      }),
    ];
  },
  renderHTML({ mark }) {
    const accent = ACCENTS.find((a) => a.name === mark.attrs.colour);
    const attrs: Record<string, string> = {
      class: "bm-range",
      "data-bm": mark.attrs.id,
    };
    if (accent) {
      attrs["data-bm-colour"] = accent.name;
      attrs.style = `--bm: light-dark(${accent.light}, ${accent.dark})`;
    }
    return ["span", attrs, 0];
  },
});

// Where each range bookmark starts, by ID.
function rangeStarts(doc: PMNode): Map<string, number> {
  const found = new Map<string, number>();
  doc.descendants((node, pos) => {
    if (!node.isText) return true;
    for (const m of node.marks) {
      if (m.type.name === "bookmarkRange" && !found.has(m.attrs.id)) {
        found.set(m.attrs.id, pos);
      }
    }
    return false;
  });
  return found;
}

// Every bookmark that still has its text: paragraph IDs and range IDs.
function liveBookmarkIds(doc: PMNode) {
  const live = takenIds(doc);
  for (const id of rangeStarts(doc).keys()) live.add(id);
  return live;
}

const DeskBookmarks = Extension.create({
  name: "bookmarks",
  addGlobalAttributes() {
    return [
      {
        types: ["doc"],
        attributes: { bookmarks: { default: {}, rendered: false } },
      },
    ];
  },
  // Bookmarks whose paragraph has gone are dropped when the page opens.
  onCreate() {
    const { state, view } = this.editor;
    const marks = bookmarksOf(state.doc);
    const live = liveBookmarkIds(state.doc);
    const kept = Object.fromEntries(
      Object.entries(marks).filter(([id]) => live.has(id))
    );
    if (Object.keys(kept).length === Object.keys(marks).length) return;
    view.dispatch(
      state.tr.setDocAttribute("bookmarks", kept).setMeta("addToHistory", false)
    );
  },
});

// The Outline list: headings and bookmarks, in the order they come.
type OutlineEntry = {
  pid: string;
  // The heading's or bookmark's own ID (a paragraph's for place bookmarks).
  id: string;
  kind: "heading" | "bookmark";
  // Headings are 1 to 3. A bookmark sits one below the heading it's under.
  level: number;
  text: string;
};

function outlineOf(doc: PMNode): OutlineEntry[] {
  const marks = bookmarksOf(doc);
  const list: OutlineEntry[] = [];
  const seenRanges = new Set<string>();
  let depth = 0;
  doc.descendants((node) => {
    if (!node.isTextblock) return true;
    const pid: string | null = node.attrs.pid;
    if (!pid) return false;
    if (node.type.name === "heading") {
      depth = node.attrs.level;
      list.push({ pid, id: pid, kind: "heading", level: depth, text: node.textContent });
    }
    if (marks[pid]) {
      list.push({ pid, id: pid, kind: "bookmark", level: depth + 1, text: marks[pid] });
    }
    node.forEach((child) => {
      for (const m of child.marks) {
        const id: string = m.attrs.id;
        if (m.type.name !== "bookmarkRange" || seenRanges.has(id)) continue;
        seenRanges.add(id);
        if (marks[id]) {
          list.push({ pid, id, kind: "bookmark", level: depth + 1, text: marks[id] });
        }
      }
    });
    return false;
  });
  return list;
}

// "Appears in": where an article's names turn up on the Desk. Whole words,
// matching capitals, grouped under the heading they fall below.
// "block" is where its paragraph starts, so the mentions in one snippet can be
// found together.
type Mention = { from: number; to: number; block: number; before: string; name: string; after: string };
type MentionGroup = { key: string; heading: string; list: Mention[] };

const escapeForPattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function mentionsOf(doc: PMNode, names: string[]): MentionGroup[] {
  const wanted = [...new Set(names.map((n) => n.trim()).filter(Boolean))]
    // Longest first, so "Aria Vale" wins over "Aria" where both fit.
    .sort((x, y) => y.length - x.length);
  if (!wanted.length) return [];
  // A leading "The" may be "the" in a sentence ("led by the Lantern Order").
  const asPattern = (name: string) =>
    /^the\s/i.test(name) ? "[Tt]he" + escapeForPattern(name.slice(3)) : escapeForPattern(name);
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}_])(?:${wanted.map(asPattern).join("|")})(?![\\p{L}\\p{N}_])`,
    "gu"
  );
  const groups: MentionGroup[] = [];
  let group: MentionGroup = { key: "start", heading: "Start of the Desk", list: [] };
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const text = node.textBetween(0, node.content.size, undefined, "\n");
    if (node.type.name === "heading") {
      if (group.list.length) groups.push(group);
      group = { key: `h${pos}`, heading: text.trim() || "Untitled heading", list: [] };
    }
    for (const m of text.matchAll(pattern)) {
      const at = m.index ?? 0;
      const end = at + m[0].length;
      // About eight words either side, cut at a word break.
      let before = text.slice(Math.max(0, at - 50), at).replace(/\n/g, " ");
      let after = text.slice(end, end + 50).replace(/\n/g, " ");
      if (at > 50) before = "…" + before.replace(/^\S*\s/, "");
      if (end + 50 < text.length) after = after.replace(/\s\S*$/, "") + "…";
      group.list.push({ from: pos + 1 + at, to: pos + 1 + end, block: pos, before, name: m[0], after });
    }
    return false;
  });
  if (group.list.length) groups.push(group);
  return groups;
}

// Pulses stretches of the Desk's text five times in the accent colour, with
// marks laid over the page (the text itself is untouched). The marks follow
// the text when the page scrolls.
const PULSE_MS = 650 * 5 + 100;
function pulseText(view: EditorView, ranges: { from: number; to: number }[]) {
  const spans: Range[] = [];
  for (const r of ranges) {
    try {
      const start = view.domAtPos(r.from);
      const end = view.domAtPos(r.to);
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      spans.push(range);
    } catch {
      // Text that has changed since is skipped.
    }
  }
  const layer = document.createElement("div");
  document.body.appendChild(layer);
  const place = () => {
    const boxes = spans.flatMap((range) => [...range.getClientRects()]);
    while (layer.children.length < boxes.length) {
      const mark = document.createElement("div");
      mark.className = "mention-pulse";
      layer.appendChild(mark);
    }
    boxes.forEach((box, i) => {
      Object.assign((layer.children[i] as HTMLElement).style, {
        left: `${box.left - 2}px`,
        top: `${box.top - 1}px`,
        width: `${box.width + 4}px`,
        height: `${box.height + 2}px`,
      });
    });
  };
  place();
  window.addEventListener("scroll", place, true);
  window.addEventListener("resize", place);
  window.setTimeout(() => {
    window.removeEventListener("scroll", place, true);
    window.removeEventListener("resize", place);
    layer.remove();
  }, PULSE_MS);
}

// The "Appears in" section of an article: one line per heading, which opens
// to show each mention there.
function AppearsIn({
  groups,
  readOnly,
  onJump,
}: {
  groups: MentionGroup[];
  readOnly: boolean;
  onJump: (m: Mention) => void;
}) {
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  if (!groups.length) return null;
  const toggle = (key: string) =>
    setOpened((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return (
    <section className="related appears-in" aria-label="Appears in">
      <h2>Appears in</h2>
      <ul>
        {groups.map((g) => {
          const isOpen = opened.has(g.key);
          const count = `${g.list.length} mention${g.list.length === 1 ? "" : "s"}`;
          return (
            <li key={g.key}>
              <button
                className="appears-head"
                aria-expanded={isOpen}
                title={isOpen ? "Hide the mentions" : "Show the mentions"}
                onClick={() => toggle(g.key)}
              >
                <span className="appears-arrow">{isOpen ? "▾" : "▸"}</span>
                {g.heading} <small>{"·"} {count}</small>
              </button>
              {isOpen && (
                <ul className="appears-list">
                  {g.list.map((m) => {
                    const snippet = (
                      <>
                        {m.before}
                        <strong>{m.name}</strong>
                        {m.after}
                      </>
                    );
                    return (
                      <li key={m.from}>
                        {readOnly ? (
                          <span className="appears-snippet">{snippet}</span>
                        ) : (
                          <button
                            className="appears-snippet"
                            title="Show this on the Desk"
                            onClick={() => onJump(m)}
                          >
                            {snippet}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type Loaded = {
  desks: Desk[];
  pads: Pad[];
  wordLists: WordList[];
  calendars: CalendarRow[];
  timelines: TimelineRow[];
  timelineEvents: EventRow[];
  eventLinks: EventLink[];
  eventRelations: EventRelation[];
  bloodlines: BloodlineRow[];
  bloodlineCards: CardRow[];
  bloodlineLines: LineRow[];
  groupNames: GroupName[];
  maps: MapRow[];
  pins: PinRow[];
  pinTypes: PinTypeRow[];
  mapLabels: LabelRow[];
  categories: Category[];
  picCategories: Category[];
  places: { key: string; value: string }[];
  views: { key: string; value: string }[];
  backupWords: { key: string; value: string }[];
  pictures: Picture[];
  placed: ArticleImage[];
  projects: Project[];
  articles: Article[];
  links: Link[];
  family: Family[];
  names: NameLink[];
  current: string;
};

// While developing: if this file changes with Wyrdwright running, start the screen
// afresh. A live update would otherwise lose the connection to the database.
import.meta.hot?.accept(() => window.location.reload());

let db: Database;
let opening: Promise<Loaded> | undefined;

async function openDatabase(): Promise<Loaded> {
  db = await Database.load("sqlite:wyrdwright.db");
  await db.execute(
    "CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL)"
  );
  await db.execute(
    `CREATE TABLE IF NOT EXISTS articles (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id),
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT ''
    )`
  );
  // Only when there are none, so a deleted Project stays deleted.
  await db.execute(
    `INSERT INTO projects (id, name)
     SELECT 'default', 'My Project' WHERE NOT EXISTS (SELECT 1 FROM projects)`
  );
  const columns = await db.select<{ name: string }[]>(
    "SELECT name FROM pragma_table_info('articles')"
  );
  if (!columns.some((c) => c.name === "deleted_at")) {
    await db.execute("ALTER TABLE articles ADD COLUMN deleted_at TEXT");
  }
  // Existing articles get no type, which shows as Unsorted.
  if (!columns.some((c) => c.name === "type")) {
    await db.execute("ALTER TABLE articles ADD COLUMN type TEXT");
  }
  for (const name of ["other_names", "tags", "summary"]) {
    if (!columns.some((c) => c.name === name)) {
      await db.execute(
        `ALTER TABLE articles ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`
      );
    }
  }
  if (!columns.some((c) => c.name === "fields")) {
    await db.execute("ALTER TABLE articles ADD COLUMN fields TEXT");
  }
  if (!columns.some((c) => c.name === "layout")) {
    await db.execute("ALTER TABLE articles ADD COLUMN layout TEXT");
  }
  if (!columns.some((c) => c.name === "name_choice")) {
    await db.execute("ALTER TABLE articles ADD COLUMN name_choice TEXT");
  }
  // Existing articles have no edit date until they're next changed.
  if (!columns.some((c) => c.name === "edited_at")) {
    await db.execute("ALTER TABLE articles ADD COLUMN edited_at TEXT");
  }
  // Existing articles start Uncategorised.
  if (!columns.some((c) => c.name === "category")) {
    await db.execute("ALTER TABLE articles ADD COLUMN category TEXT");
  }
  await db.execute(
    "CREATE TABLE IF NOT EXISTS links (a TEXT NOT NULL, b TEXT NOT NULL, PRIMARY KEY (a, b))"
  );
  // Since 21 Dec 2026 a link can show its own text, like "Avalonian".
  const linkColumns = await db.select<{ name: string }[]>(
    "SELECT name FROM pragma_table_info('links')"
  );
  if (!linkColumns.some((c) => c.name === "a_label")) {
    await db.execute("ALTER TABLE links ADD COLUMN a_label TEXT NOT NULL DEFAULT ''");
    await db.execute("ALTER TABLE links ADD COLUMN b_label TEXT NOT NULL DEFAULT ''");
  }
  // An article that's gone for good takes its links with it.
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS unlink_deleted AFTER DELETE ON articles
     BEGIN
       DELETE FROM links WHERE a = OLD.id OR b = OLD.id;
     END`
  );
  await db.execute(
    `CREATE TABLE IF NOT EXISTS family (
      id TEXT PRIMARY KEY,
      parent_id TEXT,
      parent_name TEXT NOT NULL DEFAULT '',
      child_id TEXT,
      child_name TEXT NOT NULL DEFAULT '',
      relationship TEXT NOT NULL
    )`
  );
  // Links made before nationality existed are all family.
  const familyColumns = await db.select<{ name: string }[]>(
    "SELECT name FROM pragma_table_info('family')"
  );
  if (!familyColumns.some((c) => c.name === "kind")) {
    await db.execute(
      "ALTER TABLE family ADD COLUMN kind TEXT NOT NULL DEFAULT 'family'"
    );
  }
  // Since 10 Dec 2026 each family link has a word for each person.
  const wordsAdded = !familyColumns.some((c) => c.name === "counterpart");
  if (wordsAdded) {
    await db.execute(
      "ALTER TABLE family ADD COLUMN counterpart TEXT NOT NULL DEFAULT ''"
    );
  }
  // Since 21 Dec 2026 a link can show its own text, like "Avalonian".
  if (!familyColumns.some((c) => c.name === "parent_label")) {
    await db.execute(
      "ALTER TABLE family ADD COLUMN parent_label TEXT NOT NULL DEFAULT ''"
    );
    await db.execute(
      "ALTER TABLE family ADD COLUMN child_label TEXT NOT NULL DEFAULT ''"
    );
  }
  // An article that's gone for good leaves its name behind with its relatives.
  // An entry with no article at either end is removed.
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS family_deleted AFTER DELETE ON articles
     BEGIN
       UPDATE family SET parent_id = NULL, parent_name = OLD.title
         WHERE parent_id = OLD.id;
       UPDATE family SET child_id = NULL, child_name = OLD.title
         WHERE child_id = OLD.id;
       DELETE FROM family WHERE parent_id IS NULL AND child_id IS NULL;
     END`
  );
  await db.execute(
    "CREATE TABLE IF NOT EXISTS name_links (id TEXT PRIMARY KEY, article_id TEXT NOT NULL, name TEXT NOT NULL)"
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS names_deleted AFTER DELETE ON articles
     BEGIN
       DELETE FROM name_links WHERE article_id = OLD.id;
     END`
  );
  await db.execute(
    "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
  );
  await db.execute(
    "CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, file TEXT NOT NULL, name TEXT NOT NULL)"
  );
  await db.execute(
    `CREATE TABLE IF NOT EXISTS article_images (
      id TEXT PRIMARY KEY,
      article_id TEXT NOT NULL,
      image_id TEXT NOT NULL,
      is_main INTEGER NOT NULL DEFAULT 0,
      UNIQUE (article_id, image_id)
    )`
  );
  const imageColumns = await db.select<{ name: string }[]>(
    "SELECT name FROM pragma_table_info('images')"
  );
  const placedColumns = await db.select<{ name: string }[]>(
    "SELECT name FROM pragma_table_info('article_images')"
  );
  for (const name of ["caption", "tags"]) {
    if (!placedColumns.some((c) => c.name === name)) {
      await db.execute(
        `ALTER TABLE article_images ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`
      );
    }
  }
  if (!imageColumns.some((c) => c.name === "deleted_at")) {
    await db.execute("ALTER TABLE images ADD COLUMN deleted_at TEXT");
  }
  for (const name of ["caption", "tags"]) {
    if (!imageColumns.some((c) => c.name === name)) {
      await db.execute(
        `ALTER TABLE images ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`
      );
    }
  }
  // Existing images start Uncategorised in the Gallery.
  if (!imageColumns.some((c) => c.name === "category")) {
    await db.execute("ALTER TABLE images ADD COLUMN category TEXT");
  }
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS images_unplaced AFTER DELETE ON articles
     BEGIN
       DELETE FROM article_images WHERE article_id = OLD.id;
     END`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS project_images_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM images WHERE project_id = OLD.id;
     END`
  );
  // The Writer's Desk: one document for each Project.
  await db.execute(
    "CREATE TABLE IF NOT EXISTS desk (project_id TEXT PRIMARY KEY, content TEXT NOT NULL)"
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS desk_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM desk WHERE project_id = OLD.id;
     END`
  );
  // The Scratchpad: one for each Project.
  await db.execute(
    "CREATE TABLE IF NOT EXISTS scratchpad (project_id TEXT PRIMARY KEY, notes TEXT NOT NULL)"
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS scratchpad_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM scratchpad WHERE project_id = OLD.id;
     END`
  );
  // The spelling word lists: one for each Project.
  await db.execute(
    "CREATE TABLE IF NOT EXISTS word_lists (project_id TEXT PRIMARY KEY, words TEXT NOT NULL)"
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS word_lists_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM word_lists WHERE project_id = OLD.id;
     END`
  );
  // Calendars: each one's applied version, and any edits not yet applied.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS calendars (
       id TEXT PRIMARY KEY, project_id TEXT NOT NULL, data TEXT NOT NULL, draft TEXT,
       in_use INTEGER NOT NULL DEFAULT 0
     )`
  );
  // Calendars made before one could be "in use" get the column. Calendars.tsx
  // marks one per Project when the page opens.
  const calendarColumns = await db.select<{ name: string }[]>(
    "SELECT name FROM pragma_table_info('calendars')"
  );
  if (!calendarColumns.some((c) => c.name === "in_use")) {
    await db.execute(
      "ALTER TABLE calendars ADD COLUMN in_use INTEGER NOT NULL DEFAULT 0"
    );
  }
  // Day notes (13 Dec), as JSON.
  if (!calendarColumns.some((c) => c.name === "notes")) {
    await db.execute("ALTER TABLE calendars ADD COLUMN notes TEXT");
  }
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS calendars_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM calendars WHERE project_id = OLD.id;
     END`
  );
  // Timelines: a name, and where you last were on it.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS timelines (
       id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL, view TEXT
     )`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS timelines_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM timelines WHERE project_id = OLD.id;
     END`
  );
  // Timelines made before columns get somewhere to keep them.
  const timelineColumns = await db.select<{ name: string }[]>(
    "SELECT name FROM pragma_table_info('timelines')"
  );
  if (!timelineColumns.some((c) => c.name === "columns")) {
    await db.execute("ALTER TABLE timelines ADD COLUMN columns TEXT");
  }
  // Events, each on one Timeline.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS events (
       id TEXT PRIMARY KEY, project_id TEXT NOT NULL, timeline_id TEXT NOT NULL,
       title TEXT NOT NULL, starts TEXT NOT NULL, ends TEXT,
       summary TEXT NOT NULL DEFAULT '', deleted_at TEXT
     )`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS events_timeline_deleted AFTER DELETE ON timelines
     BEGIN
       DELETE FROM events WHERE timeline_id = OLD.id;
     END`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS events_project_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM events WHERE project_id = OLD.id;
     END`
  );
  // Bloodlines: a name, and where you last were on it.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS bloodlines (
       id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL, view TEXT
     )`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS bloodlines_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM bloodlines WHERE project_id = OLD.id;
     END`
  );
  // Maps: a name, its picture from the Gallery, and where you last were on it.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS maps (
       id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL,
       image_id TEXT NOT NULL, view TEXT
     )`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS maps_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM maps WHERE project_id = OLD.id;
     END`
  );
  // Pins, each on one map.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS pins (
       id TEXT PRIMARY KEY, project_id TEXT NOT NULL, map_id TEXT NOT NULL,
       name TEXT NOT NULL DEFAULT '', x REAL NOT NULL DEFAULT 0, y REAL NOT NULL DEFAULT 0
     )`
  );
  // Pins made before pin types (15 Dec) are plain.
  const pinColumns = await db.select<{ name: string }[]>(
    "SELECT name FROM pragma_table_info('pins')"
  );
  if (!pinColumns.some((c) => c.name === "type_id")) {
    await db.execute("ALTER TABLE pins ADD COLUMN type_id TEXT");
  }
  // And before links (16 Dec): none.
  if (!pinColumns.some((c) => c.name === "article_id")) {
    await db.execute("ALTER TABLE pins ADD COLUMN article_id TEXT");
    await db.execute("ALTER TABLE pins ADD COLUMN link_map TEXT");
  }
  // And before a link could show its own text (21 Dec): the title.
  if (!pinColumns.some((c) => c.name === "article_label")) {
    await db.execute("ALTER TABLE pins ADD COLUMN article_label TEXT NOT NULL DEFAULT ''");
  }
  // Pin types: shared by all of a Project's maps.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS pin_types (
       id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL,
       colour TEXT, symbol TEXT NOT NULL DEFAULT 'dot', hidden INTEGER NOT NULL DEFAULT 0
     )`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS pin_types_project_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM pin_types WHERE project_id = OLD.id;
     END`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS pins_project_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM pins WHERE project_id = OLD.id;
     END`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS pins_map_deleted AFTER DELETE ON maps
     BEGIN
       DELETE FROM pins WHERE map_id = OLD.id;
     END`
  );
  // Text labels, each on one map (16 Dec).
  await db.execute(
    `CREATE TABLE IF NOT EXISTS map_labels (
       id TEXT PRIMARY KEY, project_id TEXT NOT NULL, map_id TEXT NOT NULL,
       text TEXT NOT NULL DEFAULT '', x REAL NOT NULL DEFAULT 0, y REAL NOT NULL DEFAULT 0,
       size TEXT NOT NULL DEFAULT 'm', bold INTEGER NOT NULL DEFAULT 0,
       italic INTEGER NOT NULL DEFAULT 0, colour TEXT, angle REAL NOT NULL DEFAULT 0
     )`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS map_labels_project_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM map_labels WHERE project_id = OLD.id;
     END`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS map_labels_map_deleted AFTER DELETE ON maps
     BEGIN
       DELETE FROM map_labels WHERE map_id = OLD.id;
     END`
  );
  // Cards, each on one Bloodline.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS bl_cards (
       id TEXT PRIMARY KEY, project_id TEXT NOT NULL, bloodline_id TEXT NOT NULL,
       name TEXT NOT NULL, born TEXT NOT NULL DEFAULT '', died TEXT NOT NULL DEFAULT '',
       summary TEXT NOT NULL DEFAULT '', x REAL NOT NULL DEFAULT 0, y REAL NOT NULL DEFAULT 0,
       deleted_at TEXT
     )`
  );
  // Cards made before linking to articles.
  const cardColumns = await db.select<{ name: string }[]>(
    "SELECT name FROM pragma_table_info('bl_cards')"
  );
  if (!cardColumns.some((c) => c.name === "article_id")) {
    await db.execute("ALTER TABLE bl_cards ADD COLUMN article_id TEXT");
  }
  if (!cardColumns.some((c) => c.name === "own")) {
    await db.execute("ALTER TABLE bl_cards ADD COLUMN own TEXT");
  }
  if (!cardColumns.some((c) => c.name === "picture")) {
    await db.execute("ALTER TABLE bl_cards ADD COLUMN picture INTEGER NOT NULL DEFAULT 1");
  }
  if (!cardColumns.some((c) => c.name === "colour")) {
    await db.execute("ALTER TABLE bl_cards ADD COLUMN colour TEXT");
  }
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS bl_cards_bloodline_deleted AFTER DELETE ON bloodlines
     BEGIN
       DELETE FROM bl_cards WHERE bloodline_id = OLD.id;
     END`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS bl_cards_project_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM bl_cards WHERE project_id = OLD.id;
     END`
  );
  // Family lines between Cards; they go with either Card.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS bl_lines (
       id TEXT PRIMARY KEY, project_id TEXT NOT NULL, bloodline_id TEXT NOT NULL,
       parent_id TEXT NOT NULL, child_id TEXT NOT NULL,
       relationship TEXT NOT NULL DEFAULT 'parent'
     )`
  );
  // Lines drawn before side rings: which ring each end used.
  const lineColumns = await db.select<{ name: string }[]>(
    "SELECT name FROM pragma_table_info('bl_lines')"
  );
  for (const name of ["from_end", "to_end"]) {
    if (!lineColumns.some((c) => c.name === name)) {
      await db.execute(`ALTER TABLE bl_lines ADD COLUMN ${name} TEXT`);
    }
  }
  // Father, mother, brother and so on become parent, sibling...; every family
  // link gets the child's word.
  if (wordsAdded) {
    const rows = await db.select<Family[]>(
      `SELECT ${FAMILY_COLUMNS} FROM family WHERE kind = 'family'`
    );
    for (const r of rows.map(upgradeFamily)) {
      await db.execute(
        "UPDATE family SET relationship = $1, counterpart = $2 WHERE id = $3",
        [r.relationship, r.counterpart, r.id]
      );
    }
    const lines = await db.select<{ id: string; relationship: string }[]>(
      "SELECT id, relationship FROM bl_lines"
    );
    for (const l of lines) {
      if (newWord(l.relationship) !== l.relationship) {
        await db.execute("UPDATE bl_lines SET relationship = $1 WHERE id = $2", [
          newWord(l.relationship),
          l.id,
        ]);
      }
    }
  }
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS bl_lines_card_deleted AFTER DELETE ON bl_cards
     BEGIN
       DELETE FROM bl_lines WHERE parent_id = OLD.id OR child_id = OLD.id;
     END`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS bl_lines_bloodline_deleted AFTER DELETE ON bloodlines
     BEGIN
       DELETE FROM bl_lines WHERE bloodline_id = OLD.id;
     END`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS bl_lines_project_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM bl_lines WHERE project_id = OLD.id;
     END`
  );
  // Family, Lineage and Dynasty names, kept after they stop being used.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS char_groups (
       id TEXT PRIMARY KEY, project_id TEXT NOT NULL, level TEXT NOT NULL,
       name TEXT NOT NULL, parent TEXT NOT NULL DEFAULT ''
     )`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS char_groups_project_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM char_groups WHERE project_id = OLD.id;
     END`
  );
  // The user's own Article categories.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS categories (
       id TEXT PRIMARY KEY, project_id TEXT NOT NULL,
       name TEXT NOT NULL, parent TEXT NOT NULL DEFAULT ''
     )`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS categories_project_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM categories WHERE project_id = OLD.id;
     END`
  );
  // The user's own Gallery categories, kept apart from the Articles' ones.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS pic_categories (
       id TEXT PRIMARY KEY, project_id TEXT NOT NULL,
       name TEXT NOT NULL, parent TEXT NOT NULL DEFAULT ''
     )`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS pic_categories_project_deleted AFTER DELETE ON projects
     BEGIN
       DELETE FROM pic_categories WHERE project_id = OLD.id;
     END`
  );
  // Events made before columns sit in the first column (column_id NULL).
  const eventColumns = await db.select<{ name: string }[]>(
    "SELECT name FROM pragma_table_info('events')"
  );
  if (!eventColumns.some((c) => c.name === "column_id")) {
    await db.execute("ALTER TABLE events ADD COLUMN column_id TEXT");
  }
  // A Card's own text and picture, and whether it shows the Event's length.
  if (!eventColumns.some((c) => c.name === "note")) {
    await db.execute("ALTER TABLE events ADD COLUMN note TEXT NOT NULL DEFAULT ''");
  }
  if (!eventColumns.some((c) => c.name === "image_id")) {
    await db.execute("ALTER TABLE events ADD COLUMN image_id TEXT");
  }
  if (!eventColumns.some((c) => c.name === "full_length")) {
    await db.execute("ALTER TABLE events ADD COLUMN full_length INTEGER NOT NULL DEFAULT 1");
  }
  // A Card's colour: null is the usual blue.
  if (!eventColumns.some((c) => c.name === "colour")) {
    await db.execute("ALTER TABLE events ADD COLUMN colour TEXT");
  }
  // Which article's dates an Event was made from, so it can follow them.
  if (!eventColumns.some((c) => c.name === "source")) {
    await db.execute("ALTER TABLE events ADD COLUMN source TEXT");
    // Once only (Don, 14 Dec): Events already made from articles' dates were
    // tests, made before they could be tied. They go to the Trash. (A brand
    // new database has no links table yet, and nothing to move.)
    const linkTable = await db.select<unknown[]>(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'event_links'"
    );
    if (linkTable.length) await db.execute(
      `UPDATE events SET deleted_at = $1
       WHERE deleted_at IS NULL AND id IN (
         SELECT l.event_id FROM event_links l
         JOIN articles a ON a.id = l.article_id,
         json_each(CASE WHEN json_valid(a.fields) THEN a.fields ELSE '[]' END) f
         WHERE (json_extract(f.value, '$.suggestion') = 'Born'
                AND json_extract(f.value, '$.value') = events.starts)
            OR (json_extract(f.value, '$.suggestion') = 'Event'
                AND json_extract(f.value, '$.date') = events.starts)
       )`,
      [new Date().toISOString()]
    );
  }
  // Whether an Event's links (or its whole chain's) always show, and spotlit.
  for (const name of ["show_links", "show_chain", "spotlight"]) {
    if (!eventColumns.some((c) => c.name === name)) {
      await db.execute(`ALTER TABLE events ADD COLUMN ${name} INTEGER NOT NULL DEFAULT 0`);
    }
  }
  // Links between Events and articles.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS event_links (
       event_id TEXT NOT NULL, article_id TEXT NOT NULL,
       PRIMARY KEY (event_id, article_id)
     )`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS event_links_event_deleted AFTER DELETE ON events
     BEGIN
       DELETE FROM event_links WHERE event_id = OLD.id;
     END`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS event_links_article_deleted AFTER DELETE ON articles
     BEGIN
       DELETE FROM event_links WHERE article_id = OLD.id;
     END`
  );
  // Since 21 Dec 2026 an Event's link can show its own text.
  const eventLinkColumns = await db.select<{ name: string }[]>(
    "SELECT name FROM pragma_table_info('event_links')"
  );
  if (!eventLinkColumns.some((c) => c.name === "label")) {
    await db.execute("ALTER TABLE event_links ADD COLUMN label TEXT NOT NULL DEFAULT ''");
  }
  // Links between Events, drawn as labelled arrows from one to the other.
  await db.execute(
    `CREATE TABLE IF NOT EXISTS event_relations (
       id TEXT PRIMARY KEY, from_id TEXT NOT NULL, to_id TEXT NOT NULL,
       label TEXT NOT NULL DEFAULT ''
     )`
  );
  await db.execute(
    `CREATE TRIGGER IF NOT EXISTS event_relations_event_deleted AFTER DELETE ON events
     BEGIN
       DELETE FROM event_relations WHERE from_id = OLD.id OR to_id = OLD.id;
     END`
  );
  // Whether a link always shows, not just on hover.
  const relationColumns = await db.select<{ name: string }[]>(
    "SELECT name FROM pragma_table_info('event_relations')"
  );
  if (!relationColumns.some((c) => c.name === "always_show")) {
    await db.execute("ALTER TABLE event_relations ADD COLUMN always_show INTEGER NOT NULL DEFAULT 0");
  }
  // Backups made before they held images don't count as up to date.
  if (!(await getSetting("backupsHoldImages"))) {
    await db.execute("DELETE FROM settings WHERE key LIKE 'backedUp:%'");
    await setSetting("backupsHoldImages", "1");
  }
  // Since 11 Dec each Project remembers its own backup folder. Projects from
  // before then keep the one folder they all shared.
  const shared = await getSetting("backupFolder");
  if (shared) {
    await db.execute(
      `INSERT OR IGNORE INTO settings (key, value)
       SELECT 'backupFolder:' || id, $1 FROM projects`,
      [shared]
    );
    await setSetting("lastBackupFolder", shared);
    await db.execute("DELETE FROM settings WHERE key = 'backupFolder'");
  }
  await db.execute(
    `DELETE FROM settings WHERE key LIKE 'backupFolder:%'
     AND substr(key, 14) NOT IN (SELECT id FROM projects)`
  );
  const marks = await db.select<{ key: string }[]>(
    "SELECT key FROM settings WHERE key LIKE 'backedUp:%'"
  );
  clean = new Set(marks.map((m) => m.key.slice("backedUp:".length)));
  const projects = await db.select<Project[]>(
    "SELECT id, name FROM projects ORDER BY rowid"
  );
  // The old categories are gone (14 Dec 2026): every article is an Article,
  // and Nationality links are Connections.
  await db.execute(
    "UPDATE articles SET type = $1 WHERE type IS NULL OR type <> $1",
    [ARTICLE]
  );
  await db.execute(
    `UPDATE family SET kind = 'family', relationship = 'homeland',
       counterpart = 'national' WHERE kind = 'nationality'`
  );
  const articles = await db.select<Article[]>(
    `SELECT id, project_id, title, body, deleted_at, type, other_names, tags,
            summary, fields, layout, name_choice, edited_at, category
     FROM articles ORDER BY rowid`
  );
  const links = await db.select<Link[]>("SELECT a, b, a_label, b_label FROM links");
  const family = await db.select<Family[]>(
    `SELECT ${FAMILY_COLUMNS} FROM family ORDER BY rowid`
  );
  const names = await db.select<NameLink[]>(
    "SELECT id, article_id, name FROM name_links ORDER BY rowid"
  );
  const pictures = await db.select<Picture[]>(
    "SELECT id, project_id, file, name, caption, tags, deleted_at, category FROM images ORDER BY rowid"
  );
  const placed = await db.select<ArticleImage[]>(
    "SELECT id, article_id, image_id, is_main, caption, tags FROM article_images ORDER BY rowid"
  );
  const desks = await db.select<Desk[]>(
    "SELECT project_id, content FROM desk"
  );
  const pads = await db.select<Pad[]>(
    "SELECT project_id, notes FROM scratchpad"
  );
  const wordLists = await db.select<WordList[]>(
    "SELECT project_id, words FROM word_lists"
  );
  const calendars = await db.select<CalendarRow[]>(
    "SELECT id, project_id, data, draft, in_use, notes FROM calendars ORDER BY rowid"
  );
  const timelines = await db.select<TimelineRow[]>(
    "SELECT id, project_id, name, view, columns FROM timelines ORDER BY rowid"
  );
  const timelineEvents = await db.select<EventRow[]>(
    `SELECT ${EVENT_COLUMNS} FROM events ORDER BY rowid`
  );
  const eventLinks = await db.select<EventLink[]>(
    "SELECT event_id, article_id, label FROM event_links ORDER BY rowid"
  );
  const eventRelations = await db.select<EventRelation[]>(
    "SELECT id, from_id, to_id, label, always_show FROM event_relations ORDER BY rowid"
  );
  const bloodlines = await db.select<BloodlineRow[]>(
    "SELECT id, project_id, name, view FROM bloodlines ORDER BY rowid"
  );
  const bloodlineCards = await db.select<CardRow[]>(
    `SELECT ${CARD_COLUMNS} FROM bl_cards ORDER BY rowid`
  );
  const bloodlineLines = await db.select<LineRow[]>(
    `SELECT ${LINE_COLUMNS} FROM bl_lines ORDER BY rowid`
  );
  const groupNames = await db.select<GroupName[]>(
    "SELECT id, project_id, level, name, parent FROM char_groups ORDER BY rowid"
  );
  const categories = await db.select<Category[]>(
    "SELECT id, project_id, name, parent FROM categories ORDER BY rowid"
  );
  const picCategories = await db.select<Category[]>(
    "SELECT id, project_id, name, parent FROM pic_categories ORDER BY rowid"
  );
  const maps = await db.select<MapRow[]>(`SELECT ${MAP_COLUMNS} FROM maps ORDER BY rowid`);
  const pins = await db.select<PinRow[]>(`SELECT ${PIN_COLUMNS} FROM pins ORDER BY rowid`);
  const mapLabels = await db.select<LabelRow[]>(`SELECT ${LABEL_COLUMNS} FROM map_labels ORDER BY rowid`);
  const pinTypes = await db.select<PinTypeRow[]>(
    `SELECT ${PIN_TYPE_COLUMNS} FROM pin_types ORDER BY rowid`
  );
  // Whether each Project has had its starting pin types: forgotten with it.
  await db.execute(
    `DELETE FROM settings WHERE key LIKE 'pintypes:%'
     AND substr(key, 10) NOT IN (SELECT id FROM projects)`
  );
  // "Don't ask me again" answers from earlier versions are no longer used.
  await db.execute("DELETE FROM settings WHERE key LIKE 'forever:%'");
  // Places on the Desk for Projects that are gone.
  await db.execute(
    `DELETE FROM settings WHERE key LIKE 'deskpos:%'
     AND substr(key, 9) NOT IN (SELECT id FROM projects)`
  );
  const places = await db.select<{ key: string; value: string }[]>(
    "SELECT key, value FROM settings WHERE key LIKE 'deskpos:%'"
  );
  // The same for what was last open in Worldbuilding.
  await db.execute(
    `DELETE FROM settings WHERE key LIKE 'lastview:%'
     AND substr(key, 10) NOT IN (SELECT id FROM projects)`
  );
  const views = await db.select<{ key: string; value: string }[]>(
    "SELECT key, value FROM settings WHERE key LIKE 'lastview:%'"
  );
  // The Desk's word count at each Project's latest manual backup.
  await db.execute(
    `DELETE FROM settings WHERE key LIKE 'backupwords:%'
     AND substr(key, 13) NOT IN (SELECT id FROM projects)`
  );
  const backupWords = await db.select<{ key: string; value: string }[]>(
    "SELECT key, value FROM settings WHERE key LIKE 'backupwords:%'"
  );
  // Closed article list categories from before 14 Dec: those are gone.
  await db.execute("DELETE FROM settings WHERE key LIKE 'closedtypes:%'");
  // Closed user-made categories: forgotten with their Project.
  await db.execute(
    `DELETE FROM settings WHERE key LIKE 'closedcats:%'
     AND substr(key, 12) NOT IN (SELECT id FROM projects)`
  );
  // The Gallery's sort order and picture size: forgotten with their Project.
  await db.execute(
    `DELETE FROM settings WHERE key LIKE 'gallery:%'
     AND substr(key, 9) NOT IN (SELECT id FROM projects)`
  );
  const saved = await getSetting("currentProject");
  const current = projects.some((p) => p.id === saved) ? saved! : projects[0].id;
  return {
    projects,
    articles,
    links,
    family,
    names,
    pictures,
    placed,
    desks,
    pads,
    wordLists,
    calendars,
    timelines,
    timelineEvents,
    eventLinks,
    eventRelations,
    bloodlines,
    bloodlineCards,
    bloodlineLines,
    groupNames,
    categories,
    picCategories,
    maps,
    pins,
    pinTypes,
    mapLabels,
    places,
    views,
    backupWords,
    current,
  };
}

// Copies everything in a backup file into new Projects. Nothing is overwritten.
async function readBackup(file: string, existing: Project[]) {
  const backup = await Database.load(`sqlite:${file}`);
  let oldProjects: Project[];
  let oldArticles: Article[];
  let oldLinks: Link[] = [];
  let oldFamily: Family[] = [];
  let oldNames: NameLink[] = [];
  let oldPictures: Picture[] = [];
  let oldPlaced: ArticleImage[] = [];
  let oldDesks: Desk[] = [];
  let oldPads: Pad[] = [];
  let oldWordLists: WordList[] = [];
  let oldCalendars: CalendarRow[] = [];
  let oldTimelines: TimelineRow[] = [];
  let oldEvents: EventRow[] = [];
  let oldEventLinks: EventLink[] = [];
  let oldRelations: EventRelation[] = [];
  let oldBloodlines: BloodlineRow[] = [];
  let oldCards: CardRow[] = [];
  let oldLines: LineRow[] = [];
  let oldGroups: GroupName[] = [];
  let oldMaps: MapRow[] = [];
  let oldPins: PinRow[] = [];
  let oldPinTypes: PinTypeRow[] = [];
  let oldLabels: LabelRow[] = [];
  let oldCategories: Category[] = [];
  let oldPicCategories: Category[] = [];
  // What was last open in each Project (backups made since 7 Dec keep it).
  let oldViews: { key: string; value: string }[] = [];
  try {
    oldProjects = await backup.select<Project[]>(
      "SELECT id, name FROM projects ORDER BY rowid"
    );
    oldArticles = await backup.select<Article[]>(
      // Every column, because older backups lack the newer ones.
      "SELECT * FROM articles ORDER BY rowid"
    );
    // Older backups lack some of these tables.
    const tables = await backup.select<{ name: string }[]>(
      "SELECT name FROM sqlite_master WHERE type = 'table'"
    );
    if (tables.some((t) => t.name === "links")) {
      // Every column, because older backups have no labels.
      oldLinks = await backup.select<Link[]>("SELECT * FROM links");
    }
    if (tables.some((t) => t.name === "family")) {
      oldFamily = await backup.select<Family[]>(
        // Every column, because older backups have no kind.
        "SELECT * FROM family ORDER BY rowid"
      );
    }
    if (tables.some((t) => t.name === "name_links")) {
      oldNames = await backup.select<NameLink[]>(
        "SELECT id, article_id, name FROM name_links ORDER BY rowid"
      );
    }
    if (tables.some((t) => t.name === "images")) {
      oldPictures = await backup.select<Picture[]>(
        // Every column, because older backups have no captions or tags.
        "SELECT * FROM images ORDER BY rowid"
      );
      oldPlaced = await backup.select<ArticleImage[]>(
        // Every column, because older backups have no captions or tags.
        "SELECT * FROM article_images ORDER BY rowid"
      );
    }
    // Backups from before the Writer's Desk have no table for it.
    if (tables.some((t) => t.name === "desk")) {
      oldDesks = await backup.select<Desk[]>(
        "SELECT project_id, content FROM desk"
      );
    }
    if (tables.some((t) => t.name === "scratchpad")) {
      oldPads = await backup.select<Pad[]>(
        "SELECT project_id, notes FROM scratchpad"
      );
    }
    // Backups from before 10 Dec have no word lists.
    if (tables.some((t) => t.name === "word_lists")) {
      oldWordLists = await backup.select<WordList[]>(
        "SELECT project_id, words FROM word_lists"
      );
    }
    if (tables.some((t) => t.name === "calendars")) {
      oldCalendars = await backup.select<CalendarRow[]>(
        // Every column, because older backups have no in_use.
        "SELECT * FROM calendars ORDER BY rowid"
      );
    }
    if (tables.some((t) => t.name === "timelines")) {
      // Every column, because older backups have no columns.
      oldTimelines = (
        await backup.select<TimelineRow[]>("SELECT * FROM timelines ORDER BY rowid")
      ).map((t) => ({ ...t, columns: t.columns ?? null }));
    }
    if (tables.some((t) => t.name === "events")) {
      // Every column, because older backups have no column_id.
      oldEvents = (
        await backup.select<EventRow[]>("SELECT * FROM events ORDER BY rowid")
      ).map((e) => ({
        ...e,
        column_id: e.column_id ?? null,
        note: e.note ?? "",
        image_id: e.image_id ?? null,
        full_length: e.full_length ?? 1,
        show_links: e.show_links ?? 0,
        show_chain: e.show_chain ?? 0,
        spotlight: e.spotlight ?? 0,
        colour: e.colour ?? null,
      }));
    }
    if (tables.some((t) => t.name === "event_links")) {
      // Every column, because older backups have no labels.
      oldEventLinks = await backup.select<EventLink[]>(
        "SELECT * FROM event_links ORDER BY rowid"
      );
    }
    if (tables.some((t) => t.name === "event_relations")) {
      // Every column, because older backups have no always_show.
      oldRelations = await backup.select<EventRelation[]>(
        "SELECT * FROM event_relations ORDER BY rowid"
      );
    }
    // Backups from before 10 Dec have no Bloodlines.
    if (tables.some((t) => t.name === "bloodlines")) {
      oldBloodlines = await backup.select<BloodlineRow[]>(
        "SELECT id, project_id, name, view FROM bloodlines ORDER BY rowid"
      );
    }
    if (tables.some((t) => t.name === "bl_cards")) {
      // Every column, because older backups have no links to articles.
      oldCards = (
        await backup.select<CardRow[]>("SELECT * FROM bl_cards ORDER BY rowid")
      ).map((c) => ({
        ...c,
        article_id: c.article_id ?? null,
        own: c.own ?? null,
        picture: c.picture ?? 1,
        colour: c.colour ?? null,
      }));
    }
    if (tables.some((t) => t.name === "bl_lines")) {
      // Every column, because older backups have no ring ends.
      oldLines = (
        await backup.select<LineRow[]>("SELECT * FROM bl_lines ORDER BY rowid")
      ).map((l) => ({ ...l, from_end: l.from_end ?? null, to_end: l.to_end ?? null }));
    }
    // Backups from before 11 Dec have no remembered group names.
    if (tables.some((t) => t.name === "char_groups")) {
      oldGroups = await backup.select<GroupName[]>(
        "SELECT id, project_id, level, name, parent FROM char_groups ORDER BY rowid"
      );
    }
    // Backups from before 15 Dec have no user-made categories.
    if (tables.some((t) => t.name === "categories")) {
      oldCategories = await backup.select<Category[]>(
        "SELECT id, project_id, name, parent FROM categories ORDER BY rowid"
      );
    }
    // Backups from before 17 Dec have no Gallery categories.
    if (tables.some((t) => t.name === "pic_categories")) {
      oldPicCategories = await backup.select<Category[]>(
        "SELECT id, project_id, name, parent FROM pic_categories ORDER BY rowid"
      );
    }
    // Backups from before 15 Dec have no maps.
    if (tables.some((t) => t.name === "maps")) {
      oldMaps = await backup.select<MapRow[]>(`SELECT ${MAP_COLUMNS} FROM maps ORDER BY rowid`);
    }
    if (tables.some((t) => t.name === "pins")) {
      // Every column, because backups from before 16 Dec have no types.
      oldPins = (await backup.select<PinRow[]>("SELECT * FROM pins ORDER BY rowid")).map((p) => ({
        ...p,
        type_id: p.type_id ?? null,
        article_id: p.article_id ?? null,
        link_map: p.link_map ?? null,
        article_label: p.article_label ?? "",
      }));
    }
    // Backups from before 16 Dec have no labels.
    if (tables.some((t) => t.name === "map_labels")) {
      oldLabels = await backup.select<LabelRow[]>(`SELECT ${LABEL_COLUMNS} FROM map_labels ORDER BY rowid`);
    }
    if (tables.some((t) => t.name === "pin_types")) {
      oldPinTypes = await backup.select<PinTypeRow[]>(
        `SELECT ${PIN_TYPE_COLUMNS} FROM pin_types ORDER BY rowid`
      );
    }
    if (tables.some((t) => t.name === "settings")) {
      oldViews = await backup.select<{ key: string; value: string }[]>(
        "SELECT key, value FROM settings WHERE key LIKE 'lastview:%'"
      );
    }
  } finally {
    // Naming the path closes only the backup, not your current work.
    await backup.close(backup.path);
  }

  const today = new Date().toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
  });
  const names = new Set(existing.map((p) => p.name));
  const newIds = new Map<string, string>();
  const projects = oldProjects.map((p) => {
    const base = `${p.name.replace(/ \(restored [^)]*\)$/, "")} (restored ${today}`;
    let name = `${base})`;
    for (let n = 2; names.has(name); n++) name = `${base}, ${n})`;
    names.add(name);
    const id = crypto.randomUUID();
    newIds.set(p.id, id);
    return { id, name };
  });
  const articleIds = new Map<string, string>(
    oldArticles.map((a) => [a.id, crypto.randomUUID()])
  );
  // Links follow their articles to the new IDs.
  const links = oldLinks.flatMap((l) => {
    const a = articleIds.get(l.a);
    const b = articleIds.get(l.b);
    if (!a || !b) return [];
    // The ends may swap places with the new IDs: each label stays with its end.
    const link = linkBetween(a, b);
    const labelOf = (id: string) => (id === a ? l.a_label : l.b_label) ?? "";
    return [{ ...link, a_label: labelOf(link.a), b_label: labelOf(link.b) }];
  });
  const family = oldFamily.flatMap((r) => {
    const parent_id = articleIds.get(r.parent_id ?? "") ?? null;
    const child_id = articleIds.get(r.child_id ?? "") ?? null;
    return parent_id || child_id
      ? [
          upgradeFamily({
            ...r,
            id: crypto.randomUUID() as string,
            // Nationality links became Connections (14 Dec 2026).
            ...(r.kind === "nationality"
              ? { kind: "family" as const, relationship: "homeland", counterpart: "national" }
              : { kind: r.kind ?? "family", counterpart: r.counterpart ?? "" }),
            parent_label: r.parent_label ?? "",
            child_label: r.child_label ?? "",
            parent_id,
            child_id,
          }),
        ]
      : [];
  });
  const nameLinks = oldNames.flatMap((n) => {
    const article_id = articleIds.get(n.article_id);
    return article_id
      ? [{ id: crypto.randomUUID() as string, article_id, name: n.name }]
      : [];
  });
  // Gallery categories, and the ones they sit in, follow to their new IDs.
  const picCategoryIds = new Map<string, string>(
    oldPicCategories.map((c) => [c.id, crypto.randomUUID()])
  );
  const picCategories = oldPicCategories.flatMap((c) => {
    const project_id = newIds.get(c.project_id);
    return project_id
      ? [{ ...c, id: picCategoryIds.get(c.id)!, project_id, parent: picCategoryIds.get(c.parent) ?? "" }]
      : [];
  });
  const imageIds = new Map<string, string>();
  const pictures = oldPictures.flatMap((p) => {
    const project_id = newIds.get(p.project_id);
    if (!project_id) return [];
    const id = crypto.randomUUID();
    imageIds.set(p.id, id);
    return [
      {
        ...p,
        id,
        project_id,
        caption: p.caption ?? "",
        tags: p.tags ?? "",
        deleted_at: p.deleted_at ?? null,
        // Older backups have no Gallery categories.
        category: picCategoryIds.get(p.category ?? "") ?? null,
      },
    ];
  });
  const placed = oldPlaced.flatMap((p) => {
    const article_id = articleIds.get(p.article_id);
    const image_id = imageIds.get(p.image_id);
    return article_id && image_id
      ? [
          {
            ...p,
            id: crypto.randomUUID() as string,
            article_id,
            image_id,
            caption: p.caption ?? "",
            tags: p.tags ?? "",
          },
        ]
      : [];
  });
  const desks = oldDesks.flatMap((d) => {
    const project_id = newIds.get(d.project_id);
    return project_id ? [{ project_id, content: d.content }] : [];
  });
  const pads = oldPads.flatMap((d) => {
    const project_id = newIds.get(d.project_id);
    return project_id ? [{ project_id, notes: d.notes }] : [];
  });
  const wordLists = oldWordLists.flatMap((d) => {
    const project_id = newIds.get(d.project_id);
    return project_id ? [{ project_id, words: d.words }] : [];
  });
  const calendarIds = new Map<string, string>();
  const calendars = oldCalendars.flatMap((c) => {
    const project_id = newIds.get(c.project_id);
    if (!project_id) return [];
    const id: string = crypto.randomUUID();
    calendarIds.set(c.id, id);
    return [{ ...c, id, project_id, in_use: c.in_use ?? 0 }];
  });
  const timelineIds = new Map<string, string>();
  const timelines = oldTimelines.flatMap((t) => {
    const project_id = newIds.get(t.project_id);
    if (!project_id) return [];
    const id: string = crypto.randomUUID();
    timelineIds.set(t.id, id);
    return [{ ...t, id, project_id }];
  });
  const eventIds = new Map<string, string>();
  const timelineEvents = oldEvents.flatMap((e) => {
    const project_id = newIds.get(e.project_id);
    const timeline_id = timelineIds.get(e.timeline_id);
    if (!project_id || !timeline_id) return [];
    const id: string = crypto.randomUUID();
    eventIds.set(e.id, id);
    // Its picture follows the image to its new ID.
    const image_id = imageIds.get(e.image_id ?? "") ?? null;
    // Its tie to an article's dates follows the article to its new ID.
    const [from, part] = (e.source ?? "").split("|");
    const source = e.source && articleIds.has(from) ? `${articleIds.get(from)}|${part}` : null;
    return [{ ...e, id, project_id, timeline_id, image_id, source }];
  });
  const bloodlineIds = new Map<string, string>();
  const bloodlines = oldBloodlines.flatMap((b) => {
    const project_id = newIds.get(b.project_id);
    if (!project_id) return [];
    const id: string = crypto.randomUUID();
    bloodlineIds.set(b.id, id);
    return [{ ...b, id, project_id }];
  });
  const cardIds = new Map<string, string>();
  const bloodlineCards = oldCards.flatMap((c) => {
    const project_id = newIds.get(c.project_id);
    const bloodline_id = bloodlineIds.get(c.bloodline_id);
    if (!project_id || !bloodline_id) return [];
    const id: string = crypto.randomUUID();
    cardIds.set(c.id, id);
    // Its article follows to its new ID; one that's gone leaves the Card plain.
    const article_id = c.article_id ? articleIds.get(c.article_id) ?? null : null;
    return [
      {
        ...c,
        id,
        project_id,
        bloodline_id,
        article_id,
        own: article_id ? c.own : null,
      },
    ];
  });
  // Lines follow both Cards to their new IDs.
  const bloodlineLines = oldLines.flatMap((l) => {
    const project_id = newIds.get(l.project_id);
    const bloodline_id = bloodlineIds.get(l.bloodline_id);
    const parent_id = cardIds.get(l.parent_id);
    const child_id = cardIds.get(l.child_id);
    if (!project_id || !bloodline_id || !parent_id || !child_id) return [];
    // Older backups have father, brother and so on.
    const relationship = newWord(l.relationship);
    return [{ ...l, id: crypto.randomUUID() as string, project_id, bloodline_id, parent_id, child_id, relationship }];
  });
  const groupNames = oldGroups.flatMap((g) => {
    const project_id = newIds.get(g.project_id);
    return project_id ? [{ ...g, id: crypto.randomUUID() as string, project_id }] : [];
  });
  // Categories, and the categories they sit in, follow to their new IDs.
  const categoryIds = new Map<string, string>(
    oldCategories.map((c) => [c.id, crypto.randomUUID()])
  );
  const categories = oldCategories.flatMap((c) => {
    const project_id = newIds.get(c.project_id);
    return project_id
      ? [{ ...c, id: categoryIds.get(c.id)!, project_id, parent: categoryIds.get(c.parent) ?? "" }]
      : [];
  });
  // Maps follow their picture to its new ID; one whose picture is gone is left out.
  const mapIds = new Map<string, string>();
  const maps = oldMaps.flatMap((m) => {
    const project_id = newIds.get(m.project_id);
    const image_id = imageIds.get(m.image_id);
    if (!project_id || !image_id) return [];
    const id: string = crypto.randomUUID();
    mapIds.set(m.id, id);
    return [{ ...m, id, project_id, image_id }];
  });
  const pinTypeIds = new Map<string, string>();
  const pinTypes = oldPinTypes.flatMap((t) => {
    const project_id = newIds.get(t.project_id);
    if (!project_id) return [];
    const id: string = crypto.randomUUID();
    pinTypeIds.set(t.id, id);
    return [{ ...t, id, project_id }];
  });
  // Pins follow their map and type to their new IDs.
  const pins = oldPins.flatMap((p) => {
    const project_id = newIds.get(p.project_id);
    const map_id = mapIds.get(p.map_id);
    if (!project_id || !map_id) return [];
    const type_id = p.type_id ? pinTypeIds.get(p.type_id) ?? null : null;
    const article_id = p.article_id ? articleIds.get(p.article_id) ?? null : null;
    const link_map = p.link_map ? mapIds.get(p.link_map) ?? null : null;
    return [{ ...p, id: crypto.randomUUID() as string, project_id, map_id, type_id, article_id, link_map }];
  });
  // Labels follow their map.
  const mapLabels = oldLabels.flatMap((l) => {
    const project_id = newIds.get(l.project_id);
    const map_id = mapIds.get(l.map_id);
    if (!project_id || !map_id) return [];
    return [{ ...l, id: crypto.randomUUID() as string, project_id, map_id }];
  });
  const eventLinks = oldEventLinks.flatMap((l) => {
    const event_id = eventIds.get(l.event_id);
    const article_id = articleIds.get(l.article_id);
    return event_id && article_id ? [{ event_id, article_id, label: l.label ?? "" }] : [];
  });
  // Links between Events follow both Events to their new IDs.
  const eventRelations = oldRelations.flatMap((r) => {
    const from_id = eventIds.get(r.from_id);
    const to_id = eventIds.get(r.to_id);
    return from_id && to_id
      ? [
          {
            id: crypto.randomUUID() as string,
            from_id,
            to_id,
            label: r.label ?? "",
            always_show: r.always_show ?? 0,
          },
        ]
      : [];
  });
  let missing = 0;
  const articles = oldArticles.map((a) => ({
    ...a,
    id: articleIds.get(a.id)!,
    project_id: newIds.get(a.project_id)!,
    type: ARTICLE,
    other_names: a.other_names ?? "",
    tags: a.tags ?? "",
    summary: a.summary ?? "",
    // A field you made that links to an article follows it to its new ID.
    fields: a.fields ? relinkFields(a.fields, articleIds) : null,
    layout: a.layout ?? null,
    // Older backups have no answers stored.
    name_choice: a.name_choice ?? null,
    edited_at: a.edited_at ?? null,
    // Older backups have no categories.
    category: categoryIds.get(a.category ?? "") ?? null,
  }));

  try {
    for (const p of projects) {
      await db.execute("INSERT INTO projects (id, name) VALUES ($1, $2)", [
        p.id,
        p.name,
      ]);
    }
    // One statement, so the articles go in all together or not at all.
    await db.execute(
      `INSERT INTO articles (id, project_id, title, body, deleted_at, type,
                             other_names, tags, summary, fields, layout,
                             name_choice, edited_at, category)
       SELECT json_extract(value, '$.id'), json_extract(value, '$.project_id'),
              json_extract(value, '$.title'), json_extract(value, '$.body'),
              json_extract(value, '$.deleted_at'), json_extract(value, '$.type'),
              json_extract(value, '$.other_names'), json_extract(value, '$.tags'),
              json_extract(value, '$.summary'), json_extract(value, '$.fields'),
              json_extract(value, '$.layout'),
              json_extract(value, '$.name_choice'),
              json_extract(value, '$.edited_at'),
              json_extract(value, '$.category')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(articles)]
    );
    await db.execute(
      `INSERT INTO links (a, b, a_label, b_label)
       SELECT json_extract(value, '$.a'), json_extract(value, '$.b'),
              ifnull(json_extract(value, '$.a_label'), ''),
              ifnull(json_extract(value, '$.b_label'), '')
       FROM json_each($1)`,
      [JSON.stringify(links)]
    );
    await db.execute(
      `INSERT INTO family (${FAMILY_COLUMNS})
       SELECT json_extract(value, '$.id'), json_extract(value, '$.parent_id'),
              json_extract(value, '$.parent_name'),
              json_extract(value, '$.child_id'),
              json_extract(value, '$.child_name'),
              json_extract(value, '$.relationship'),
              json_extract(value, '$.kind'),
              json_extract(value, '$.counterpart'),
              ifnull(json_extract(value, '$.parent_label'), ''),
              ifnull(json_extract(value, '$.child_label'), '')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(family)]
    );
    await db.execute(
      `INSERT INTO name_links (id, article_id, name)
       SELECT json_extract(value, '$.id'), json_extract(value, '$.article_id'),
              json_extract(value, '$.name')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(nameLinks)]
    );
    await db.execute(
      `INSERT INTO images (id, project_id, file, name, caption, tags, deleted_at, category)
       SELECT json_extract(value, '$.id'), json_extract(value, '$.project_id'),
              json_extract(value, '$.file'), json_extract(value, '$.name'),
              json_extract(value, '$.caption'), json_extract(value, '$.tags'),
              json_extract(value, '$.deleted_at'), json_extract(value, '$.category')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(pictures)]
    );
    await db.execute(
      `INSERT INTO article_images (id, article_id, image_id, is_main, caption, tags)
       SELECT json_extract(value, '$.id'), json_extract(value, '$.article_id'),
              json_extract(value, '$.image_id'), json_extract(value, '$.is_main'),
              json_extract(value, '$.caption'), json_extract(value, '$.tags')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(placed)]
    );
    await db.execute(
      `INSERT INTO desk (project_id, content)
       SELECT json_extract(value, '$.project_id'),
              json_extract(value, '$.content')
       FROM json_each($1)`,
      [JSON.stringify(desks)]
    );
    await db.execute(
      `INSERT INTO scratchpad (project_id, notes)
       SELECT json_extract(value, '$.project_id'),
              json_extract(value, '$.notes')
       FROM json_each($1)`,
      [JSON.stringify(pads)]
    );
    await db.execute(
      `INSERT INTO word_lists (project_id, words)
       SELECT json_extract(value, '$.project_id'),
              json_extract(value, '$.words')
       FROM json_each($1)`,
      [JSON.stringify(wordLists)]
    );
    await db.execute(
      `INSERT INTO calendars (id, project_id, data, draft, in_use, notes)
       SELECT json_extract(value, '$.id'), json_extract(value, '$.project_id'),
              json_extract(value, '$.data'), json_extract(value, '$.draft'),
              json_extract(value, '$.in_use'), json_extract(value, '$.notes')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(calendars)]
    );
    await db.execute(
      `INSERT INTO timelines (id, project_id, name, view, columns)
       SELECT json_extract(value, '$.id'), json_extract(value, '$.project_id'),
              json_extract(value, '$.name'), json_extract(value, '$.view'),
              json_extract(value, '$.columns')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(timelines)]
    );
    await db.execute(
      `INSERT INTO events (${EVENT_COLUMNS})
       SELECT json_extract(value, '$.id'), json_extract(value, '$.project_id'),
              json_extract(value, '$.timeline_id'), json_extract(value, '$.title'),
              json_extract(value, '$.starts'), json_extract(value, '$.ends'),
              json_extract(value, '$.summary'), json_extract(value, '$.deleted_at'),
              json_extract(value, '$.column_id'), json_extract(value, '$.note'),
              json_extract(value, '$.image_id'), json_extract(value, '$.full_length'),
              json_extract(value, '$.show_links'), json_extract(value, '$.show_chain'),
              json_extract(value, '$.spotlight'), json_extract(value, '$.colour'),
              json_extract(value, '$.source')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(timelineEvents)]
    );
    await db.execute(
      `INSERT INTO event_links (event_id, article_id, label)
       SELECT json_extract(value, '$.event_id'), json_extract(value, '$.article_id'),
              ifnull(json_extract(value, '$.label'), '')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(eventLinks)]
    );
    await db.execute(
      `INSERT INTO event_relations (id, from_id, to_id, label, always_show)
       SELECT json_extract(value, '$.id'), json_extract(value, '$.from_id'),
              json_extract(value, '$.to_id'), json_extract(value, '$.label'),
              json_extract(value, '$.always_show')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(eventRelations)]
    );
    await db.execute(
      `INSERT INTO bloodlines (id, project_id, name, view)
       SELECT json_extract(value, '$.id'), json_extract(value, '$.project_id'),
              json_extract(value, '$.name'), json_extract(value, '$.view')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(bloodlines)]
    );
    await db.execute(
      `INSERT INTO bl_cards (${CARD_COLUMNS})
       SELECT json_extract(value, '$.id'), json_extract(value, '$.project_id'),
              json_extract(value, '$.bloodline_id'), json_extract(value, '$.name'),
              json_extract(value, '$.born'), json_extract(value, '$.died'),
              json_extract(value, '$.summary'), json_extract(value, '$.x'),
              json_extract(value, '$.y'), json_extract(value, '$.deleted_at'),
              json_extract(value, '$.article_id'), json_extract(value, '$.own'),
              json_extract(value, '$.picture'), json_extract(value, '$.colour')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(bloodlineCards)]
    );
    await db.execute(
      `INSERT INTO bl_lines (${LINE_COLUMNS})
       SELECT json_extract(value, '$.id'), json_extract(value, '$.project_id'),
              json_extract(value, '$.bloodline_id'), json_extract(value, '$.parent_id'),
              json_extract(value, '$.child_id'), json_extract(value, '$.relationship'),
              json_extract(value, '$.from_end'), json_extract(value, '$.to_end')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(bloodlineLines)]
    );
    await db.execute(
      `INSERT INTO char_groups (id, project_id, level, name, parent)
       SELECT json_extract(value, '$.id'), json_extract(value, '$.project_id'),
              json_extract(value, '$.level'), json_extract(value, '$.name'),
              json_extract(value, '$.parent')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(groupNames)]
    );
    await db.execute(
      `INSERT INTO categories (id, project_id, name, parent)
       SELECT json_extract(value, '$.id'), json_extract(value, '$.project_id'),
              json_extract(value, '$.name'), json_extract(value, '$.parent')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(categories)]
    );
    await db.execute(
      `INSERT INTO pic_categories (id, project_id, name, parent)
       SELECT json_extract(value, '$.id'), json_extract(value, '$.project_id'),
              json_extract(value, '$.name'), json_extract(value, '$.parent')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(picCategories)]
    );
    await db.execute(
      `INSERT INTO maps (${MAP_COLUMNS})
       SELECT json_extract(value, '$.id'), json_extract(value, '$.project_id'),
              json_extract(value, '$.name'), json_extract(value, '$.image_id'),
              json_extract(value, '$.view')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(maps)]
    );
    await db.execute(
      `INSERT INTO pins (${PIN_COLUMNS})
       SELECT json_extract(value, '$.id'), json_extract(value, '$.project_id'),
              json_extract(value, '$.map_id'), json_extract(value, '$.name'),
              json_extract(value, '$.x'), json_extract(value, '$.y'),
              json_extract(value, '$.type_id'), json_extract(value, '$.article_id'),
              json_extract(value, '$.link_map'),
              ifnull(json_extract(value, '$.article_label'), '')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(pins)]
    );
    await db.execute(
      `INSERT INTO map_labels (${LABEL_COLUMNS})
       SELECT json_extract(value, '$.id'), json_extract(value, '$.project_id'),
              json_extract(value, '$.map_id'), json_extract(value, '$.text'),
              json_extract(value, '$.x'), json_extract(value, '$.y'),
              json_extract(value, '$.size'), json_extract(value, '$.bold'),
              json_extract(value, '$.italic'), json_extract(value, '$.colour'),
              json_extract(value, '$.angle')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(mapLabels)]
    );
    await db.execute(
      `INSERT INTO pin_types (${PIN_TYPE_COLUMNS})
       SELECT json_extract(value, '$.id'), json_extract(value, '$.project_id'),
              json_extract(value, '$.name'), json_extract(value, '$.colour'),
              json_extract(value, '$.symbol'), json_extract(value, '$.hidden')
       FROM json_each($1) ORDER BY key`,
      [JSON.stringify(pinTypes)]
    );
    // The image files are in a folder beside the backup file.
    for (const { id } of projects) {
      const files = pictures.filter((p) => p.project_id === id).map((p) => p.file);
      const lost = await invoke<string[]>("restore_images", {
        file,
        project: id,
        files,
      });
      missing += lost.length;
    }
  } catch (e) {
    for (const p of projects) {
      await invoke("delete_project_images", { project: p.id }).catch(() => {});
      await db.execute("DELETE FROM articles WHERE project_id = $1", [p.id]);
      await db.execute("DELETE FROM projects WHERE id = $1", [p.id]);
    }
    throw e;
  }
  return {
    projects,
    articles,
    links,
    family,
    names: nameLinks,
    pictures,
    placed,
    desks,
    pads,
    wordLists,
    calendars,
    timelines,
    timelineEvents,
    eventLinks,
    eventRelations,
    bloodlines,
    bloodlineCards,
    bloodlineLines,
    groupNames,
    categories,
    picCategories,
    maps,
    pins,
    pinTypes,
    mapLabels,
    views: restoredViews(),
    missing,
  };

  // Where each restored Project was, with the new IDs.
  function restoredViews(): Record<string, ViewPlace> {
    const out: Record<string, ViewPlace> = {};
    for (const r of oldViews) {
      const project = newIds.get(r.key.slice("lastview:".length));
      if (!project) continue;
      try {
        const v = JSON.parse(r.value) as ViewPlace;
        out[project] = {
          ...v,
          article: v.article ? articleIds.get(v.article) ?? null : null,
          calendar: v.calendar ? calendarIds.get(v.calendar) ?? null : null,
          timeline: v.timeline ? timelineIds.get(v.timeline) ?? null : null,
          bloodline: v.bloodline ? bloodlineIds.get(v.bloodline) ?? null : null,
          map: v.map ? mapIds.get(v.map) ?? null : null,
        };
      } catch {
        // Unreadable: the restored Project opens as usual.
      }
    }
    return out;
  }
}

const EVENT_COLUMNS =
  "id, project_id, timeline_id, title, starts, ends, summary, deleted_at, column_id, note, image_id, full_length, show_links, show_chain, spotlight, colour, source";

// Projects that have been given their starting pin types this session.
const seededTypes = new Set<string>();

// Saves run one after another, so an older edit can't overwrite a newer one.
let queue: Promise<unknown> = Promise.resolve();

// How many backups each folder keeps (Settings > Backups).
let keepBackups = KEEP_DEFAULT;
// Where each Project's backups go, chosen at its first backup.
const folderKey = (id: string) => `backupFolder:${id}`;
// A Project restored from a backup keeps backing up into the folder that
// backup came from, sharing its images (Don, 16 Dec). This holds the tag
// (first 8 letters of the ID) of the Project that folder belongs to.
const backupAsKey = (id: string) => `backupAs:${id}`;
// Which Project's backup folder a Project uses: its own, or the one it was
// restored from.
async function backupTag(id: string) {
  return (await getSetting(backupAsKey(id))) ?? id;
}
// The tag at the end of a backup folder's name, as in "Westmarch [1a2b3c4d]".
function folderTagOf(path: string) {
  const name = path.split(/[\\/]/).filter(Boolean).pop() ?? "";
  return name.match(/ \[([A-Za-z0-9-]{8})\]$/)?.[1] ?? null;
}
// Projects whose latest backup is up to date. All others need one.
let clean = new Set<string>();
let closeBackupFailed = false;
// Saves Writer's Desk text that is still waiting to be saved. Set by the screen.
let flushDesk: (() => void) | null = null;
let closing = false;

// Set once the Welcome card has been shown: it shows on the very first start only.
const WELCOME_SEEN = "welcomeSeen";
// The startup quote: "0" when switched off; and the last one shown, so the
// next start never repeats it.
const QUOTES_ON = "quotesOn";
const LAST_QUOTE = "lastQuote";
// The example Project's ID: there is only ever one.
const EXAMPLE_PROJECT = "exampleProject";
// Set just before the page reloads into the example Project: it opens in
// Worldbuilding (at its first Article) instead of on the Desk.
const START_IN_WORLDBUILDING = "ww-start-worldbuilding";
let startedInWorld: string | null | undefined;

async function getSetting(key: string): Promise<string | undefined> {
  const rows = await db.select<{ value: string }[]>(
    "SELECT value FROM settings WHERE key = $1",
    [key]
  );
  return rows[0]?.value;
}

function setSetting(key: string, value: string) {
  return db.execute(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ($1, $2)",
    [key, value]
  );
}

// Cuts a copy of the database down to a single Project, and gives back the
// names of that Project's image files.
async function keepOnly(file: string, id: string): Promise<string[]> {
  const copy = await Database.load(`sqlite:${file}`);
  try {
    await copy.execute("DELETE FROM articles WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM projects WHERE id <> $1", [id]);
    await copy.execute("DELETE FROM desk WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM scratchpad WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM word_lists WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM calendars WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM timelines WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM events WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM bloodlines WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM bl_cards WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM bl_lines WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM char_groups WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM maps WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM pins WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM map_labels WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM pin_types WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM categories WHERE project_id <> $1", [id]);
    await copy.execute("DELETE FROM pic_categories WHERE project_id <> $1", [id]);
    // Only what was last open there is kept, so a restore can go back to it.
    await copy.execute("DELETE FROM settings WHERE key <> $1", [`lastview:${id}`]);
    // Scrubs what was just deleted out of the file itself.
    await copy.execute("VACUUM");
    const images = await copy.select<{ file: string }[]>(
      "SELECT file FROM images"
    );
    return images.map((i) => i.file);
  } finally {
    await copy.close(copy.path);
  }
}

// Removes image copies that none of the kept backups lists. If any of those
// can't be read, nothing is removed.
async function dropUnusedImages(folder: string, backups: string[]) {
  const wanted = new Set<string>();
  for (const name of backups) {
    const backup = await Database.load(`sqlite:${folder}\\${name}`);
    try {
      // Backups from before images have no table for them.
      const tables = await backup.select<unknown[]>(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'images'"
      );
      if (!tables.length) continue;
      const images = await backup.select<{ file: string }[]>(
        "SELECT file FROM images"
      );
      for (const { file } of images) wanted.add(file);
    } finally {
      await backup.close(backup.path);
    }
  }
  await invoke("prune_backup_images", { folder, keep: [...wanted] });
}

// "missing" counts image files that couldn't be found to copy.
// "words" is the Desk's word count, kept for a manual backup.
type Backup = { path: string; missing: number; words?: number };

// Backs up one Project into its own folder, keeping only the newest backups.
// Image files go in an "images" folder there, shared by all of them.
async function writeBackup(
  root: string,
  id: string,
  auto: boolean
): Promise<Backup | null> {
  flushDesk?.();
  await queue;
  const found = await db.select<{ name: string }[]>(
    "SELECT name FROM projects WHERE id = $1",
    [id]
  );
  // It may have been deleted while waiting its turn.
  if (!found.length) return null;
  const tag = await backupTag(id);
  const folder = await invoke<string>("project_folder", {
    folder: root,
    id: tag,
    name: found[0].name,
    // A shared folder keeps the name it has.
    rename: tag === id,
  });
  // Local date and time, e.g. 2026-11-29 06-15-30
  const stamp = new Date().toLocaleString("sv-SE").replace(/:/g, "-");
  // The date comes first, so a folder lists them oldest to newest.
  const name = `${stamp} ${auto ? "Auto" : "Manual"} backup.db`;
  // It isn't a finished backup until the other Projects are out of it.
  const partial = `${folder}\\${name}.partial`;
  // Any edit from here on takes the Project back out of this set.
  clean.add(id);
  let missing: string[];
  let words: number | undefined;
  // Joins the save queue, so unfinished saves go in first.
  const copy = queue.then(() => db.execute("VACUUM INTO $1", [partial]));
  queue = copy.catch(() => {});
  try {
    await copy;
    if (!auto) {
      const desk = await db.select<{ content: string }[]>(
        "SELECT content FROM desk WHERE project_id = $1",
        [id]
      );
      words = countSavedWords(desk[0]?.content);
    }
    const files = await keepOnly(partial, id);
    // Copied first, so a finished backup always has its images.
    missing = await invoke<string[]>("backup_images", {
      project: id,
      folder,
      files,
    });
    await invoke("finish_backup", { folder, name });
  } catch (e) {
    clean.delete(id);
    // Pruning also clears away unfinished copies.
    await invoke("prune_backups", { folder, keep: keepBackups }).catch(
      () => {}
    );
    throw e;
  }
  queue = queue
    .then(async () => {
      if (clean.has(id)) await setSetting(`backedUp:${id}`, "1");
      if (words !== undefined) {
        await setSetting(`backupwords:${id}`, String(words));
      }
    })
    .catch(() => {});
  await queue;
  const kept = await invoke<string[]>("prune_backups", {
    folder,
    keep: keepBackups,
  });
  // The backup is already made, so a failure here only leaves spare files,
  // and the next backup tries again.
  await dropUnusedImages(folder, kept).catch(console.warn);
  return { path: `${folder}\\${name}`, missing: missing.length, words };
}

// Backups take turns, so closing can wait for one that's already running.
let lastBackup: Promise<unknown> = Promise.resolve();

function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = lastBackup.then(job);
  lastBackup = run.catch(() => {});
  return run;
}

const backupInTurn = (root: string, id: string, auto = false) =>
  inTurn(() => writeBackup(root, id, auto));

// Backs up every Project with something new, once a folder has been chosen.
async function backUpIfChanged() {
  if (!opening) return;
  await opening;
  // Anything just typed on the Writer's Desk counts as a change.
  flushDesk?.();
  await lastBackup;
  await queue;
  const projects = await db.select<{ id: string }[]>("SELECT id FROM projects");
  let failure: unknown;
  // One failure doesn't stop the other Projects being backed up.
  for (const { id } of projects) {
    if (clean.has(id)) continue;
    // A Project with no backup folder yet waits for its first manual backup.
    const root = await getSetting(folderKey(id));
    if (root) {
      await backupInTurn(root, id, true).catch((e) => (failure ??= e));
    }
  }
  if (failure) throw failure;
}

// "1 word", "2 words", "1,250 words".
function plural(n: number, one: string) {
  return `${n.toLocaleString()} ${one}${n === 1 ? "" : "s"}`;
}

// The line along the bottom of the Desk. What's been added since the latest
// manual backup is never shown below 0, and counts from nothing before the
// first one.
function deskLine(words: number, atBackup: number) {
  const pages = (n: number) => Math.round(n / WORDS_PER_PAGE);
  const added = Math.max(0, words - atBackup);
  return [
    `${plural(words, "word")} in document`,
    `${plural(pages(words), "page")} in document`,
    `${plural(pages(added), "page")}/${plural(added, "word")} added since last manual backup`,
  ].join("  \u00B7  ");
}

// Session time: how long you've been active on the Desk and in Worldbuilding
// since WW opened. Typing, clicking and scrolling count as activity (moving the
// mouse doesn't); time stops 30 seconds after the last of them, and whenever
// WW isn't the active window.
const IDLE_AFTER = 30_000;
// The Desk's bottom line shows the times for 30 seconds every 5 minutes, or
// after 10 seconds without typing, clicking or scrolling.
const SHOW_FOR = 30_000;
const SHOW_EVERY = 5 * 60_000;
const SHOW_WHEN_IDLE = 10_000;
// After 30 minutes (Settings > Writing) of Worldbuilding time since you were last on the Desk, a
// strip along the bottom of the work area shows a message scrolling slowly
// across it every 30 seconds until you go back to the Desk. A click anywhere on
// the strip goes to the Desk; its × puts it away for another 30 minutes.

function nudgeLine(ms: number) {
  const minutes = Math.floor(ms / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const part = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const time = h ? (m ? `${part(h, "hour")} ${part(m, "minute")}` : part(h, "hour")) : part(m, "minute");
  return (
    `You've been worldbuilding for ${time}. Would you like to continue working on your ` +
    "writing project? Click anywhere on this line to return to your work."
  );
}

function sessionTime(ms: number) {
  const minutes = Math.floor(ms / 60_000);
  const h = Math.floor(minutes / 60);
  return h ? `${h} h ${minutes % 60} m` : `${minutes} m`;
}

// Session time, on its own line above the word count, shown now and then.
// Its own component, so the clock ticking doesn't redraw the whole screen.
function DeskFoot({
  onDesk,
  goToDesk,
  nudgeMinutes,
  children,
}: {
  onDesk: boolean;
  goToDesk: () => void;
  // Minutes of Worldbuilding before the nudge shows; 0 turns it off.
  nudgeMinutes: number;
  children: React.ReactNode;
}) {
  const nudgeAfter = useRef(nudgeMinutes * 60_000);
  nudgeAfter.current = nudgeMinutes * 60_000;
  const [shown, setShown] = useState<string | null>(null);
  // The nudge's message while it's showing, or null.
  const [nudge, setNudge] = useState<string | null>(null);
  const deskNow = useRef(onDesk);
  deskNow.current = onDesk;
  // Worldbuilding time since you were last on the Desk, or since the nudge's ×.
  const away = useRef(0);
  // Worldbuilding time since you were last on the Desk, for the message.
  const streak = useRef(0);

  useEffect(() => {
    const spent = { desk: 0, world: 0 };
    let lastInput = 0;
    let idleShown = false;
    let lastShown = Date.now();
    let showUntil = 0;
    let tick = Date.now();
    const touch = () => {
      lastInput = Date.now();
      idleShown = false;
    };
    const events = ["keydown", "pointerdown", "wheel"] as const;
    for (const e of events) window.addEventListener(e, touch, { capture: true, passive: true });
    const line = () =>
      `This session: ${sessionTime(spent.desk)} writing · ${sessionTime(spent.world)} worldbuilding`;
    const timer = setInterval(() => {
      const now = Date.now();
      // Capped, so a computer waking from sleep doesn't add the time it slept.
      const step = Math.min(now - tick, 2000);
      tick = now;
      const active = document.hasFocus() && !document.hidden;
      if (active && lastInput && now - lastInput <= IDLE_AFTER) {
        spent[deskNow.current ? "desk" : "world"] += step;
        if (!deskNow.current) {
          away.current += step;
          streak.current += step;
        }
      }
      if (deskNow.current) {
        away.current = 0;
        streak.current = 0;
        setNudge(null);
      } else if (!nudgeAfter.current) {
        setNudge(null);
      } else if (away.current >= nudgeAfter.current) {
        // The message is set as it starts showing and at each new pass.
        setNudge((n) => n ?? nudgeLine(streak.current));
      }
      if (showUntil) {
        if (now >= showUntil) {
          showUntil = 0;
          lastShown = now;
          setShown(null);
        } else {
          setShown(line());
        }
        return;
      }
      if (!active || !deskNow.current) return;
      const idle = !!lastInput && !idleShown && now - lastInput >= SHOW_WHEN_IDLE;
      if (idle || now - lastShown >= SHOW_EVERY) {
        if (idle) idleShown = true;
        showUntil = now + SHOW_FOR;
        setShown(line());
      }
    }, 1000);
    return () => {
      clearInterval(timer);
      for (const e of events) window.removeEventListener(e, touch, { capture: true });
    };
  }, []);

  return (
    <>
      {/* Keeps its space when empty, so the page doesn't jump. */}
      <div className="desk-time" aria-live="polite">
        {shown && <span>{shown}</span>}
      </div>
      <div className="desk-foot">{children}</div>
      {nudge &&
        !onDesk &&
        createPortal(
          <div className="world-nudge" title="Back to the Desk" onClick={goToDesk}>
            <span
              className="world-nudge-text"
              onAnimationIteration={() => setNudge(nudgeLine(streak.current))}
            >
              {nudge}
            </span>
            <button
              className="world-nudge-close"
              title={`Close (comes back after another ${nudgeMinutes} minutes)`}
              aria-label="Close"
              onClick={(e) => {
                e.stopPropagation();
                away.current = 0;
                setNudge(null);
              }}
            >
              ×
            </button>
          </div>,
          document.body
        )}
    </>
  );
}

export default function App() {
  const [articles, setArticles] = useState<Article[]>([]);
  // The latest articles, for checks made just after a change.
  const articlesNow = useRef<Article[]>([]);
  articlesNow.current = articles;
  const [projects, setProjects] = useState<Project[]>([]);
  const [links, setLinks] = useState<Link[]>([]);
  const [family, setFamily] = useState<Family[]>([]);
  // Relatives removed since you opened this article, for Undo.
  const [removedFamily, setRemovedFamily] = useState<Family[]>([]);
  const [names, setNames] = useState<NameLink[]>([]);
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [placed, setPlaced] = useState<ArticleImage[]>([]);
  // Images removed since you opened this article, for Undo.
  const [removedImages, setRemovedImages] = useState<ArticleImage[]>([]);
  // Set while images are being chosen and copied in.
  const [adding, setAdding] = useState(false);
  const [imageNote, setImageNote] = useState("");
  // Set while files are being dragged over the window.
  const [dragging, setDragging] = useState(false);
  // Takes dropped and pasted images; null when there's nowhere for them to go.
  // Kept in a ref so the listeners always see the current screen.
  const receive = useRef<(images: Incoming[]) => boolean>(null);
  // The article's image being shown large, if any.
  const [viewing, setViewing] = useState<string | null>(null);
  const [inGallery, setInGallery] = useState(false);
  // True while the Project search page shows. It keeps its words and the part
  // being looked at, for when you come back to it.
  const [inSearch, setInSearch] = useState(false);
  const [searchState, setSearchState] = useState<SearchState>({ query: "", module: null });
  // Set when a result sends us to a Scratchpad Note or a place on a calendar.
  const [noteJump, setNoteJump] = useState<{ id: string; n: number } | null>(null);
  const [calendarJump, setCalendarJump] = useState<CalendarFocus | null>(null);
  const [calendars, setCalendars] = useState<CalendarRow[]>([]);
  // True while the Calendars page shows in place of an article.
  const [inCalendars, setInCalendars] = useState(false);
  const [calendarId, setCalendarId] = useState<string | null>(null);
  const [timelines, setTimelines] = useState<TimelineRow[]>([]);
  const [timelineEvents, setTimelineEvents] = useState<EventRow[]>([]);
  const [eventLinks, setEventLinks] = useState<EventLink[]>([]);
  // The field link (article ID + field key) whose text on the linked article's
  // page is being changed.
  const [relabellingBack, setRelabellingBack] = useState<string | null>(null);
  const [eventRelations, setEventRelations] = useState<EventRelation[]>([]);
  // An Event to open on the Timelines page, chosen from an article.
  const [focusEvent, setFocusEvent] = useState<string | null>(null);
  // A Card to show on the Bloodlines page, chosen from an article.
  const [focusCard, setFocusCard] = useState<string | null>(null);
  // A pin to show on the Maps page, chosen from an article.
  const [focusPin, setFocusPin] = useState<string | null>(null);
  // True while the Timelines page shows in place of an article.
  const [inTimelines, setInTimelines] = useState(false);
  const [timelineId, setTimelineId] = useState<string | null>(null);
  const [bloodlines, setBloodlines] = useState<BloodlineRow[]>([]);
  const [bloodlineCards, setBloodlineCards] = useState<CardRow[]>([]);
  const [bloodlineLines, setBloodlineLines] = useState<LineRow[]>([]);
  const [groupNames, setGroupNames] = useState<GroupName[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [picCats, setPicCats] = useState<Category[]>([]);
  // Gallery: the pictures ticked while choosing (null when not choosing), and
  // the ones on show, in order.
  const [galleryPicking, setGalleryPicking] = useState<string[] | null>(null);
  const [galleryShown, setGalleryShown] = useState<string[]>([]);
  // While a canvas line is changing articles' Family fields (see cardFamily).
  const fromCanvas = useRef(false);
  // True while the Bloodlines page shows in place of an article.
  const [inBloodlines, setInBloodlines] = useState(false);
  const [bloodlineId, setBloodlineId] = useState<string | null>(null);
  const [maps, setMaps] = useState<MapRow[]>([]);
  const [pins, setPins] = useState<PinRow[]>([]);
  const [pinTypes, setPinTypes] = useState<PinTypeRow[]>([]);
  const [mapLabels, setMapLabels] = useState<LabelRow[]>([]);
  // True while the Maps page shows in place of an article.
  const [inMaps, setInMaps] = useState(false);
  const [mapId, setMapId] = useState<string | null>(null);
  // The Card being shown in the Trash, if any.
  const [binnedCard, setBinnedCard] = useState<string | null>(null);
  // The images ticked in the "Add from Gallery" box, while it's showing.
  const [picks, setPicks] = useState<string[] | null>(null);
  // The Gallery's image being shown large, if any.
  const [looking, setLooking] = useState<string | null>(null);
  // The large view's image, if it's at least as tall as it is wide: then its
  // details go on the right, so nothing needs scrolling.
  const [lookTall, setLookTall] = useState<string | null>(null);
  // Images waiting on "Move to Trash?" because they're in use, and what to
  // do once they've gone.
  const [trashAsk, setTrashAsk] = useState<{ ids: string[]; done: () => void } | null>(null);
  // An image's name as it was when its large view opened, in case it's
  // left blank.
  const nameAtOpen = useRef("");
  // The image being shown in the Trash, if any.
  const [binned, setBinned] = useState<string | null>(null);
  // The Event being shown in the Trash, if any.
  const [binnedEvent, setBinnedEvent] = useState<string | null>(null);
  // Set while the "Delete this image forever?" box is showing.
  const [dooming, setDooming] = useState<string | null>(null);
  // Set while asking about "Delete everything in Trash".
  const [emptying, setEmptying] = useState(false);
  // When only the ticked things in the Trash are to go: their IDs.
  const [emptyOnly, setEmptyOnly] = useState<Set<string> | null>(null);
  // Set while the "keep the name?" box is showing.
  const [asking, setAsking] = useState<string | null>(null);
  // Set while the warning before trashing a linked article is showing.
  const [trashing, setTrashing] = useState<string | null>(null);
  const [keepName, setKeepName] = useState(true);
  // The fields ticked in the "Restore fields" box, while it's showing.
  const [restorePicks, setRestorePicks] = useState<string[] | null>(null);
  const page = useRef<HTMLElement>(null);
  const [projectId, setProjectId] = useState("default");
  const [renaming, setRenaming] = useState(false);
  // Set while the "Delete Project?" box is showing.
  const [deleting, setDeleting] = useState<{ folder?: string } | null>(null);
  // A new Project waiting to be asked where its backups go.
  const needsFolder = useRef<string | null>(null);
  const [folderPrompt, setFolderPrompt] = useState<string | null>(null);
  const [alsoBackups, setAlsoBackups] = useState(false);
  const showAsModal = useCallback((box: HTMLDialogElement | null) => {
    if (box && !box.open) box.showModal();
  }, []);
  // The Gallery's large view opens with the view itself in focus, so the
  // arrow keys step through the pictures straight away.
  const showViewer = useCallback((box: HTMLDialogElement | null) => {
    if (!box || box.open) return;
    box.showModal();
    if (box.querySelector(".viewer-steps")) box.focus();
  }, []);
  // Leaving the Gallery, or the Project, stops choosing.
  useEffect(() => {
    setGalleryPicking(null);
  }, [inGallery, projectId]);
  const [restoring, setRestoring] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // Set when an article is picked from the search bar: its first match gets selected.
  const [reveal, setReveal] = useState<{ words: string[] } | null>(null);
  const [inTrash, setInTrash] = useState(false);
  // The Settings page, and which of its sections is showing.
  const [inSettings, setInSettings] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("appearance");
  // Settings kept for all Projects (Settings page).
  const [nudgeMinutes, setNudgeMinutes] = useState(NUDGE_DEFAULT);
  const [backupEvery, setBackupEvery] = useState(BACKUP_EVERY_DEFAULT);
  const [keepCount, setKeepCount] = useState(KEEP_DEFAULT);
  // This Project's backup folder, shown on the Settings page.
  const [backupFolder, setBackupFolder] = useState<string | null>(null);
  // The page the Trash was opened from.
  const [trashFrom, setTrashFrom] = useState<
    "desk" | "articles" | "gallery" | "calendars" | "timelines" | "bloodlines" | "maps" | "search"
  >("articles");
  const [confirming, setConfirming] = useState(false);
  // The filled-in field waiting for a second click to delete it.
  const [removing, setRemoving] = useState<string | null>(null);
  // Experimental: dates being deleted whose Events are on a Timeline.
  const [untying, setUntying] = useState<{
    article: Article;
    field: Field;
    events: EventRow[];
  } | null>(null);
  // Experimental: whether an empty End date shows. Reset on opening an article.
  const [endShown, setEndShown] = useState(false);
  // Experimental: date boxes to open with their drop-downs showing. Each count
  // goes up to open that box again.
  const [pickersOpen, setPickersOpen] = useState<Record<string, number>>({});
  // The ones to open on this render only: once open they stay open by
  // themselves, and coming back to the article later opens none.
  const [freshPickers, setFreshPickers] = useState<Set<string>>(new Set());
  const openPicker = (...keys: string[]) => {
    setPickersOpen((was) => {
      const now = { ...was };
      for (const k of keys) now[k] = (now[k] ?? 0) + 1;
      return now;
    });
    setFreshPickers(new Set(keys));
  };
  useEffect(() => {
    if (freshPickers.size) setFreshPickers(new Set());
  }, [freshPickers]);
  useEffect(() => {
    setEndShown(false);
    setPickersOpen({});
  }, [openId]);
  // The field just added, so its name is ready to type over.
  const [added, setAdded] = useState<string | null>(null);
  // A Family, Lineage or Dynasty that would split a group, waiting for a choice.
  const [clash, setClash] = useState<GroupClash | null>(null);
  // A name in use, waiting for "Delete" in the warning box.
  const [forgetting, setForgetting] = useState<{ level: Group; name: string; users: string[] } | null>(null);
  // Goes up when a clash is cancelled, so the boxes show what's saved again.
  const [clashTick, setClashTick] = useState(0);
  // Set while "Edit layout" is on.
  const [arranging, setArranging] = useState(false);
  // The layout as it was when "Edit layout" was pressed, for discarding changes.
  const [original, setOriginal] = useState<{
    layout: Layout;
    fields: Field[];
    // The saved fields and layout from just before the first Change template,
    // so discarding brings back fields it took away.
    before?: { fields: string | null; layout: string | null };
  } | null>(null);
  // The field being dragged, and the order it would be dropped in.
  const [drag, setDrag] = useState<{ key: string; fields: Field[] } | null>(
    null
  );
  const [ready, setReady] = useState(false);
  // Every Project has a calendar. One that has none (made before calendars
  // existed) gets a Gregorian one, in use, once, as soon as it's loaded.
  const checkedCalendars = useRef(new Set<string>());
  useEffect(() => {
    if (!ready) return;
    const made: CalendarRow[] = [];
    for (const p of projects) {
      if (checkedCalendars.current.has(p.id)) continue;
      checkedCalendars.current.add(p.id);
      if (calendars.some((c) => c.project_id === p.id)) continue;
      const row: CalendarRow = {
        id: crypto.randomUUID(),
        project_id: p.id,
        data: JSON.stringify(gregorian("Gregorian")),
        draft: null,
        in_use: 1,
      };
      save(
        "INSERT INTO calendars (id, project_id, data, draft, in_use) VALUES ($1, $2, $3, NULL, 1)",
        [row.id, p.id, row.data],
        p.id
      );
      made.push(row);
    }
    if (made.length) setCalendars((list) => [...list, ...made]);
  }, [ready, projects, calendars]);
  const [error, setError] = useState("");
  // Errors shown on screen also go in the private error log.
  useEffect(() => {
    if (error) logError(error);
  }, [error]);
  const [backupNote, setBackupNote] = useState("");
  // True while the Writer's Desk shows instead of the articles. It's what the
  // app opens on.
  const [desk, setDesk] = useState(true);
  // The Feature Panel on the left (Ctrl+[).
  const [panelOpen, setPanelOpen] = useState(false);
  // The Scratchpad on the right (Ctrl+]), and each Project's Notes.
  const [padOpen, setPadOpen] = useState(false);
  // The Help panel on the right (F1).
  const [helpOpen, setHelpOpen] = useState(false);
  // The Welcome card: on the very first start, and from Help. The one thing
  // allowed over the Desk (Don, 17 Dec), as it shows by itself only once.
  const [welcome, setWelcome] = useState(false);
  // The startup quote (index into QUOTES), from the second launch on, and
  // whether quotes are switched on (Settings and the card's tick box).
  const [quote, setQuote] = useState<number | null>(null);
  const [quotesOn, setQuotesOn] = useState(true);
  // The guided tour running now, and the step it is on.
  // padWas: whether the Scratchpad was open before, to put it back after.
  const [tour, setTour] = useState<{
    name: string;
    steps: TourStep[];
    step: number;
    padWas: boolean;
  } | null>(null);
  const [pads, setPads] = useState<Record<string, Note[]>>({});
  // Notes typed since the last save. It waits a moment, so typing stays quick.
  const padPending = useRef<string | null>(null);
  const padTimer = useRef(0);
  // Each Project's Writer's Desk text, as last saved.
  const desks = useRef<Record<string, string>>({});
  // Text typed since the last save. It waits a moment, so typing stays quick.
  const deskPending = useRef<{
    project: string;
    get: () => string | null;
  } | null>(null);
  const deskTimer = useRef(0);
  // How far the articles were scrolled when you left them. (The Desk's scroll
  // goes in "places", with the cursor.)
  const scrolls = useRef({ articles: 0 });
  const deskPage = useRef<HTMLDivElement>(null);
  // Where you were on each Project's Desk, and whether that's been saved.
  const places = useRef<Record<string, DeskPlace>>({});
  const placeDirty = useRef<string | null>(null);
  const placeTimer = useRef(0);
  // True while the cursor and scroll are being put back, so that doesn't count
  // as you moving them.
  const placing = useRef(false);
  const noteRef = useRef<() => void>(() => {});
  // What was last open in each Project's Worldbuilding side, kept across
  // launches so the toggle goes back to it.
  const views = useRef<Record<string, ViewPlace>>({});
  // The Desk's word count at each Project's latest manual backup.
  const [backupWords, setBackupWords] = useState<Record<string, number>>({});
  // The open Project's article list categories that are closed ("" is
  // Uncategorised).
  const [closedCats, setClosedCats] = useState<Set<string>>(new Set());
  // The category whose name is being typed, and whether it was just made.
  const [renamingCat, setRenamingCat] = useState<
    { id: string; name: string; fresh?: boolean } | null
  >(null);
  // Set while asking before deleting a category that isn't empty.
  const [deletingCat, setDeletingCat] = useState<Category | null>(null);
  // The article whose Category drop-down is naming a new category.
  const [newCatFor, setNewCatFor] = useState<{ id: string; name: string } | null>(null);
  // An article or category being dragged in the article list, and the
  // category it's over ("" is Uncategorised, null is nowhere).
  const [listDrag, setListDrag] = useState<{
    kind: "article" | "category";
    id: string;
    label: string;
    x: number;
    y: number;
    over: string | null;
  } | null>(null);
  const listDragOver = useRef<string | null>(null);
  // The right-click menu on a category heading.
  const [catMenu, setCatMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  // Set just after a drag, so letting go doesn't also count as a click.
  const dragJustEnded = useRef(false);
  // The Gallery's sort order and picture size, for the open Project.
  const [galleryPrefs, setGalleryPrefs] = useState<GalleryPrefs>(GALLERY_DEFAULTS);
  // Showing another category stops choosing, so no unseen picture stays ticked.
  useEffect(() => {
    setGalleryPicking(null);
  }, [galleryPrefs.cat]);
  // While choosing articles to delete: the ones ticked so far.
  const [picking, setPicking] = useState<Set<string> | null>(null);
  // Set while asking about the names of linked articles being deleted together.
  const [trashingMany, setTrashingMany] = useState<string[] | null>(null);
  // The find bar on the Desk: closed, Find, or Find with Replace.
  const [finding, setFinding] = useState<null | "find" | "replace">(null);
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWords, setWholeWords] = useState(false);
  const [findNote, setFindNote] = useState("");
  const findInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  // Goes up each time Ctrl+F is pressed, to put the cursor in the bar.
  const [findFocus, setFindFocus] = useState(0);
  // Notes whose paragraph was erased, waiting for the "Delete Note?" answer.
  const [erasing, setErasing] = useState<string[] | null>(null);
  const [eraseDelete, setEraseDelete] = useState(false);
  // Spelling and grammar choices for each Project (the ABC button).
  const [spellings, setSpellings] = useState<Record<string, SpellSettings>>({});
  const [spellOpen, setSpellOpen] = useState(false);
  const spellBox = useRef<HTMLDivElement>(null);
  // Each Project's word list, and whether its box is showing.
  const [wordLists, setWordLists] = useState<Record<string, string[]>>({});
  const [listOpen, setListOpen] = useState(false);
  const spellSettings = spellings[projectId] ?? SPELL_DEFAULTS;
  const words = wordLists[projectId] ?? EMPTY_WORDS;
  // Names in this Project's articles, for "Accept article names".
  const nameWords = useMemo(() => {
    if (!spellSettings.names) return "";
    const names: string[] = [];
    for (const a of articles) {
      if (a.project_id !== projectId || a.deleted_at) continue;
      names.push(a.title, a.other_names);
      if (a.fields) {
        try {
          for (const f of JSON.parse(a.fields) as Field[]) {
            if (f.suggestion === "Known as" && f.value) names.push(f.value);
          }
        } catch {
          // A damaged field list has no names to give.
        }
      }
    }
    return names.join("\n");
  }, [articles, projectId, spellSettings.names]);
  const known = useMemo(
    () => new Set([...words, ...wordsIn(nameWords)].map(wordKey)),
    [words, nameWords]
  );
  const spell = {
    project: projectId,
    settings: spellSettings,
    words,
    known,
    addWord: (word: string) => addWords(projectId, [word]),
  };
  const spellRef = useRef(spell);
  spellRef.current = spell;
  useEffect(() => {
    if (!ready || spellings[projectId]) return;
    const id = projectId;
    getSetting(`spelling:${id}`).then((saved) =>
      setSpellings((all) => (all[id] ? all : { ...all, [id]: readSpellSettings(saved) }))
    );
  }, [ready, projectId, spellings]);
  const spellKeyNow = JSON.stringify(spell) + [...known].join("\n");
  useEffect(() => spellChanged(), [spellKeyNow]);
  // Adds words to a Project's word list, skipping any it already has.
  function addWords(project: string, add: string[]) {
    const now = wordLists[project] ?? [];
    const have = new Set(now.map(wordKey));
    const fresh: string[] = [];
    for (const word of add) {
      const clean = word.trim();
      if (!clean || have.has(wordKey(clean))) continue;
      have.add(wordKey(clean));
      fresh.push(clean);
    }
    if (fresh.length) saveWords(project, [...now, ...fresh]);
  }
  function saveWords(project: string, list: string[]) {
    const sorted = [...list].sort((a, b) => a.localeCompare(b));
    setWordLists((all) => ({ ...all, [project]: sorted }));
    save(
      "INSERT OR REPLACE INTO word_lists (project_id, words) VALUES ($1, $2)",
      [project, JSON.stringify(sorted)],
      project
    );
  }
  function changeSpelling(change: Partial<SpellSettings>) {
    const next = { ...spell.settings, ...change };
    setSpellings((all) => ({ ...all, [projectId]: next }));
    setSetting(`spelling:${projectId}`, JSON.stringify(next));
  }
  // The special characters grid: typing on the Desk, or into a box.
  const [charsAt, setCharsAt] = useState<{
    target: "desk" | HTMLInputElement | HTMLTextAreaElement;
    at: { left: number; bottom: number };
  } | null>(null);
  // Light, Dark or Windows, for the whole app. Saved in the database as well,
  // in case the WebView's own storage is ever cleared.
  const [mode, setMode] = useState<Mode>(savedMode);
  useEffect(() => {
    if (!ready) return;
    getSetting("mode").then((saved) => {
      if ((saved === "windows" || saved === "light" || saved === "dark") && saved !== savedMode()) {
        applyMode(saved);
        setMode(saved);
      }
    });
  }, [ready]);
  function changeMode(next: Mode) {
    applyMode(next);
    setMode(next);
    setSetting("mode", next);
  }
  // The accent colour, for the whole app; saved the same way as the mode.
  const [accent, setAccent] = useState(savedAccent);
  useEffect(() => {
    if (!ready) return;
    getSetting("accent").then((saved) => {
      if (saved && ACCENTS.some((a) => a.name === saved) && saved !== savedAccent()) {
        applyAccent(saved);
        setAccent(saved);
      }
    });
  }, [ready]);
  function changeAccent(next: string) {
    applyAccent(next);
    setAccent(next);
    setSetting("accent", next);
  }
  // Article templates, for the whole app, and the one New article uses ("" for
  // Blank).
  const [templates, setTemplates] = useState<ArticleTemplate[]>([]);
  const [defaultTemplate, setDefaultTemplate] = useState("");
  // Naming a template: a new one from an Article ("from"), or renaming one.
  const [tplNaming, setTplNaming] = useState<
    { name: string; from?: string; id?: string } | null
  >(null);
  const [tplDeleting, setTplDeleting] = useState<ArticleTemplate | null>(null);
  useEffect(() => {
    if (!ready) return;
    getSetting("articleTemplates").then((saved) => {
      try {
        const list = JSON.parse(saved ?? "[]");
        if (Array.isArray(list)) setTemplates(list);
      } catch {
        // None, then.
      }
    });
    getSetting("defaultTemplate").then((saved) => setDefaultTemplate(saved ?? ""));
  }, [ready]);
  function storeTemplates(next: ArticleTemplate[]) {
    setTemplates(next);
    setSetting("articleTemplates", JSON.stringify(next));
    if (defaultTemplate && !next.some((t) => t.id === defaultTemplate)) {
      chooseDefaultTemplate("");
    }
  }
  function chooseDefaultTemplate(id: string) {
    setDefaultTemplate(id);
    setSetting("defaultTemplate", id);
  }
  // Settings page values kept for all Projects. Anything not one of the
  // offered choices falls back to the default.
  useEffect(() => {
    if (!ready) return;
    const pick = (saved: string | undefined, choices: number[], fallback: number) => {
      const n = Number(saved);
      return saved !== undefined && choices.includes(n) ? n : fallback;
    };
    getSetting("nudgeMinutes").then((v) => setNudgeMinutes(pick(v, NUDGE_CHOICES, NUDGE_DEFAULT)));
    getSetting("backupEvery").then((v) => setBackupEvery(pick(v, BACKUP_EVERY_CHOICES, BACKUP_EVERY_DEFAULT)));
    getSetting("keepBackups").then((v) => setKeepCount(pick(v, KEEP_CHOICES, KEEP_DEFAULT)));
  }, [ready]);
  keepBackups = keepCount;
  // This Project's backup folder, read when the Settings page opens.
  useEffect(() => {
    if (!ready || !inSettings) return;
    const id = projectId;
    getSetting(folderKey(id)).then((f) => id === projectId && setBackupFolder(f ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, inSettings, projectId]);
  function changeQuotes(on: boolean) {
    setQuotesOn(on);
    setSetting(QUOTES_ON, on ? "1" : "0");
  }
  function changeNudge(minutes: number) {
    setNudgeMinutes(minutes);
    setSetting("nudgeMinutes", String(minutes));
  }
  function changeBackupEvery(minutes: number) {
    setBackupEvery(minutes);
    setSetting("backupEvery", String(minutes));
  }
  function changeKeepBackups(n: number) {
    setKeepCount(n);
    keepBackups = n;
    setSetting("keepBackups", String(n));
  }
  // What each section's "Reset to defaults" puts back.
  function resetSettings(section: SettingsSection) {
    if (section === "appearance") {
      changeMode("windows");
      changeAccent("blue");
      changeQuotes(true);
    } else if (section === "writing") {
      changeSpelling({ ...SPELL_DEFAULTS });
      changeNudge(NUDGE_DEFAULT);
    } else if (section === "articles") {
      chooseDefaultTemplate("");
    } else {
      changeBackupEvery(BACKUP_EVERY_DEFAULT);
      changeKeepBackups(KEEP_DEFAULT);
    }
  }
  const [recentChars, setRecentChars] = useState<string[]>([]);
  const charButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!ready) return;
    getSetting("recentChars").then((saved) => {
      try {
        const list = JSON.parse(saved ?? "[]");
        if (Array.isArray(list)) setRecentChars(list.filter((c) => typeof c === "string"));
      } catch {
        // Nothing recent, then.
      }
    });
  }, [ready]);
  // Closes on going to or from the Desk.
  useEffect(() => setCharsAt(null), [desk]);

  // The thesaurus and dictionary box (right-click > Look up, or Shift+F7),
  // and the word it may replace: on the Desk, or in a text box.
  const [lookupAt, setLookupAt] = useState<{
    word: string;
    anchor: { left: number; top: number; bottom: number };
    target:
      | null
      | { kind: "desk"; from: number; to: number; text: string }
      | { kind: "box"; box: HTMLInputElement | HTMLTextAreaElement; start: number; end: number; text: string };
  } | null>(null);
  useEffect(() => setLookupAt(null), [desk]);
  // The word around a place on the Desk, if there is one.
  function deskWordAt(pos: number): { from: number; to: number } | null {
    if (!editor || editor.isDestroyed) return null;
    const at = editor.state.doc.resolve(pos);
    if (!at.parent.isTextblock) return null;
    const start = at.start();
    const text = at.parent.textBetween(0, at.parent.content.size, undefined, "\ufffc");
    const span = wordAround(text, pos - start);
    return span && { from: start + span[0], to: start + span[1] };
  }
  // What Look up uses on the Desk: a short selection, else the word at pos.
  function deskLookSpan(pos: number): { from: number; to: number } | null {
    if (!editor || editor.isDestroyed) return null;
    const sel = editor.state.selection;
    if (!sel.empty && sel.$from.sameParent(sel.$to) && sel.to - sel.from <= 40 &&
        pos >= sel.from && pos <= sel.to) {
      return { from: sel.from, to: sel.to };
    }
    return deskWordAt(pos);
  }
  function lookUpOnDesk(span: { from: number; to: number } | null) {
    if (!editor || editor.isDestroyed) return;
    const view = editor.view;
    const pos = span?.from ?? editor.state.selection.head;
    const c = view.coordsAtPos(pos);
    const text = span ? editor.state.doc.textBetween(span.from, span.to) : "";
    setCharsAt(null);
    setLookupAt({
      word: text,
      anchor: { left: c.left, top: c.top, bottom: c.bottom },
      target: span && text.trim() ? { kind: "desk", ...span, text } : null,
    });
  }
  function lookUpInBox(box: HTMLInputElement | HTMLTextAreaElement, start: number, end: number) {
    const text = box.value.slice(start, end);
    const spot = caretSpot(box, start);
    setCharsAt(null);
    setLookupAt({
      word: text,
      anchor: spot,
      target: text.trim() && !box.readOnly && !box.disabled
        ? { kind: "box", box, start, end, text }
        : null,
    });
  }
  function closeLookup(back: boolean) {
    const opened = lookupAt;
    setLookupAt(null);
    if (!back || !opened) return;
    const t = opened.target;
    if (t?.kind === "box") {
      if (t.box.isConnected) t.box.focus();
    } else if (desk && editor && !editor.isDestroyed) editor.view.focus();
  }
  // A word from the box goes in place of the one looked up (Ctrl+Z undoes it).
  function putLookupWord(word: string) {
    const t = lookupAt?.target;
    setLookupAt(null);
    if (!t) return;
    const put = likeCase(t.text, word);
    if (t.kind === "desk") {
      if (!editor || editor.isDestroyed) return;
      editor.view.focus();
      if (editor.state.doc.textBetween(t.from, t.to) !== t.text) return;
      editor.view.dispatch(editor.state.tr.insertText(put, t.from, t.to).scrollIntoView());
    } else {
      const box = t.box;
      if (!box.isConnected || box.readOnly) return;
      box.focus();
      if (box.value.slice(t.start, t.end) !== t.text) return;
      box.setSelectionRange(t.start, t.end);
      document.execCommand("insertText", false, put);
    }
  }
  // Shift+F7 (as in Word): looks up the word at the cursor, on the Desk or
  // in the box you're typing in; elsewhere opens the box empty. Again closes it.
  const lookKeys = useRef<(event: KeyboardEvent) => void>(() => {});
  lookKeys.current = (event) => {
    if (event.key !== "F7" || !event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    if (!ready || busy || document.querySelector("dialog[open]")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (lookupAt) {
      closeLookup(true);
      return;
    }
    const active = document.activeElement;
    const box =
      (active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLInputElement && ["text", "search", ""].includes(active.type))) &&
      !active.closest(".desk")
        ? (active as HTMLInputElement | HTMLTextAreaElement)
        : null;
    if (box) {
      const a = box.selectionStart ?? 0;
      const b = box.selectionEnd ?? a;
      const span: [number, number] | null =
        a !== b && b - a <= 40 && !box.value.slice(a, b).includes("\n")
          ? [a, b]
          : wordAround(box.value, a);
      if (span) lookUpInBox(box, span[0], span[1]);
      else lookUpInBox(box, a, a);
    } else if (desk && editor && !editor.isDestroyed) {
      lookUpOnDesk(deskLookSpan(editor.state.selection.head));
    } else {
      setCharsAt(null);
      setLookupAt({
        word: "",
        // Clear of the Scratchpad's tab on the right edge.
        anchor: { left: window.innerWidth - 400, top: 56, bottom: 56 },
        target: null,
      });
    }
  };
  // Right-click on a word in any other text box (titles, fields...): a small
  // menu with Look up, Cut, Copy and Paste. Off a word, Windows' own menu.
  const [boxMenu, setBoxMenu] = useState<{
    x: number;
    y: number;
    box: HTMLInputElement | HTMLTextAreaElement;
    look: [number, number];
    note?: string;
  } | null>(null);
  const boxMenuEl = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const open = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      const box = event.target;
      if (
        !(box instanceof HTMLTextAreaElement ||
          (box instanceof HTMLInputElement && ["text", "search", ""].includes(box.type))) ||
        box.disabled || box.closest(".word-lookup")
      ) return;
      const at = indexAtPoint(box, event.clientX, event.clientY);
      if (at === null) return;
      const a = box.selectionStart ?? 0;
      const b = box.selectionEnd ?? a;
      const look: [number, number] | null =
        a !== b && b - a <= 40 && at >= a && at <= b && !box.value.slice(a, b).includes("\n")
          ? [a, b]
          : wordAround(box.value, at);
      if (!look) return;
      event.preventDefault();
      setBoxMenu({ x: event.clientX, y: event.clientY, box, look });
    };
    window.addEventListener("contextmenu", open);
    return () => window.removeEventListener("contextmenu", open);
  }, []);
  // It closes on a click elsewhere, Esc, or scrolling.
  useEffect(() => {
    if (!boxMenu) return;
    const close = (event: Event) => {
      if (event.target instanceof Node && boxMenuEl.current?.contains(event.target)) return;
      setBoxMenu(null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        setBoxMenu(null);
      }
    };
    window.addEventListener("mousedown", close, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("mousedown", close, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", key, true);
    };
  }, [boxMenu]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => lookKeys.current(event);
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
  function openCharsOnDesk() {
    const rect = charButton.current?.getBoundingClientRect();
    if (!rect) return;
    setCharsAt({ target: "desk", at: { left: rect.left, bottom: rect.bottom } });
  }
  // Closes the grid; back puts the cursor back in the text it types into.
  function closeChars(back: boolean) {
    const opened = charsAt;
    setCharsAt(null);
    if (!back || !opened) return;
    if (opened.target !== "desk") opened.target.focus();
    else if (editor && !editor.isDestroyed) editor.view.focus();
  }
  function pickChar(ch: string) {
    const opened = charsAt;
    if (!opened) return;
    const next = [ch, ...recentChars.filter((c) => c !== ch)].slice(0, RECENT_MAX);
    setRecentChars(next);
    setSetting("recentChars", JSON.stringify(next));
    if (opened.target === "desk") {
      if (!editor || editor.isDestroyed) return;
      editor.view.focus();
      editor.view.dispatch(editor.state.tr.insertText(ch).scrollIntoView());
    } else {
      const box = opened.target;
      if (!box.isConnected || box.readOnly) {
        setCharsAt(null);
        return;
      }
      box.focus();
      // As typing, so Ctrl+Z takes it out.
      document.execCommand("insertText", false, ch);
    }
  }
  // Ctrl+Shift+C opens and closes the grid: on the Desk, or in the box
  // you're typing in elsewhere (shown at the top right of the page).
  const charKeys = useRef<(event: KeyboardEvent) => void>(() => {});
  charKeys.current = (event) => {
    if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey) return;
    if (event.code !== "KeyC") return;
    if (!ready || busy || document.querySelector("dialog[open]")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (charsAt) {
      closeChars(!!document.activeElement?.closest(".char-picker"));
      return;
    }
    const active = document.activeElement;
    const typing =
      (active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLInputElement &&
          ["text", "search", ""].includes(active.type))) &&
      !active.readOnly &&
      !active.disabled;
    if (desk && !(typing && !active.closest(".desk"))) {
      openCharsOnDesk();
    } else if (typing) {
      setCharsAt({
        target: active as HTMLInputElement | HTMLTextAreaElement,
        // Clear of the Scratchpad's tab on the right edge.
        at: { left: window.innerWidth - 380, bottom: 56 },
      });
    }
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => charKeys.current(event);
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
  // The ABC menu closes on a click elsewhere, or Esc.
  useEffect(() => {
    if (!spellOpen) return;
    const close = (event: Event) => {
      if (event.target instanceof Node && spellBox.current?.contains(event.target)) return;
      setSpellOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setSpellOpen(false);
      }
    };
    window.addEventListener("mousedown", close, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("mousedown", close, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [spellOpen]);

  // Where to start in a Project's Worldbuilding side: the article you were
  // last in, if it's still out of the Trash, else the first.
  function startView(project: string, list: Article[]): ViewPlace {
    const live = list.filter((a) => a.project_id === project && !a.deleted_at);
    const last = views.current[project];
    const article = live.some((a) => a.id === last?.article)
      ? last!.article
      : live[0]?.id ?? null;
    return {
      article,
      gallery: !!last?.gallery,
      calendars: !!last?.calendars,
      calendar: last?.calendar ?? null,
      timelines: !!last?.timelines,
      timeline: last?.timeline ?? null,
      bloodlines: !!last?.bloodlines,
      bloodline: last?.bloodline ?? null,
      maps: !!last?.maps,
      map: last?.map ?? null,
    };
  }

  // Writes down where you are on the Desk.
  function notePlace() {
    if (!ready || !desk || placing.current) return;
    if (!editor || editor.isDestroyed) return;
    const { anchor, head } = editor.state.selection;
    places.current[projectId] = {
      anchor,
      head,
      scroll: deskPage.current?.scrollTop ?? 0,
    };
    placeDirty.current = projectId;
    window.clearTimeout(placeTimer.current);
    placeTimer.current = window.setTimeout(savePlaceNow, 600);
  }
  noteRef.current = notePlace;

  // Saved apart from the text: it isn't an edit, so it needs no new backup.
  function savePlaceNow() {
    window.clearTimeout(placeTimer.current);
    const id = placeDirty.current;
    if (!id) return;
    placeDirty.current = null;
    const value = JSON.stringify(places.current[id]);
    queue = queue
      .then(() =>
        db.execute(
          `INSERT OR REPLACE INTO settings (key, value)
           SELECT $1, $2 WHERE EXISTS (SELECT 1 FROM projects WHERE id = $3)`,
          [`deskpos:${id}`, value, id]
        )
      )
      .catch((e) => setError(String(e)));
  }

  // The Scratchpad's Notes changed: shown at once, saved a moment later.
  const padsNow = useRef(pads);
  padsNow.current = pads;
  function changeNotes(notes: Note[]) {
    const id = projectId;
    if (padPending.current && padPending.current !== id) flushPadNow();
    padsNow.current = { ...padsNow.current, [id]: notes };
    setPads(padsNow.current);
    padPending.current = id;
    window.clearTimeout(padTimer.current);
    padTimer.current = window.setTimeout(flushPadNow, 500);
  }

  // Paragraphs to keep an eye on: those with Notes, or that had them.
  {
    const ids = new Set<string>();
    const all = [...(pads[projectId] ?? []), ...(erasedNotes.get(projectId) ?? [])];
    for (const n of all) {
      if (n.pid) ids.add(n.pid);
      for (const p of n.prev ?? []) ids.add(p);
    }
    paraWatch.pids = ids;
  }

  // The Desk's text changed: Notes follow their paragraphs.
  const paraEventsRef = useRef(() => {});
  paraEventsRef.current = () => {
    const events = paraWatch.events.splice(0);
    if (!events.length) return;
    const before = padsNow.current[projectId] ?? [];
    let notes = before;
    let held = erasedNotes.get(projectId) ?? [];
    const loose: string[] = [];
    // Back to the paragraph it was on, and forgets anything after that.
    const goBack = (n: Note, pid: string): Note | null => {
      const i = n.prev?.indexOf(pid) ?? -1;
      if (i < 0) return null;
      const prev = n.prev!.slice(0, i);
      return { ...n, pid, prev: prev.length ? prev : undefined };
    };
    for (const e of events) {
      if (e.kind === "moved") {
        notes = notes.map((n) =>
          n.pid === e.from ? { ...n, pid: e.to, prev: [...(n.prev ?? []), e.from] } : n
        );
      } else if (e.kind === "erased") {
        notes = notes.map((n) => {
          if (n.pid !== e.pid) return n;
          if (!e.cut) loose.push(n.id);
          return { ...n, ...freedPlace(n.id), pid: undefined, prev: [...(n.prev ?? []), e.pid] };
        });
      } else {
        notes = notes.map((n) => goBack(n, e.pid) ?? n);
        // Notes deleted with their paragraph come back with it.
        const returning = held.flatMap((n) => {
          const back = goBack(n, e.pid);
          return back ? [back] : [];
        });
        if (returning.length) {
          held = held.filter((n) => !n.prev?.includes(e.pid));
          notes = [...notes, ...returning];
        }
      }
    }
    erasedNotes.set(projectId, held);
    if (notes !== before) changeNotes(notes);
    if (loose.length) {
      setEraseDelete(false);
      setErasing(loose);
    }
  };

  // The answer to "This paragraph had a Note": OK, with or without deleting.
  function closeErasing(remove: boolean) {
    const ids = erasing ?? [];
    setErasing(null);
    if (remove && ids.length) {
      const notes = padsNow.current[projectId] ?? [];
      const going = notes.filter((n) => ids.includes(n.id));
      // Kept until WW closes, in case Ctrl+Z on the Desk brings the paragraph back.
      erasedNotes.set(projectId, [...(erasedNotes.get(projectId) ?? []), ...going]);
      changeNotes(notes.filter((n) => !ids.includes(n.id)));
    }
    requestAnimationFrame(() => editor?.commands.focus(null, { scrollIntoView: false }));
  }

  function flushPadNow() {
    window.clearTimeout(padTimer.current);
    const id = padPending.current;
    if (!id) return;
    padPending.current = null;
    // Only while the Project still exists, so a deleted one isn't brought back.
    save(
      `INSERT OR REPLACE INTO scratchpad (project_id, notes)
       SELECT $1, $2 WHERE EXISTS (SELECT 1 FROM projects WHERE id = $1)`,
      [id, JSON.stringify(padsNow.current[id] ?? [])],
      id
    );
  }

  function flushDeskNow() {
    flushPadNow();
    savePlaceNow();
    window.clearTimeout(deskTimer.current);
    const pending = deskPending.current;
    if (!pending) return;
    deskPending.current = null;
    const content = pending.get();
    if (content === null) return;
    desks.current[pending.project] = content;
    // Only while the Project still exists, so a deleted one isn't brought back.
    save(
      `INSERT OR REPLACE INTO desk (project_id, content)
       SELECT $1, $2 WHERE EXISTS (SELECT 1 FROM projects WHERE id = $1)`,
      [pending.project, content],
      pending.project
    );
  }

  // A new page is made for each Project, which also starts its undo history
  // afresh, so Ctrl+Z can't bring back another Project's words.
  const saved = ready ? desks.current[projectId] : undefined;
  let startText: object | string = "";
  if (saved) {
    try {
      startText = JSON.parse(saved);
    } catch {
      startText = "";
    }
  }
  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          // Bold, italic, three levels of heading, quotes, lists and scene
          // breaks (the "horizontal rule", drawn as three stars).
          heading: { levels: [1, 2, 3] },
          code: false,
          codeBlock: false,
          strike: false,
          underline: false,
          link: false,
          trailingNode: false,
        }),
        Find,
        ParagraphIds,
        DeskBookmarks,
        BookmarkRange,
        Spelling.configure({ context: () => spellRef.current }),
        Autocomplete.configure({ context: () => spellRef.current }),
      ],
      content: startText,
      editable: ready,
      editorProps: {
        attributes: { "aria-label": "Writer's Desk page", spellcheck: "false" },
      },
      onSelectionUpdate: () => noteRef.current(),
      onUpdate: ({ editor }) => {
        deskPending.current = {
          project: projectId,
          get: () =>
            editor.isDestroyed ? null : JSON.stringify(editor.getJSON()),
        };
        window.clearTimeout(deskTimer.current);
        deskTimer.current = window.setTimeout(flushDeskNow, 500);
        paraEventsRef.current();
        deskChanged();
      },
    },
    [projectId, ready]
  );

  useEffect(() => {
    flushDesk = flushDeskNow;
  });

  // The Desk's word count. Counting a long manuscript on every key press
  // slowed typing, so it's counted when the Desk opens and then every 30
  // seconds, only if the text has changed (Don, 17 Dec).
  const [deskWords, setDeskWords] = useState<number | null>(null);
  const wordsStale = useRef(true);
  useEffect(() => {
    if (!editor) return;
    const count = () => {
      if (editor.isDestroyed || !wordsStale.current) return;
      wordsStale.current = false;
      const doc = editor.state.doc;
      setDeskWords(countWords(doc.textBetween(0, doc.content.size, " ", " ")));
    };
    const changed = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged) wordsStale.current = true;
    };
    wordsStale.current = true;
    count();
    editor.on("transaction", changed);
    const timer = window.setInterval(count, 30_000);
    return () => {
      window.clearInterval(timer);
      editor.off("transaction", changed);
    };
  }, [editor]);

  // What the toolbar shows, updated as you type and move.
  const deskState = useEditorState({
    editor,
    selector: ({ editor }) => {
      if (!editor || editor.isDestroyed) return null;
      const matches = findKey.getState(editor.state)?.matches ?? [];
      return {
        found: matches.length,
        current: matches.findIndex((m) => isOn(m, editor.state)) + 1,
        bold: editor.isActive("bold"),
        italic: editor.isActive("italic"),
        h1: editor.isActive("heading", { level: 1 }),
        h2: editor.isActive("heading", { level: 2 }),
        h3: editor.isActive("heading", { level: 3 }),
        quote: editor.isActive("blockquote"),
        bullets: editor.isActive("bulletList"),
        numbers: editor.isActive("orderedList"),
      };
    },
  });

  // The Outline list down the left of the Desk.
  const outline =
    useEditorState({
      editor,
      selector: ({ editor }) =>
        !editor || editor.isDestroyed ? [] : outlineOf(editor.state.doc),
    }) ?? [];
  // The range bookmarks the cursor is in, or the selection touches.
  const inBookmarks =
    useEditorState({
      editor,
      selector: ({ editor }) => {
        if (!editor || editor.isDestroyed) return "";
        const { from, to, empty, $from } = editor.state.selection;
        const ids = new Set<string>();
        const take = (marks: readonly { type: { name: string }; attrs: Record<string, any> }[]) => {
          for (const m of marks) if (m.type.name === "bookmarkRange") ids.add(m.attrs.id);
        };
        if (empty) take($from.marks());
        else editor.state.doc.nodesBetween(from, to, (n) => { if (n.isText) take(n.marks); });
        return [...ids].join("|");
      },
    }) ?? "";
  const outlineRef = useRef(outline);
  outlineRef.current = outline;
  // Headings folded shut, by hidden ID.
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  // The entry for the part of the text you're looking at.
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  const currentFrame = useRef(0);
  const [markRenaming, setMarkRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const renameBox = useRef<HTMLInputElement>(null);
  // The name box takes the cursor once the text has finished taking it (the
  // editor focuses a frame late, after a click on the list).
  useEffect(() => {
    if (!markRenaming) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => renameBox.current?.focus());
    });
    return () => cancelAnimationFrame(frame);
  }, [markRenaming]);
  // The right-click menu on the page.
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    pid: string | null;
    // A range bookmark that was right-clicked.
    bm?: string;
    note?: string;
    // Opened on the Outline list: bookmark choices only.
    outline?: boolean;
    // An underlined word or phrase that was right-clicked.
    fix?: { from: number; to: number; flag: Flag };
    // The word (or short selection) Look up would look up.
    look?: { from: number; to: number };
  } | null>(null);

  const entryKey = (e: OutlineEntry) => e.kind[0] + e.id;

  // The bookmark the right-click menu is about, if any, and its colour.
  const bmId: string | null =
    !menu || !editor || editor.isDestroyed
      ? null
      : menu.outline
        ? menu.pid
        : menu.bm ?? (menu.pid && bookmarksOf(editor.state.doc)[menu.pid] ? menu.pid : null);
  let bmColour = "";
  if (bmId && editor && !editor.isDestroyed && isRangeId(bmId)) {
    editor.state.doc.descendants((node) => {
      for (const m of node.marks) {
        if (m.type.name === "bookmarkRange" && m.attrs.id === bmId) bmColour = m.attrs.colour;
      }
      return !bmColour;
    });
  }

  // The entries showing, and for each entry the one that stands for it: itself,
  // or the folded heading it's hidden under.
  const outlineRows: { entry: OutlineEntry; key: string; parent: boolean }[] = [];
  const shownAs: Record<string, string> = {};
  {
    let hideBelow = 0;
    let hider = "";
    outline.forEach((entry, i) => {
      const key = entryKey(entry);
      if (hideBelow && entry.level > hideBelow) {
        shownAs[key] = hider;
        return;
      }
      hideBelow = 0;
      const next = outline[i + 1];
      const parent = entry.kind === "heading" && !!next && next.level > entry.level;
      outlineRows.push({ entry, key, parent });
      shownAs[key] = key;
      if (parent && folded.has(entry.pid)) {
        hideBelow = entry.level;
        hider = key;
      }
    });
  }

  // Finds which part you're in: the last entry starting above a line just
  // below the top of the page.
  function findCurrent() {
    cancelAnimationFrame(currentFrame.current);
    currentFrame.current = requestAnimationFrame(() => {
      const page = deskPage.current;
      if (!page) return;
      const line = page.getBoundingClientRect().top + 60;
      let found: string | null = null;
      for (const entry of outlineRef.current) {
        const shown = page.querySelector(`[data-pid="${entry.pid}"]`);
        if (!shown) continue;
        const top = shown.getBoundingClientRect().top;
        // At the start of the text, the first entry counts once it's in the
        // top half of the page.
        if (!found && top <= line + page.clientHeight / 2 - 60 && page.scrollTop < 200) {
          found = entryKey(entry);
          continue;
        }
        if (top > line) break;
        found = entryKey(entry);
      }
      setCurrentKey(found);
    });
  }

  useEffect(findCurrent, [outline, desk]);

  // Puts the cursor at the start of a paragraph and brings it near the top.
  function jumpTo(pid: string) {
    if (!editor || editor.isDestroyed) return;
    let at = -1;
    editor.state.doc.descendants((node, pos) => {
      if (at >= 0) return false;
      if (node.attrs.pid === pid) {
        at = pos;
        return false;
      }
      return !node.isTextblock;
    });
    if (at < 0) return;
    editor.commands.setTextSelection(at + 1);
    editor.commands.focus(null, { scrollIntoView: false });
    requestAnimationFrame(() => {
      const page = deskPage.current;
      const shown = page?.querySelector(`[data-pid="${pid}"]`);
      if (!page || !shown) return;
      page.scrollTop +=
        shown.getBoundingClientRect().top - page.getBoundingClientRect().top - 24;
    });
  }

  // The hidden ID of the paragraph the cursor is in. Empty lines have none.
  function pidAtCursor(): string | null {
    if (!editor || editor.isDestroyed) return null;
    const block = editor.state.selection.$from.parent;
    return block.isTextblock ? block.attrs.pid ?? null : null;
  }

  function setBookmarks(next: Bookmarks) {
    if (!editor || editor.isDestroyed) return;
    editor.view.dispatch(editor.state.tr.setDocAttribute("bookmarks", next));
  }

  // Named one higher than the highest "Bookmark N" in the text. If the
  // paragraph has one already, you rename it instead.
  function addBookmark(pid: string) {
    if (!editor || editor.isDestroyed) return;
    const marks = bookmarksOf(editor.state.doc);
    if (marks[pid]) {
      startRename(pid);
      return;
    }
    setBookmarks({ ...marks, [pid]: nextBookmarkName(marks) });
  }

  function nextBookmarkName(marks: Bookmarks) {
    const live = liveBookmarkIds(editor!.state.doc);
    let highest = 0;
    for (const [id, name] of Object.entries(marks)) {
      const number = /^Bookmark (\d+)$/.exec(name);
      if (number && live.has(id)) highest = Math.max(highest, Number(number[1]));
    }
    return `Bookmark ${highest + 1}`;
  }

  // Bookmarks and highlights the selected text, in one undoable step.
  function addRangeBookmark() {
    if (!editor || editor.isDestroyed) return;
    const { from, to, empty } = editor.state.selection;
    if (empty || !editor.state.doc.textBetween(from, to, " ").trim()) return;
    const marks = bookmarksOf(editor.state.doc);
    const id = `bm-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const type = editor.state.schema.marks.bookmarkRange;
    editor.view.dispatch(
      editor.state.tr
        .addMark(from, to, type.create({ id, colour: "" }))
        .setDocAttribute("bookmarks", { ...marks, [id]: nextBookmarkName(marks) })
    );
    editor.commands.focus(null, { scrollIntoView: false });
  }

  // "" is the Accent colour.
  function setBookmarkColour(id: string, colour: string) {
    if (!editor || editor.isDestroyed) return;
    const tr = editor.state.tr;
    const type = editor.state.schema.marks.bookmarkRange;
    editor.state.doc.descendants((node, pos) => {
      if (!node.isText) return true;
      for (const m of node.marks) {
        if (m.type === type && m.attrs.id === id && m.attrs.colour !== colour) {
          tr.removeMark(pos, pos + node.nodeSize, m);
          tr.addMark(pos, pos + node.nodeSize, type.create({ id, colour }));
        }
      }
      return false;
    });
    editor.view.dispatch(tr);
    editor.commands.focus(null, { scrollIntoView: false });
  }

  // Takes you to the start of a bookmark's text, without selecting it.
  function jumpToBookmark(entry: OutlineEntry) {
    if (!editor || editor.isDestroyed) return;
    const at = isRangeId(entry.id) ? rangeStarts(editor.state.doc).get(entry.id) : undefined;
    if (at === undefined) return jumpTo(entry.pid);
    editor.commands.setTextSelection(at);
    editor.commands.focus(null, { scrollIntoView: false });
    requestAnimationFrame(() => {
      const page = deskPage.current;
      if (!page || editor.isDestroyed) return;
      page.scrollTop +=
        editor.view.coordsAtPos(at).top - page.getBoundingClientRect().top - 24;
    });
  }

  function removeBookmark(pid: string) {
    if (!editor || editor.isDestroyed) return;
    const { [pid]: _, ...rest } = bookmarksOf(editor.state.doc);
    const tr = editor.state.tr.setDocAttribute("bookmarks", rest);
    if (isRangeId(pid)) {
      editor.state.doc.descendants((node, at) => {
        if (!node.isText) return true;
        for (const m of node.marks) {
          if (m.type.name === "bookmarkRange" && m.attrs.id === pid) {
            tr.removeMark(at, at + node.nodeSize, m);
          }
        }
        return false;
      });
    }
    editor.view.dispatch(tr);
    // Back to the text, so Ctrl+Z can bring it back.
    editor.commands.focus(null, { scrollIntoView: false });
  }

  // Opens any folded headings the bookmark is under, then its name box.
  function startRename(pid: string) {
    if (!editor || editor.isDestroyed) return;
    const marks = bookmarksOf(editor.state.doc);
    if (!marks[pid]) return;
    const above: OutlineEntry[] = [];
    for (const entry of outlineRef.current) {
      if (entry.kind === "bookmark" && entry.id === pid) break;
      if (entry.kind !== "heading") continue;
      while (above.length && above[above.length - 1].level >= entry.level) above.pop();
      above.push(entry);
    }
    setFolded((old) => {
      const next = new Set(old);
      for (const entry of above) next.delete(entry.pid);
      return next;
    });
    setRenameText(marks[pid]);
    setMarkRenaming(pid);
  }

  // An empty name keeps the old one.
  function finishRename(keep: boolean) {
    const pid = markRenaming;
    setMarkRenaming(null);
    if (!pid || !keep || !editor || editor.isDestroyed) return;
    const name = renameText.trim();
    const marks = bookmarksOf(editor.state.doc);
    if (name && marks[pid] && name !== marks[pid]) {
      setBookmarks({ ...marks, [pid]: name });
    }
  }

  function toggleFold(pid: string) {
    setFolded((old) => {
      const next = new Set(old);
      if (!next.delete(pid)) next.add(pid);
      return next;
    });
  }

  function openMenu(event: React.MouseEvent) {
    if (!editor || editor.isDestroyed || !ready) return;
    const found = editor.view.posAtCoords({
      left: event.clientX,
      top: event.clientY,
    });
    // Outside the text, the usual menu shows.
    if (!found) return;
    event.preventDefault();
    const block = editor.state.doc.resolve(found.pos).parent;
    const pid: string | null = block.isTextblock ? block.attrs.pid ?? null : null;
    const fix = flagAt(editor.state, found.pos) ?? undefined;
    const inRange = editor.state.doc
      .resolve(found.pos)
      .marks()
      .find((m) => m.type.name === "bookmarkRange" && bookmarksOf(editor.state.doc)[m.attrs.id]);
    const look = deskLookSpan(found.pos) ?? undefined;
    setMenu({ x: event.clientX, y: event.clientY, pid, fix, bm: inRange?.attrs.id, look });
  }

  // Cut and Copy work as Ctrl+X and Ctrl+C do. Paste needs to read the
  // clipboard, which may not be allowed; Ctrl+V always works.
  async function menuPaste() {
    if (!editor || editor.isDestroyed) return;
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        if (item.types.includes("text/html")) {
          const html = await (await item.getType("text/html")).text();
          editor.view.pasteHTML(html);
          setMenu(null);
          return;
        }
      }
      editor.view.pasteText(await navigator.clipboard.readText());
      setMenu(null);
    } catch {
      setMenu((old) => old && { ...old, note: "Press Ctrl+V to paste." });
    }
  }

  // The menu closes on a click elsewhere, Esc, or scrolling.
  useEffect(() => {
    if (!menu) return;
    const close = (event: Event) => {
      if (event.target instanceof Node && menuBox.current?.contains(event.target)) return;
      setMenu(null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setMenu(null);
      }
    };
    window.addEventListener("mousedown", close, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("mousedown", close, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", key, true);
    };
  }, [menu]);
  const menuBox = useRef<HTMLDivElement>(null);

  // The toolbar's buttons. Each leaves the cursor in the text.
  const deskTools: {
    label: string;
    title: string;
    on?: boolean;
    run: () => void;
  }[] = editor
    ? [
        { label: "B", title: "Bold (Ctrl+B)", on: deskState?.bold,
          run: () => editor.chain().focus().toggleBold().run() },
        { label: "I", title: "Italic (Ctrl+I)", on: deskState?.italic,
          run: () => editor.chain().focus().toggleItalic().run() },
        { label: "H1", title: "Heading 1 (Ctrl+Alt+1)", on: deskState?.h1,
          run: () => editor.chain().focus().toggleHeading({ level: 1 }).run() },
        { label: "H2", title: "Heading 2 (Ctrl+Alt+2)", on: deskState?.h2,
          run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
        { label: "H3", title: "Heading 3 (Ctrl+Alt+3)", on: deskState?.h3,
          run: () => editor.chain().focus().toggleHeading({ level: 3 }).run() },
        { label: "\u201C Quote", title: "Block quote (Ctrl+Shift+B)", on: deskState?.quote,
          run: () => editor.chain().focus().toggleBlockquote().run() },
        { label: "\u2022 List", title: "Bulleted list (Ctrl+Shift+8)", on: deskState?.bullets,
          run: () => editor.chain().focus().toggleBulletList().run() },
        { label: "1. List", title: "Numbered list (Ctrl+Shift+7)", on: deskState?.numbers,
          run: () => editor.chain().focus().toggleOrderedList().run() },
        { label: "\u2726 Scene break", title: "Scene break (or type --- on an empty line)",
          run: () => editor.chain().focus().setHorizontalRule().run() },
      ]
    : [];

  // Puts the cursor and scroll back where you last were on this page: when WW
  // opens, when you switch to a Project, and when you come back from the
  // articles. A page with no past goes to the end of the text.
  useLayoutEffect(() => {
    if (!desk) {
      if (page.current) page.current.scrollTop = scrolls.current.articles;
      return;
    }
    if (!editor || editor.isDestroyed) return;
    const place = ready ? places.current[projectId] : undefined;
    placing.current = true;
    if (place) {
      const size = editor.state.doc.content.size;
      editor.commands.setTextSelection({
        from: Math.min(place.anchor, size),
        to: Math.min(place.head, size),
      });
      editor.commands.focus(null, { scrollIntoView: false });
    } else {
      editor.commands.focus("end");
    }
    const apply = () => {
      if (place && deskPage.current) deskPage.current.scrollTop = place.scroll;
    };
    apply();
    // Again once the page has been laid out.
    const frame = requestAnimationFrame(() => {
      apply();
      placing.current = false;
    });
    return () => {
      cancelAnimationFrame(frame);
      placing.current = false;
    };
  }, [editor, desk]);

  // Tells the page what to look for. With "from", it also goes to the first
  // match there or after.
  function runFind(options: FindOptions, from?: number) {
    if (!editor || editor.isDestroyed) return;
    editor.view.dispatch(editor.state.tr.setMeta(findKey, options));
    setFindNote("");
    if (from !== undefined) goToMatch(1, from);
  }

  // Selects the next or previous match, going round from the end to the start.
  function goToMatch(direction: 1 | -1, from?: number) {
    if (!editor || editor.isDestroyed) return;
    const matches = findKey.getState(editor.state)?.matches ?? [];
    if (!matches.length) return;
    const { selection } = editor.state;
    const start = from ?? selection.to;
    const match =
      direction === 1
        ? matches.find((m) => m.from >= start) ?? matches[0]
        : [...matches].reverse().find((m) => m.to <= selection.from) ??
          matches[matches.length - 1];
    editor.view.dispatch(
      editor.state.tr.setSelection(
        TextSelection.create(editor.state.doc, match.from, match.to)
      )
    );
    // Scrolled to, if it's out of sight, once it's drawn.
    requestAnimationFrame(() => {
      const page = deskPage.current;
      const shown = page?.querySelector(".find-current");
      if (!page || !shown) return;
      const box = shown.getBoundingClientRect();
      const view = page.getBoundingClientRect();
      if (box.top < view.top || box.bottom > view.bottom) {
        shown.scrollIntoView({ block: "center" });
      }
    });
  }

  // Ctrl+F: Find and Replace together. Selected text, if short, is looked for.
  function openFind(replace: boolean) {
    if (!editor || editor.isDestroyed) return;
    const { from, to, empty } = editor.state.selection;
    const picked = editor.state.doc.textBetween(from, to, "\n", "\n");
    const query =
      !empty && picked.length <= 100 && !picked.includes("\n") ? picked : findText;
    setFindText(query);
    // Find and Replace always open together now.
    void replace;
    setFinding("replace");
    runFind({ query, matchCase, wholeWords }, from);
    setFindFocus((n) => n + 1);
  }

  // Straight away, so nothing more typed lands in the text.
  useLayoutEffect(() => {
    if (!findFocus) return;
    findInput.current?.focus();
    findInput.current?.select();
  }, [findFocus]);

  // The cursor stays on the match you were at.
  function closeFind() {
    setFinding(null);
    setFindNote("");
    runFind({ query: "", matchCase, wholeWords });
    editor?.commands.focus();
  }

  // Replaces the selected match and goes to the next. If no match is
  // selected, it only goes to the next.
  function replaceOne() {
    if (!editor || editor.isDestroyed) return;
    const matches = findKey.getState(editor.state)?.matches ?? [];
    const match = matches.find((m) => isOn(m, editor.state));
    if (!match) {
      goToMatch(1);
      return;
    }
    const tr = editor.state.tr;
    if (replaceText) tr.insertText(replaceText, match.from, match.to);
    else tr.delete(match.from, match.to);
    const end = match.from + replaceText.length;
    tr.setSelection(TextSelection.create(tr.doc, end));
    editor.view.dispatch(tr);
    goToMatch(1, end);
  }

  // Every match at once. One Ctrl+Z (in the text) puts them all back.
  function replaceAll() {
    if (!editor || editor.isDestroyed) return;
    const matches = findKey.getState(editor.state)?.matches ?? [];
    if (!matches.length) return;
    const tr = editor.state.tr;
    for (const m of [...matches].reverse()) {
      if (replaceText) tr.insertText(replaceText, m.from, m.to);
      else tr.delete(m.from, m.to);
    }
    editor.view.dispatch(tr);
    const n = matches.length;
    setFindNote(`Replaced ${n.toLocaleString()} ${n === 1 ? "match" : "matches"}`);
  }

  // A new page (another Project) gets the search that's showing.
  useEffect(() => {
    if (finding && editor && !editor.isDestroyed) {
      runFind({ query: findText, matchCase, wholeWords });
    }
  }, [editor]);

  // Ctrl+F, F3, Shift+F3 and Esc, while the Desk shows.
  const findKeys = useRef<(event: KeyboardEvent) => void>(() => {});
  findKeys.current = (event) => {
    if (!desk || !ready || busy || document.querySelector("dialog[open]")) return;
    // Typing a Note: these keys aren't for the page.
    if (document.activeElement?.closest(".scratchpad")) return;
    if (event.altKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey && !event.shiftKey && key === "f") {
      event.preventDefault();
      openFind(true);
    } else if (
      event.ctrlKey &&
      (key === "z" || key === "y") &&
      document.activeElement?.closest(".desk-outline") &&
      !(document.activeElement instanceof HTMLInputElement)
    ) {
      // Ctrl+Z and Ctrl+Y on the Outline list undo and redo in the text.
      event.preventDefault();
      const redo = key === "y" || event.shiftKey;
      if (editor && !editor.isDestroyed) {
        if (redo) editor.commands.redo();
        else editor.commands.undo();
      }
    } else if (event.ctrlKey && !event.shiftKey && key === "d") {
      // Ctrl+D, as in a web browser.
      event.preventDefault();
      if (editor && !editor.isDestroyed && !editor.state.selection.empty) {
        addRangeBookmark();
      } else {
        const pid = pidAtCursor();
        if (pid) addBookmark(pid);
      }
    } else if (!event.ctrlKey && event.key === "F3") {
      event.preventDefault();
      if (finding && findText) goToMatch(event.shiftKey ? -1 : 1);
      else openFind(false);
    } else if (event.key === "Escape" && finding && !document.querySelector(".char-picker, .word-lookup")) {
      // Only the find bar closes, not a side panel as well.
      event.preventDefault();
      event.stopImmediatePropagation();
      closeFind();
    }
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => findKeys.current(event);
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);

  function toggleDesk() {
    // A message about the last Project or backup doesn't follow you around.
    setBackupNote("");
    // Not while something is being copied, or a box is up.
    if (busy || document.querySelector("dialog[open]")) return;
    if (desk) {
      notePlace();
      flushDeskNow();
    } else {
      scrolls.current.articles = page.current?.scrollTop ?? 0;
    }
    setDesk(!desk);
  }

  // From Help: the Welcome card again, where you are.
  function showWelcome() {
    setHelpOpen(false);
    setWelcome(true);
  }

  // A guided tour, from Help. It takes you to its page first; it only points,
  // and nothing in the Project changes. Steps with nothing to point at are left
  // out, and an empty page (no articles, no maps) gets its own short tour that
  // points at the New button.
  function startTour(id: string) {
    const t = TOURS.find((t) => t.id === id);
    if (!t || tour) return;
    setHelpOpen(false);
    if (t.page === "desk" || t.page === "scratchpad") {
      if (!desk) toggleDesk();
    } else {
      goToFeature(t.page);
    }
    const padWas = padOpen;
    if (t.steps[0]?.pad) setPadOpen(true);
    // Once the page is showing, see what there is to point at.
    setTimeout(() => {
      const empty = !!t.empty && !findShowing(t.empty.when);
      const steps = (empty ? t.empty!.steps : t.steps).filter(
        (s) => !s.optional || findShowing(s.target)
      );
      setTour({ name: t.name, steps, step: 0, padWas });
    }, 250);
  }

  // From the Feature Panel: one of the Worldbuilding features, as you last
  // left it. A different feature starts at the top of the page.
  function goToFeature(
    view: "articles" | "gallery" | "calendars" | "timelines" | "bloodlines" | "maps" | "trash" | "search" | "settings"
  ) {
    if (busy || document.querySelector("dialog[open]")) return;
    // A message about the last Project or backup doesn't follow you around.
    setBackupNote("");
    const current = inSettings
      ? "settings"
      : inTrash
      ? "trash"
      : inSearch
        ? "search"
        : inGallery
        ? "gallery"
        : inCalendars
          ? "calendars"
          : inTimelines
            ? "timelines"
            : inBloodlines
              ? "bloodlines"
              : inMaps
                ? "maps"
                : "articles";
    // Where the Trash's Return button goes back to.
    const from = desk ? "desk" : current;
    if (desk) {
      notePlace();
      flushDeskNow();
      setDesk(false);
    }
    if (view === current) return;
    scrolls.current.articles = 0;
    page.current?.scrollTo(0, 0);
    if (view === "gallery") return openGallery();
    if (view === "trash") {
      setInSettings(false);
      setTrashFrom(from === "trash" || from === "settings" ? "articles" : from);
      return switchView(true);
    }
    if (inTrash) switchView(false);
    // After switchView, which leaves Settings.
    setInSettings(view === "settings");
    setInSearch(view === "search");
    setInGallery(false);
    setImageNote("");
    setInCalendars(view === "calendars");
    setInTimelines(view === "timelines");
    setInBloodlines(view === "bloodlines");
    setInMaps(view === "maps");
  }

  // The app-wide Back button. Each step is a place: the Desk or Worldbuilding,
  // which page, and what's open on it. Going somewhere new adds the place you
  // left; Back takes you to the last one. A new Project starts afresh.
  type Place = {
    desk: boolean;
    view: "articles" | "gallery" | "calendars" | "timelines" | "bloodlines" | "maps" | "trash" | "search" | "settings";
    article: string | null;
    calendar: string | null;
    timeline: string | null;
    bloodline: string | null;
    map: string | null;
    searchPart: SearchState["module"];
    binned: string | null;
    binnedEvent: string | null;
    binnedCard: string | null;
  };
  const place: Place = {
    desk,
    view: inSettings
      ? "settings"
      : inTrash
      ? "trash"
      : inSearch
        ? "search"
        : inGallery
          ? "gallery"
          : inCalendars
            ? "calendars"
            : inTimelines
              ? "timelines"
              : inBloodlines
                ? "bloodlines"
                : inMaps
                  ? "maps"
                  : "articles",
    article: openId,
    calendar: calendarId,
    timeline: timelineId,
    bloodline: bloodlineId,
    map: mapId,
    searchPart: searchState.module,
    binned,
    binnedEvent,
    binnedCard,
  };
  const placeKey = JSON.stringify(place);
  const backSteps = useRef<Place[]>([]);
  const lastPlace = useRef<Place | null>(null);
  // The place Back is taking you to, so arriving there isn't a new step.
  const arriving = useRef<string | null>(null);
  const [canBack, setCanBack] = useState(false);
  useEffect(() => {
    backSteps.current = [];
    lastPlace.current = null;
    setCanBack(false);
  }, [projectId]);
  useEffect(() => {
    if (!ready) return;
    const was = lastPlace.current;
    lastPlace.current = place;
    const back = arriving.current === placeKey;
    arriving.current = null;
    if (!was || back) return;
    // A page picking its first calendar, Timeline, Bloodline or map by itself
    // is the same step, not a new one.
    const firstPick = (["calendar", "timeline", "bloodline", "map"] as const).some(
      (k) =>
        was[k] === null &&
        place[k] !== null &&
        JSON.stringify({ ...was, [k]: place[k] }) === placeKey
    );
    if (firstPick) return;
    backSteps.current.push(was);
    if (backSteps.current.length > 100) backSteps.current.shift();
    setCanBack(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, placeKey]);

  // Whether a place can still be shown: nothing in it has been deleted, or
  // moved in or out of the Trash, since.
  function stillThere(p: Place) {
    const article = p.article && articles.find((a) => a.id === p.article);
    if (p.view === "trash") {
      if (p.article && !(article && article.deleted_at)) return false;
      if (p.binned && !pictures.some((x) => x.id === p.binned && x.deleted_at)) return false;
      if (p.binnedEvent && !timelineEvents.some((x) => x.id === p.binnedEvent && x.deleted_at)) return false;
      if (p.binnedCard && !bloodlineCards.some((x) => x.id === p.binnedCard && x.deleted_at)) return false;
      return true;
    }
    if (p.view === "articles" && p.article && !(article && !article.deleted_at)) return false;
    if (p.view === "calendars" && p.calendar && !calendars.some((x) => x.id === p.calendar)) return false;
    if (p.view === "timelines" && p.timeline && !timelines.some((x) => x.id === p.timeline)) return false;
    if (p.view === "bloodlines" && p.bloodline && !bloodlines.some((x) => x.id === p.bloodline)) return false;
    if (p.view === "maps" && p.map && !maps.some((x) => x.id === p.map)) return false;
    return true;
  }

  function goBack() {
    if (!ready || busy || document.querySelector("dialog[open]")) return;
    let to: Place | undefined;
    while ((to = backSteps.current.pop()) && !stillThere(to));
    setCanBack(backSteps.current.length > 0);
    if (!to) return;
    setBackupNote("");
    // Ids of things that have gone since are left alone.
    const live = <T extends { id: string }>(id: string | null, list: T[]) =>
      id && list.some((x) => x.id === id) ? id : null;
    const article =
      to.article && articles.some((a) => a.id === to!.article && !a.deleted_at === (to!.view !== "trash"))
        ? to.article
        : to.view === "articles" || to.view === "trash"
          ? null
          : openId;
    const target: Place = {
      ...to,
      article,
      calendar: live(to.calendar, calendars) ?? calendarId,
      timeline: live(to.timeline, timelines) ?? timelineId,
      bloodline: live(to.bloodline, bloodlines) ?? bloodlineId,
      map: live(to.map, maps) ?? mapId,
    };
    arriving.current = JSON.stringify(target);
    if (target.desk !== desk) {
      if (desk) {
        notePlace();
        flushDeskNow();
      } else {
        scrolls.current.articles = page.current?.scrollTop ?? 0;
      }
      setDesk(target.desk);
    }
    if (target.view !== place.view) {
      scrolls.current.articles = 0;
      page.current?.scrollTo(0, 0);
    }
    setInTrash(target.view === "trash");
    show(target.article);
    setInSettings(target.view === "settings");
    setInSearch(target.view === "search");
    setInGallery(target.view === "gallery");
    setInCalendars(target.view === "calendars");
    setInTimelines(target.view === "timelines");
    setInBloodlines(target.view === "bloodlines");
    setInMaps(target.view === "maps");
    setCalendarId(target.calendar);
    setTimelineId(target.timeline);
    setBloodlineId(target.bloodline);
    setMapId(target.map);
    setSearchState((s) => ({ ...s, module: target.searchPart }));
    setBinned(target.binned);
    setBinnedEvent(target.binnedEvent);
    setBinnedCard(target.binnedCard);
  }

  // Ctrl+comma opens the Settings page. The listener always calls the latest.
  const settingsKey = useRef(() => goToFeature("settings"));
  settingsKey.current = () => {
    setPanelOpen(false);
    goToFeature("settings");
  };
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || event.key !== ",") return;
      event.preventDefault();
      settingsKey.current();
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);

  // Ctrl+Backspace (when not typing in a box, where it deletes a word) and the
  // mouse's back button. The listeners always call the latest goBack.
  const backKey = useRef(goBack);
  backKey.current = goBack;
  useEffect(() => {
    const typing = () => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return false;
      // A box on a page that's tucked away (such as the Desk while you're in
      // Settings) can keep the focus without being typed in.
      if (!el.checkVisibility()) return false;
      // Drop-downs aren't typed in, so Back still works after using one.
      if (el.isContentEditable || el instanceof HTMLTextAreaElement) return true;
      return (
        el instanceof HTMLInputElement &&
        !["button", "checkbox", "radio", "range", "color", "file", "submit", "reset"].includes(el.type)
      );
    };
    function key(event: KeyboardEvent) {
      if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || event.key !== "Backspace") return;
      if (typing()) return;
      event.preventDefault();
      backKey.current();
    }
    // Stops the window doing anything of its own with the side buttons.
    function down(event: MouseEvent) {
      if (event.button === 3 || event.button === 4) event.preventDefault();
    }
    function up(event: MouseEvent) {
      if (event.button !== 3) return;
      event.preventDefault();
      backKey.current();
    }
    window.addEventListener("keydown", key, true);
    window.addEventListener("mousedown", down, true);
    window.addEventListener("mouseup", up, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("mousedown", down, true);
      window.removeEventListener("mouseup", up, true);
    };
  }, []);

  // Ctrl+Tab. The listener always calls the latest version of the function.
  const toggleKey = useRef(toggleDesk);
  toggleKey.current = toggleDesk;
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.ctrlKey && !event.altKey && !event.metaKey && event.key === "Tab") {
        event.preventDefault();
        toggleKey.current();
      }
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);

  // Help and the Welcome card: "Open the example Project". There is only ever
  // one: if it is still there, a box asks whether to open it as it is or start
  // fresh. A fresh copy is called "Example Project" and opens at its first
  // Article (which says it's safe to experiment).
  const makingExample = useRef(false);
  const [exampleAsk, setExampleAsk] = useState<{ id: string; name: string } | null>(null);
  function openExample() {
    if (makingExample.current || busy) return;
    setHelpOpen(false);
    getSetting(EXAMPLE_PROJECT)
      .then((id) => {
        const old = projects.find((p) => p.id === id);
        if (old) setExampleAsk({ id: old.id, name: old.name });
        else makeExample(null);
      })
      .catch((e) => setError(String(e)));
  }

  // Makes a fresh copy of the example Project, deleting the old one first if
  // asked to, and reloads the page there.
  function makeExample(replacing: string | null) {
    setExampleAsk(null);
    if (makingExample.current || busy) return;
    makingExample.current = true;
    if (desk) {
      notePlace();
      flushDeskNow();
    }
    // An Article's fields as saved, with these values filled in: a person's,
    // or a plain Article's (with a Start / End pair if one is named).
    const fieldsFor = (kind: "person" | "thing", values: Record<string, string>, pair?: string) => {
      const plain = { type: ARTICLE } as Article;
      if (kind === "person") plain.fields = JSON.stringify(personFields());
      else {
        const dates: Field[] = pair
          ? [
              { key: "Born", name: "Born", value: "", suggestion: "Born", pair },
              { key: "Died", name: "Died", value: "", suggestion: "Died" },
            ]
          : [];
        plain.fields = JSON.stringify([...suggestedFields(ARTICLE), ...dates]);
      }
      return JSON.stringify(
        fieldsOf(plain).map((f) => (f.suggestion && f.suggestion in values ? { ...f, value: values[f.suggestion] } : f))
      );
    };
    const storeImage = (project: string, id: string, bytes: Uint8Array) =>
      invoke<string>("paste_image", bytes, { headers: { project, id } });
    queue = queue
      .then(async () => {
        if (replacing) {
          // Articles go first, because they belong to the Project. The rest
          // goes with the Project.
          await db.execute("DELETE FROM articles WHERE project_id = $1", [replacing]);
          await db.execute("DELETE FROM projects WHERE id = $1", [replacing]);
          await invoke("delete_project_images", { project: replacing }).catch(() => {});
        }
        const names = (await db.select<{ name: string }[]>("SELECT name FROM projects")).map((r) => r.name);
        let name = "Example Project";
        for (let n = 2; names.includes(name); n++) name = `Example Project ${n}`;
        const made = await buildExampleProject((sql, values) => db.execute(sql, values), name, fieldsFor, storeImage);
        const view: ViewPlace = { article: made.about, gallery: false };
        await setSetting(`lastview:${made.project}`, JSON.stringify(view));
        await setSetting("currentProject", made.project);
        await setSetting(EXAMPLE_PROJECT, made.project);
        // Opens in Worldbuilding, at that Article, rather than on the Desk.
        sessionStorage.setItem(START_IN_WORLDBUILDING, "1");
        window.location.reload();
      })
      .catch((e) => {
        makingExample.current = false;
        setError(`Couldn't make the example Project: ${e}`);
      });
  }

  useEffect(() => {
    (opening ??= openDatabase())
      .then(async (loaded) => {
        setProjects(loaded.projects);
        setProjectId(loaded.current);
        setArticles(loaded.articles);
        setLinks(loaded.links);
        setFamily(loaded.family);
        setNames(loaded.names);
        setPictures(loaded.pictures);
        setPlaced(loaded.placed);
        setCalendars(loaded.calendars);
        setTimelines(loaded.timelines);
        setTimelineEvents(loaded.timelineEvents);
        setEventLinks(loaded.eventLinks);
        setEventRelations(loaded.eventRelations);
        setBloodlines(loaded.bloodlines);
        setBloodlineCards(loaded.bloodlineCards);
        setBloodlineLines(loaded.bloodlineLines);
        setGroupNames(loaded.groupNames);
        setMaps(loaded.maps);
        setPins(loaded.pins);
        setPinTypes(loaded.pinTypes);
        setMapLabels(loaded.mapLabels);
        setCategories(loaded.categories);
        setPicCats(loaded.picCategories);
        desks.current = Object.fromEntries(
          loaded.desks.map((d) => [d.project_id, d.content])
        );
        setPads(
          Object.fromEntries(
            loaded.pads.map((d) => [d.project_id, readNotes(d.notes)])
          )
        );
        setWordLists(
          Object.fromEntries(
            loaded.wordLists.map((d) => [d.project_id, readWords(d.words)])
          )
        );
        places.current = Object.fromEntries(
          loaded.places.flatMap((r) => {
            try {
              return [[r.key.slice("deskpos:".length), JSON.parse(r.value)]];
            } catch {
              return [];
            }
          })
        );
        setBackupWords(
          Object.fromEntries(
            loaded.backupWords.map((r) => [
              r.key.slice("backupwords:".length),
              Number(r.value) || 0,
            ])
          )
        );
        views.current = Object.fromEntries(
          loaded.views.flatMap((r) => {
            try {
              return [[r.key.slice("lastview:".length), JSON.parse(r.value)]];
            } catch {
              return [];
            }
          })
        );
        const start = startView(loaded.current, loaded.articles);
        setOpenId(start.article);
        setInGallery(start.gallery);
        setInCalendars(!!start.calendars);
        setCalendarId(start.calendar ?? null);
        setInTimelines(!!start.timelines);
        setTimelineId(start.timeline ?? null);
        setInBloodlines(!!start.bloodlines);
        setBloodlineId(start.bloodline ?? null);
        setInMaps(!!start.maps);
        setMapId(start.map ?? null);
        // The very first start shows the Welcome card. It is marked as seen at
        // once, so it never comes back by itself.
        const firstStart = !(await getSetting(WELCOME_SEEN));
        if (firstStart) await setSetting(WELCOME_SEEN, "1");
        // Read once: the test build runs this twice, and the second run must
        // still know (or a quote shows over the example Project).
        if (startedInWorld === undefined) {
          startedInWorld = sessionStorage.getItem(START_IN_WORLDBUILDING);
          sessionStorage.removeItem(START_IN_WORLDBUILDING);
        }
        const toWorld = startedInWorld;
        if (toWorld) setDesk(false);
        if (firstStart) setWelcome(true);
        // Every later start shows a random quote, never the last one again.
        // Not when the page reloads into the example Project.
        const on = (await getSetting(QUOTES_ON)) !== "0";
        setQuotesOn(on);
        if (!firstStart && !toWorld && on && QUOTES.length) {
          const last = Number(await getSetting(LAST_QUOTE));
          let pick = Math.floor(Math.random() * QUOTES.length);
          if (pick === last && QUOTES.length > 1)
            pick = (pick + 1 + Math.floor(Math.random() * (QUOTES.length - 1))) % QUOTES.length;
          setQuote(pick);
          setSetting(LAST_QUOTE, String(pick));
        }
        setReady(true);
      })
      .catch((e) => setError(String(e)));
  }, []);

  // Remembers what's open in Worldbuilding, for next time. Not the Trash: WW
  // goes back to the article you were in before it. Not an edit, so no backup.
  useEffect(() => {
    if (!ready || inTrash || inSettings) return;
    const view: ViewPlace = {
      article: openId,
      gallery: inGallery,
      calendars: inCalendars,
      calendar: inCalendars ? calendarId : null,
      timelines: inTimelines,
      timeline: inTimelines ? timelineId : null,
      bloodlines: inBloodlines,
      // Kept while elsewhere, so Bloodlines reopens on the same one.
      bloodline: bloodlineId,
      maps: inMaps,
      map: mapId,
    };
    const last = views.current[projectId];
    if (
      last &&
      last.article === view.article &&
      last.gallery === view.gallery &&
      !!last.calendars === view.calendars &&
      (last.calendar ?? null) === view.calendar &&
      !!last.timelines === view.timelines &&
      (last.timeline ?? null) === view.timeline &&
      !!last.bloodlines === view.bloodlines &&
      (last.bloodline ?? null) === view.bloodline &&
      !!last.maps === view.maps &&
      (last.map ?? null) === view.map
    ) {
      return;
    }
    views.current[projectId] = view;
    const id = projectId;
    queue = queue
      .then(() =>
        db.execute(
          `INSERT OR REPLACE INTO settings (key, value)
           SELECT $1, $2 WHERE EXISTS (SELECT 1 FROM projects WHERE id = $3)`,
          [`lastview:${id}`, JSON.stringify(view), id]
        )
      )
      .catch((e) => setError(String(e)));
  }, [
    ready,
    projectId,
    openId,
    inGallery,
    inTrash,
    inSettings,
    inCalendars,
    calendarId,
    inTimelines,
    timelineId,
    inBloodlines,
    bloodlineId,
    inMaps,
    mapId,
  ]);

  // Files dragged onto the window from outside.
  useEffect(() => {
    const listening = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "enter") {
        // No paths means it isn't files, e.g. a thumbnail dragged about.
        setDragging(payload.paths.length > 0);
      } else if (payload.type === "leave") {
        setDragging(false);
      } else if (payload.type === "drop") {
        setDragging(false);
        if (payload.paths.length) {
          receive.current?.(payload.paths.map(fromPath));
        }
      }
    });
    return () => {
      listening.then((stop) => stop());
    };
  }, []);

  // Ctrl+V.
  useEffect(() => {
    function paste(event: ClipboardEvent) {
      const data = event.clipboardData;
      const files = Array.from(data?.files ?? []);
      if (!files.length) return;
      // While typing, text wins if the clipboard holds both.
      const target = event.target as HTMLElement;
      const typing = target.matches?.("input:not([readonly]), textarea:not([readonly])");
      if (typing && data!.types.includes("text/plain")) return;
      if (receive.current?.(files.map(fromClipboard))) event.preventDefault();
    }
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, []);

  // Also backs up now and then while Wyrdwright is open.
  useEffect(() => {
    const timer = setInterval(() => {
      backUpIfChanged().catch((e) =>
        setBackupNote(`Automatic backup failed: ${e}`)
      );
    }, backupEvery * 60 * 1000);
    return () => clearInterval(timer);
  }, [backupEvery]);

  useEffect(() => {
    const listening = getCurrentWindow().onCloseRequested(async (event) => {
      // After a failed backup, closing a second time just closes.
      if (closeBackupFailed) return;
      if (closing) {
        event.preventDefault();
        return;
      }
      closing = true;
      try {
        await backUpIfChanged();
      } catch (e) {
        event.preventDefault();
        closeBackupFailed = true;
        setBackupNote(
          `Backup failed: ${e}. Close again to quit without a backup.`
        );
      }
      closing = false;
    });
    return () => {
      listening.then((stop) => stop());
    };
  }, []);

  // "changedProject" is the one that will need a new backup.
  function save(
    sql: string,
    values: (string | number | null)[],
    changedProject = projectId
  ) {
    saveAll([[sql, values]], changedProject);
  }

  // Runs in order, and stops at the first failure.
  function saveAll(
    statements: [string, (string | number | null)[]][],
    changedProject = projectId
  ) {
    if (clean.delete(changedProject)) {
      queue = queue
        .then(() =>
          db.execute("DELETE FROM settings WHERE key = $1", [
            `backedUp:${changedProject}`,
          ])
        )
        .catch((e) => setError(String(e)));
    }
    queue = queue
      .then(async () => {
        for (const [sql, values] of statements) await db.execute(sql, values);
      })
      .catch((e) => setError(String(e)));
  }

  function insertName(entry: NameLink) {
    save("INSERT INTO name_links (id, article_id, name) VALUES ($1, $2, $3)", [
      entry.id,
      entry.article_id,
      entry.name,
    ]);
    setNames((list) => [...list, entry]);
  }

  function removeName(entry: NameLink) {
    save("DELETE FROM name_links WHERE id = $1", [entry.id]);
    setNames((list) => list.filter((n) => n.id !== entry.id));
  }

  function insertPlaced(entry: ArticleImage) {
    save(
      "INSERT INTO article_images (id, article_id, image_id, is_main, caption, tags) VALUES ($1, $2, $3, $4, $5, $6)",
      [
        entry.id,
        entry.article_id,
        entry.image_id,
        entry.is_main,
        entry.caption,
        entry.tags,
      ]
    );
    setPlaced((list) => [...list, entry]);
  }

  // False while the image is in the Trash, which hides it from every article.
  const isShown = (entry: ArticleImage) =>
    !pictures.find((p) => p.id === entry.image_id)?.deleted_at;

  // Copies images into the Project: those given, or else files you choose. Given
  // an article, puts them in it too; without one, they just go in the Gallery.
  async function addImages(article?: Article, given?: Incoming[]) {
    const owner = article?.project_id ?? projectId;
    setImageNote("");
    setAdding(true);
    const problems: string[] = [];
    try {
      const incoming =
        given ??
        (
          (await openDialog({
            multiple: true,
            title: "Choose images",
            filters: [
              { name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] },
            ],
          })) ?? []
        ).map(fromPath);
      // Kept up to date here, because the screen's lists lag behind in a loop.
      const library = pictures.filter(
        (p) => p.project_id === owner
      );
      const here = placed.filter(
        (p) => p.article_id === article?.id && isShown(p)
      );
      for (const { name, store } of incoming) {
        let file: string;
        try {
          // Gives back the existing copy if this exact file is already stored.
          file = await store(owner, crypto.randomUUID());
        } catch (e) {
          problems.push(`Couldn't add ${name}: ${e}.`);
          continue;
        }
        let picture = library.find((p) => p.file === file);
        if (!picture) {
          picture = {
            id: crypto.randomUUID(),
            project_id: owner,
            file,
            name,
            caption: "",
            tags: "",
            deleted_at: null,
            // Added in the Gallery while a category is shown: it goes in that.
            category: !article && inGallery && galleryCat ? galleryCat : null,
          };
          library.push(picture);
          save(
            "INSERT INTO images (id, project_id, file, name, category) VALUES ($1, $2, $3, $4, $5)",
            [picture.id, picture.project_id, picture.file, picture.name, picture.category ?? null],
            owner
          );
          const added = picture;
          setPictures((list) => [...list, added]);
        } else if (picture.deleted_at) {
          problems.push(`${name} is in the Trash. Restore it from there.`);
          continue;
        } else if (!article) {
          problems.push(`${name} is already in the Gallery.`);
        }
        if (!article) continue;
        const { id } = picture;
        if (here.some((p) => p.image_id === id)) {
          problems.push(`${name} is already in this article.`);
          continue;
        }
        const entry = {
          id: crypto.randomUUID(),
          article_id: article.id,
          image_id: id,
          // An article's first image starts as its main one.
          is_main: here.length ? 0 : 1,
          caption: "",
          tags: "",
        };
        here.push(entry);
        insertPlaced(entry);
        setRemovedImages((list) => list.filter((p) => p.image_id !== id));
      }
    } catch (e) {
      problems.push(`Couldn't add images: ${e}`);
    } finally {
      setImageNote(problems.join(" "));
      setAdding(false);
    }
  }

  // One image for an Event's Card: chosen from your files, added to the Gallery
  // (or the copy already there reused). Gives back its ID, or null.
  async function pickCardImage(): Promise<string | null> {
    return (await pickImage("Choose an image for the Card"))?.id ?? null;
  }

  // Asks for an image file and adds it to the Gallery (or finds it there).
  async function pickImage(title: string): Promise<{ id: string; name: string } | null> {
    try {
      const path = await openDialog({
        multiple: false,
        title,
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
      });
      if (typeof path !== "string") return null;
      const { name, store } = fromPath(path);
      const file = await store(projectId, crypto.randomUUID());
      const found = pictures.find((p) => p.project_id === projectId && p.file === file);
      if (found?.deleted_at) {
        setError(`${name} is in the Trash. Restore it from there first.`);
        return null;
      }
      if (found) return { id: found.id, name: found.name };
      const picture: Picture = {
        id: crypto.randomUUID(),
        project_id: projectId,
        file,
        name,
        caption: "",
        tags: "",
        deleted_at: null,
      };
      save("INSERT INTO images (id, project_id, file, name) VALUES ($1, $2, $3, $4)", [
        picture.id,
        picture.project_id,
        picture.file,
        picture.name,
      ]);
      setPictures((list) => [...list, picture]);
      return { id: picture.id, name: picture.name };
    } catch (e) {
      setError(`Couldn't add the image: ${e}`);
      return null;
    }
  }

  // Puts images the Project already has into the article.
  function addFromGallery(article: Article, ids: string[]) {
    let first = !placed.some((p) => p.article_id === article.id && isShown(p));
    for (const image_id of ids) {
      insertPlaced({
        id: crypto.randomUUID(),
        article_id: article.id,
        image_id,
        // An article's first image starts as its main one.
        is_main: first ? 1 : 0,
        caption: "",
        tags: "",
      });
      first = false;
    }
    setRemovedImages((list) => list.filter((p) => !ids.includes(p.image_id)));
    setImageNote("");
    setPicks(null);
  }

  // The general caption and tags, shown with the image everywhere.
  function describePicture(id: string, part: "name" | "caption" | "tags", value: string) {
    save(`UPDATE images SET ${part} = $1 WHERE id = $2`, [value, id]);
    setPictures((list) =>
      list.map((p) => (p.id === id ? { ...p, [part]: value } : p))
    );
  }

  function describeImage(id: string, part: "caption" | "tags", value: string) {
    save(`UPDATE article_images SET ${part} = $1 WHERE id = $2`, [value, id]);
    setPlaced((list) =>
      list.map((p) => (p.id === id ? { ...p, [part]: value } : p))
    );
  }

  // An article has one main image or none, so "id" may be null.
  function setMainImage(articleId: string, id: string | null) {
    save(
      "UPDATE article_images SET is_main = CASE WHEN id = $1 THEN 1 ELSE 0 END WHERE article_id = $2",
      [id, articleId]
    );
    setPlaced((list) =>
      list.map((p) =>
        p.article_id === articleId ? { ...p, is_main: p.id === id ? 1 : 0 } : p
      )
    );
  }

  // Takes an image out of the article. The Project keeps its copy.
  function removeImage(entry: ArticleImage) {
    save("DELETE FROM article_images WHERE id = $1", [entry.id]);
    setPlaced((list) => list.filter((p) => p.id !== entry.id));
    setRemovedImages((list) => [...list, entry]);
    setImageNote("");
  }

  function undoImage(entry: ArticleImage) {
    // Also brings it back from the Trash, if "Delete from Gallery?" was ticked.
    if (pictures.find((p) => p.id === entry.image_id)?.deleted_at) {
      restorePicture(entry.image_id);
    }
    // It's the main image again unless another has taken over.
    const taken = placed.some(
      (p) => p.article_id === entry.article_id && p.is_main && isShown(p)
    );
    insertPlaced({ ...entry, is_main: taken ? 0 : entry.is_main });
    setRemovedImages((list) => list.filter((p) => p.id !== entry.id));
  }

  function setPictureDeleted(id: string, deletedAt: string | null) {
    save("UPDATE images SET deleted_at = $1 WHERE id = $2", [deletedAt, id]);
    setPictures((list) =>
      list.map((p) => (p.id === id ? { ...p, deleted_at: deletedAt } : p))
    );
  }

  const trashPicture = (id: string) =>
    setPictureDeleted(id, new Date().toISOString());

  // How many articles and Event Cards (Trash included) show an image.
  function picturePlaces(id: string) {
    const articles = new Set(
      placed.filter((p) => p.image_id === id).map((p) => p.article_id)
    ).size;
    const cards = timelineEvents.filter((e) => e.image_id === id).length;
    const onMaps = maps.filter((m) => m.image_id === id).length;
    return { articles, cards, maps: onMaps };
  }

  // From the Gallery: straight to the Trash, unless any are in use.
  function askTrashPictures(ids: string[], done: () => void = () => {}) {
    if (ids.some((id) => { const n = picturePlaces(id); return n.articles + n.cards + n.maps > 0; })) {
      setTrashAsk({ ids, done });
      return;
    }
    ids.forEach(trashPicture);
    done();
  }

  // Brings an image back from the Trash. Where an article has since gained
  // another main image, this one returns as an ordinary image.
  function restorePicture(id: string) {
    const overtaken = placed.filter(
      (entry) =>
        entry.image_id === id &&
        entry.is_main &&
        placed.some(
          (p) =>
            p.article_id === entry.article_id &&
            p.image_id !== id &&
            p.is_main &&
            isShown(p)
        )
    );
    for (const entry of overtaken) {
      save("UPDATE article_images SET is_main = 0 WHERE id = $1", [entry.id]);
    }
    setPlaced((list) =>
      list.map((p) =>
        overtaken.some((o) => o.id === p.id) ? { ...p, is_main: 0 } : p
      )
    );
    setPictureDeleted(id, null);
  }

  // Removes an image for good: from every article, and its file.
  async function deletePicture(picture: Picture) {
    const { id, project_id, file } = picture;
    setDooming(null);
    saveAll([
      ["DELETE FROM article_images WHERE image_id = $1", [id]],
      ["UPDATE events SET image_id = NULL WHERE image_id = $1", [id]],
      ["DELETE FROM images WHERE id = $1", [id]],
    ]);
    setPlaced((list) => list.filter((p) => p.image_id !== id));
    setTimelineEvents((list) =>
      list.map((e) => (e.image_id === id ? { ...e, image_id: null } : e))
    );
    setPictures((list) => list.filter((p) => p.id !== id));
    leaveBinned();
    try {
      // The file goes only once the database has let go of it, and any
      // running backup has finished copying it.
      await inTurn(async () => {
        await queue;
        const left = await db.select<unknown[]>(
          "SELECT 1 FROM images WHERE project_id = $1 AND file = $2",
          [project_id, file]
        );
        if (!left.length) {
          await invoke("delete_image", { project: project_id, file });
        }
      });
    } catch (e) {
      setError(`Couldn't delete the file of ${picture.name}: ${e}`);
    }
  }

  // Adds an article to this Project without opening it.
  function makeArticle(
    title: string,
    fields: string | null = null,
    layout: string | null = null
  ): Article {
    const article: Article = {
      id: crypto.randomUUID(),
      title,
      body: "",
      deleted_at: null,
      project_id: projectId,
      type: ARTICLE,
      other_names: "",
      tags: "",
      summary: "",
      fields,
      layout,
      name_choice: null,
      edited_at: new Date().toISOString(),
    };
    save(
      "INSERT INTO articles (id, project_id, title, type, fields, layout, edited_at) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [article.id, projectId, article.title, ARTICLE, fields, layout, article.edited_at!]
    );
    setArticles((list) => [...list, article]);
    return article;
  }

  // From a template, or Blank (null).
  function newArticle(template: ArticleTemplate | null) {
    const article = template
      ? makeArticle("Untitled", JSON.stringify(template.fields), JSON.stringify(template.layout))
      : makeArticle("Untitled");
    setInTrash(false);
    show(article.id);
  }

  // An Article's layout as a template: its sections and where each field sits,
  // with nothing typed in them. Its Events are its own, so they're left out.
  function templateParts(article: Article): Pick<ArticleTemplate, "fields" | "layout"> {
    const layout = layoutOf(article);
    const { sections } = layout;
    const placed = pin(arrange(fieldsShown(article), sections), sections);
    const fields = fieldsOf(article)
      .filter((f) => f.suggestion !== "Event")
      .map((f): Field => {
        const { date: _date, ...rest } = f;
        const at = placed.find((p) => p.key === f.key);
        return {
          ...rest,
          value: "",
          ...(at ? { section: at.section, col: at.col, row: at.row } : {}),
        };
      });
    return { fields, layout: { sections, gone: layout.gone } };
  }

  // Gives an Article another template's layout. A field with the same name
  // keeps its text and moves to the template's place; the template's other
  // fields come in empty. Fields the template lacks go if empty; ones with
  // something in them move to a "Not in template" section at the bottom.
  function changeTemplate(article: Article, template: ArticleTemplate | null) {
    setAdded(null);
    if (original && !original.before) {
      setOriginal({
        ...original,
        before: { fields: article.fields, layout: article.layout },
      });
    }
    const wanted = template
      ? workOutFields(JSON.stringify(template.fields), ARTICLE)
      : suggestedFields(ARTICLE);
    const base = template
      ? template.layout
      : { sections: [{ id: "first", name: "", divider: true }] };
    const current = fieldsShown(article);
    const used = new Set<string>();
    const keys = new Set(current.map((f) => f.key));
    const bornField = current.find((f) => f.suggestion === "Born");
    const hasDates =
      !!bornField?.pair ||
      current.some(
        (f) => (f.suggestion === "Born" || f.suggestion === "Died") && f.value.trim()
      );
    const filled = (f: Field) => {
      if (f.suggestion === "Other names") return !!article.other_names.trim();
      if (f.suggestion === "Tags") return !!article.tags.trim();
      if (["Born", "Died", "Age"].includes(f.suggestion ?? "")) return hasDates;
      if (f.suggestion === "Event") return true;
      const side = sideOf(f);
      if (side && entriesFor(family, article.id, side).length > 0) return true;
      return !!f.value.trim() || !!f.date || !!f.link;
    };
    const result: Field[] = [];
    for (const t of wanted) {
      const match = current.find(
        (f) =>
          !used.has(f.key) &&
          (t.suggestion !== null && isLocked(t)
            ? f.suggestion === t.suggestion
            : f.suggestion === t.suggestion && sameName(f.name, t.name))
      ) ?? current.find(
        (f) => !used.has(f.key) && !isLocked(f) && !isLocked(t) && sameName(f.name, t.name)
      );
      const place = { section: t.section, col: t.col, row: t.row };
      if (match) {
        used.add(match.key);
        // A field the template deleted stays, if it has something in it.
        if (t.removed && !filled(match)) result.push({ ...t, key: match.key, ...place });
        else result.push({ ...match, removed: undefined, ...place });
        continue;
      }
      const key = keys.has(t.key) ? crypto.randomUUID() : t.key;
      keys.add(key);
      result.push({ ...t, key, value: "", ...place });
    }
    const kept = current.filter((f) => !used.has(f.key) && filled(f));
    // Fixed fields (dates, names, Events...) stay at the bottom of the last.
    const last = base.sections[base.sections.length - 1].id;
    for (const f of kept.filter(isLocked)) {
      result.push({ ...f, section: last, col: 0, row: undefined });
    }
    const leftover = kept.filter((f) => !isLocked(f));
    const sections = [...base.sections];
    if (leftover.length > 0) {
      const id = crypto.randomUUID();
      sections.push({ id, name: "Not in template", divider: true });
      for (const f of leftover) {
        result.push({ ...f, section: id, col: 0, row: undefined });
      }
    }
    // A field the template has no section for goes to the bottom of its last.
    const known = (f: Field) => sections.some((s) => s.id === f.section);
    const placed = result.map((f) =>
      known(f) ? f : { ...f, section: last, row: undefined }
    );
    changeFields(article, pin(arrange(placed, sections), sections), false, {
      sections,
      gone: base.gone,
    });
  }

  // Saves the name being given: a new template (one with the same name is
  // replaced) or a new name for one.
  function finishTplNaming() {
    const n = tplNaming;
    if (!n) return;
    const name = n.name.trim();
    if (!name) return;
    setTplNaming(null);
    if (n.id) {
      storeTemplates(templates.map((t) => (t.id === n.id ? { ...t, name } : t)));
      return;
    }
    const article = articles.find((a) => a.id === n.from);
    if (!article) return;
    const clash = templates.find((t) => sameName(t.name, name));
    const made: ArticleTemplate = {
      id: clash?.id ?? crypto.randomUUID(),
      name,
      ...templateParts(article),
    };
    storeTemplates(
      clash ? templates.map((t) => (t.id === clash.id ? made : t)) : [...templates, made]
    );
  }

  function addLink(from: string, to: string) {
    const link = linkBetween(from, to);
    save("INSERT OR IGNORE INTO links (a, b) VALUES ($1, $2)", [
      link.a,
      link.b,
    ]);
    setLinks((list) =>
      list.some((l) => l.a === link.a && l.b === link.b)
        ? list
        : [...list, link]
    );
  }

  // Sets the text a Related link shows for "to", seen from "from".
  function labelLink(from: string, to: string, text: string) {
    const link = linkBetween(from, to);
    const column = link.a === to ? "a_label" : "b_label";
    save(`UPDATE links SET ${column} = $1 WHERE a = $2 AND b = $3`, [text, link.a, link.b]);
    setLinks((list) =>
      list.map((l) => (l.a === link.a && l.b === link.b ? { ...l, [column]: text } : l))
    );
  }

  function removeLink(from: string, to: string) {
    const link = linkBetween(from, to);
    save("DELETE FROM links WHERE a = $1 AND b = $2", [link.a, link.b]);
    setLinks((list) => list.filter((l) => l.a !== link.a || l.b !== link.b));
  }

  function linkEvent(event_id: string, article_id: string, label = "") {
    save(
      "INSERT OR IGNORE INTO event_links (event_id, article_id, label) VALUES ($1, $2, $3)",
      [event_id, article_id, label]
    );
    setEventLinks((list) =>
      list.some((l) => l.event_id === event_id && l.article_id === article_id)
        ? list
        : [...list, { event_id, article_id, label }]
    );
  }

  // Sets the text an Event's link to an article shows.
  function labelEventLink(event_id: string, article_id: string, label: string) {
    save("UPDATE event_links SET label = $1 WHERE event_id = $2 AND article_id = $3", [
      label,
      event_id,
      article_id,
    ]);
    setEventLinks((list) =>
      list.map((l) => (l.event_id === event_id && l.article_id === article_id ? { ...l, label } : l))
    );
  }

  // Experimental: makes an Event from an article's dates, on a Timeline (a new
  // one if there's none), linked back to the article.
  function putOnTimeline(
    article: Article,
    timeline: string | null,
    title: string,
    starts: string,
    ends: string | null,
    source: string
  ) {
    const project = article.project_id;
    let on = timeline;
    if (!on) {
      on = crypto.randomUUID();
      const made: TimelineRow = { id: on, project_id: project, name: "New Timeline", view: null, columns: null };
      save("INSERT INTO timelines (id, project_id, name) VALUES ($1, $2, $3)", [on, project, made.name]);
      setTimelines((list) => [...list, made]);
    }
    const id = crypto.randomUUID();
    save(
      "INSERT INTO events (id, project_id, timeline_id, title, starts, ends, column_id, source) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
      [id, project, on, title || "Untitled", starts, ends, null, source]
    );
    setTimelineEvents((list) => [
      ...list,
      {
        id,
        project_id: project,
        timeline_id: on!,
        title: title || "Untitled",
        starts,
        ends,
        summary: "",
        deleted_at: null,
        column_id: null,
        note: "",
        image_id: null,
        full_length: 1,
        show_links: 0,
        show_chain: 0,
        spotlight: 0,
        colour: null,
        source,
      },
    ]);
    linkEvent(id, article.id);
  }

  // An article's dates or words changed: the Timeline Events made from them
  // follow. Only what changed is passed on, so a Card title shortened on the
  // Timeline stays until the article's own words change.
  function followArticle(article: Article, fields: Field[], title: string) {
    const before = fieldsShown(article);
    const date = (list: Field[], name: string) =>
      list.find((f) => f.suggestion === name)?.value.trim() ?? "";
    for (const e of timelineEvents) {
      if (!e.source) continue;
      const [from, part] = e.source.split("|");
      if (from !== article.id) continue;
      const change: Partial<EventRow> = {};
      if (part === "pair") {
        // Dates deleted: whatever's left on the Timeline stays as it is.
        if (!fields.some((f) => f.suggestion === "Born")) continue;
        if (title !== article.title) change.title = title || "Untitled";
        const starts = date(fields, "Born");
        if (starts && starts !== date(before, "Born")) change.starts = starts;
        const ends = date(fields, "Died");
        if (ends !== date(before, "Died")) change.ends = ends || null;
      } else {
        const now = fields.find((f) => f.key === part);
        const was = before.find((f) => f.key === part);
        if (!now || !was) continue;
        const words = (f: Field, t: string) => f.value.trim() || t || "Untitled";
        if (words(now, title) !== words(was, article.title)) change.title = words(now, title);
        const starts = (now.date ?? "").trim();
        if (starts && starts !== (was.date ?? "").trim()) change.starts = starts;
      }
      const keys = Object.keys(change) as (keyof typeof change)[];
      if (!keys.length) continue;
      save(
        `UPDATE events SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(", ")} WHERE id = $${keys.length + 1}`,
        [...keys.map((k) => (change[k] ?? null) as string | null), e.id]
      );
      setTimelineEvents((list) => list.map((x) => (x.id === e.id ? { ...x, ...change } : x)));
    }
  }

  // A tied Event's dates changed on its Timeline: the article follows.
  function followEvent(id: string, starts: string, ends: string | null) {
    const event = timelineEvents.find((e) => e.id === id);
    if (!event?.source) return;
    const [from, part] = event.source.split("|");
    const article = articles.find((a) => a.id === from);
    if (!article || article.deleted_at) return;
    const fields = fieldsShown(article);
    if (part === "pair") {
      if (!fields.some((f) => f.suggestion === "Born")) return;
      changeFields(
        article,
        fields.map((f) =>
          f.suggestion === "Born"
            ? { ...f, value: starts }
            : f.suggestion === "Died"
              ? { ...f, value: ends ?? "" }
              : f
        ),
        false,
        undefined,
        false
      );
    } else if (fields.some((f) => f.key === part)) {
      changeFields(
        article,
        fields.map((f) => (f.key === part ? { ...f, date: starts } : f)),
        false,
        undefined,
        false
      );
    }
  }

  // Dates deleted from an article: their Timeline Events stay, untied, or go
  // to the Trash.
  function untie(events: EventRow[], trash: boolean) {
    const ids = new Set(events.map((e) => e.id));
    const at = new Date().toISOString();
    for (const id of ids) {
      save(
        trash
          ? "UPDATE events SET source = NULL, deleted_at = $1 WHERE id = $2"
          : "UPDATE events SET source = NULL WHERE id = $1",
        trash ? [at, id] : [id]
      );
    }
    setTimelineEvents((list) =>
      list.map((e) =>
        ids.has(e.id) ? { ...e, source: null, deleted_at: trash ? at : e.deleted_at } : e
      )
    );
  }

  function unlinkEvent(event_id: string, article_id: string) {
    save("DELETE FROM event_links WHERE event_id = $1 AND article_id = $2", [
      event_id,
      article_id,
    ]);
    setEventLinks((list) =>
      list.filter((l) => l.event_id !== event_id || l.article_id !== article_id)
    );
  }

  // Opens the Timelines page at an Event, with its Card open.
  function showEvent(event: EventRow) {
    if (inTrash) switchView(false);
    setInSearch(false);
    setInSettings(false);
    setInGallery(false);
    setInCalendars(false);
    setInBloodlines(false);
    setInMaps(false);
    setTimelineId(event.timeline_id);
    setFocusEvent(event.id);
    setInTimelines(true);
    page.current?.scrollTo(0, 0);
  }

  // A line drawn between two linked Cards: the articles' Family fields get it
  // too. A link they already have keeps its own words, unless the parent end's
  // was the line's old one ("was"). "back" is the child end's word.
  function cardFamily(parent: string, child: string, relationship: string, back: string, was?: string) {
    fromCanvas.current = true;
    try {
      cardFamilyNow(parent, child, relationship, back, was);
    } finally {
      fromCanvas.current = false;
    }
  }
  function cardFamilyNow(parent: string, child: string, relationship: string, back: string, was?: string) {
    const entry = family.find((r) => r.kind === "family" && joins(r, parent, child));
    if (entry) {
      // What the parent Card's article is, in the existing link.
      const now = wordsOf(entry, child).theirs;
      if (was !== undefined && now === was) relate(entry, child, relationship, back);
      return;
    }
    insertFamily({
      id: crypto.randomUUID(),
      kind: "family",
      parent_id: parent,
      parent_name: "",
      child_id: child,
      child_name: "",
      relationship,
      counterpart: back,
      parent_label: "",
      child_label: "",
    });
  }

  // Opens the Maps page at a pin, selected.
  function showPin(pin: PinRow) {
    if (inTrash) switchView(false);
    setInSearch(false);
    setInSettings(false);
    setInGallery(false);
    setInCalendars(false);
    setInTimelines(false);
    setInBloodlines(false);
    setMapId(pin.map_id);
    setFocusPin(pin.id);
    setInMaps(true);
    page.current?.scrollTo(0, 0);
  }

  // Opens the Bloodlines page at a Card, selected.
  function showCard(card: CardRow) {
    if (inTrash) switchView(false);
    setInSearch(false);
    setInSettings(false);
    setInGallery(false);
    setInCalendars(false);
    setInTimelines(false);
    setInMaps(false);
    setBloodlineId(card.bloodline_id);
    setFocusCard(card.id);
    setInBloodlines(true);
    page.current?.scrollTo(0, 0);
  }

  // Family links between two articles (both ends linked, not just a name).
  const familyLinks = () =>
    family.filter((r) => r.kind === "family" && r.parent_id && r.child_id);
  const alive = (id: string) => articles.some((a) => a.id === id && !a.deleted_at);
  // The articles in one's Family field.
  function relativesOf(id: string) {
    const out = new Set<string>();
    for (const r of familyLinks()) {
      if (r.parent_id === id && alive(r.child_id!)) out.add(r.child_id!);
      if (r.child_id === id && alive(r.parent_id!)) out.add(r.parent_id!);
    }
    out.delete(id);
    return out;
  }
  // Everyone connected to one through Family fields, however distant.
  function treeOf(id: string) {
    const seen = new Set([id]);
    const queue = [id];
    while (queue.length) {
      for (const next of relativesOf(queue.shift()!)) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    seen.delete(id);
    return seen;
  }
  // The live Cards on a Bloodline, by their article.
  function cardsByArticle(bloodline: string) {
    const out = new Map<string, CardRow>();
    for (const c of bloodlineCards) {
      if (c.bloodline_id === bloodline && !c.deleted_at && c.article_id) out.set(c.article_id, c);
    }
    return out;
  }
  function countFamily(id: string, bloodline: string | null): FamilyCount {
    const there = bloodline ? cardsByArticle(bloodline) : new Map();
    const close = [...relativesOf(id)].filter((a) => !there.has(a));
    const further = [...treeOf(id)].filter((a) => !there.has(a) && !close.includes(a));
    return { close: close.length, further: further.length };
  }

  // Lines a Bloodline is missing: one for each Family link between two
  // articles that both have Cards there.
  function missingLines(bloodline: string, project: string, byArticle: Map<string, CardRow>, have: LineRow[]) {
    const made: LineRow[] = [];
    for (const r of familyLinks()) {
      const p = byArticle.get(r.parent_id!);
      const c = byArticle.get(r.child_id!);
      if (!p || !c) continue;
      const joined = [...have, ...made].some(
        (l) =>
          (l.parent_id === p.id && l.child_id === c.id) || (l.parent_id === c.id && l.child_id === p.id)
      );
      if (joined) continue;
      made.push({
        id: crypto.randomUUID(),
        project_id: project,
        bloodline_id: bloodline,
        parent_id: p.id,
        child_id: c.id,
        relationship: r.relationship,
        from_end: null,
        to_end: null,
      });
    }
    return made;
  }
  const lineStatement = (l: LineRow): [string, (string | null)[]] => [
    `INSERT INTO bl_lines (${LINE_COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [l.id, l.project_id, l.bloodline_id, l.parent_id, l.child_id, l.relationship, null, null],
  ];

  // "Add to Bloodline" and "Add family to Bloodline": makes the missing Cards,
  // placed in rows by generation beside what's there, adds their lines, and
  // opens the Bloodline at the Character's Card.
  function bringToBloodline(id: string, target: BloodlineTarget, who: "one" | "close" | "tree") {
    const article = articles.find((a) => a.id === id);
    if (!article) return;
    const project = article.project_id;
    const statements: [string, (string | number | null)[]][] = [];
    let bloodline: string;
    if ("id" in target) {
      bloodline = target.id;
    } else {
      bloodline = crypto.randomUUID();
      statements.push([
        "INSERT INTO bloodlines (id, project_id, name) VALUES ($1, $2, $3)",
        [bloodline, project, target.name],
      ]);
      setBloodlines((list) => [...list, { id: bloodline, project_id: project, name: target.name, view: null }]);
    }
    const people = [id, ...(who === "one" ? [] : who === "close" ? relativesOf(id) : treeOf(id))];
    const byArticle = cardsByArticle(bloodline);
    const here = bloodlineCards.filter((c) => c.bloodline_id === bloodline && !c.deleted_at);

    // Generations, from the Character outwards: a parent's row is above the child's.
    const gen = new Map<string, number>([[id, 0]]);
    const queue = [id];
    const wanted = new Set(people);
    while (queue.length) {
      const at = queue.shift()!;
      for (const r of familyLinks()) {
        const other = r.parent_id === at ? r.child_id! : r.child_id === at ? r.parent_id! : null;
        if (!other || !wanted.has(other) || gen.has(other)) continue;
        const step = ANCESTORS.includes(r.relationship) ? (r.parent_id === at ? 1 : -1) : 0;
        gen.set(other, gen.get(at)! + step);
        queue.push(other);
      }
    }
    const fresh = people.filter((a) => !byArticle.has(a) && gen.has(a));
    // Cards 150 wide with a 60 gap: two grid columns each.
    const GAP = 2 * GRID_COL - 150;
    const ROW = GRID_ROW;
    // With the grid on, new Cards land on it.
    const grid = gridOn(bloodlines.find((b) => b.id === bloodline)?.view ?? null);
    const onGrid = (n: number, step: number, up = false) =>
      grid ? (up ? Math.ceil(n / step) : Math.round(n / step)) * step : n;
    // Rows line up with a Card already there, else with the top of the canvas's Cards.
    const anchor = people.find((a) => byArticle.has(a) && gen.has(a));
    const top = onGrid(
      anchor
        ? byArticle.get(anchor)!.y - gen.get(anchor)! * ROW
        : (here.length ? Math.min(...here.map((c) => c.y)) : 0) - Math.min(...fresh.map((a) => gen.get(a)!)) * ROW,
      ROW
    );
    const left = onGrid(here.length ? Math.max(...here.map((c) => c.x)) + 150 + 120 : 0, GRID_COL, true);
    const placed = new Map<string, { x: number; y: number }>();
    for (const [a, c] of byArticle) placed.set(a, c);
    const partnerOf = (a: string, row: string[]) =>
      row.find((b) =>
        familyLinks().some(
          (r) =>
            PARTNERS.includes(r.relationship) &&
            ((r.parent_id === a && r.child_id === b) || (r.parent_id === b && r.child_id === a))
        )
      );
    const gens = [...new Set(fresh.map((a) => gen.get(a)!))].sort((a, b) => a - b);
    for (const g of gens) {
      // Under their parents where they have any already placed.
      const wish = (a: string) => {
        const xs = familyLinks()
          .filter((r) => r.child_id === a && ANCESTORS.includes(r.relationship) && placed.has(r.parent_id!))
          .map((r) => placed.get(r.parent_id!)!.x);
        return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : left;
      };
      const sorted = fresh.filter((a) => gen.get(a) === g).sort((a, b) => wish(a) - wish(b));
      // Partners side by side.
      const row: string[] = [];
      for (const a of sorted) {
        if (row.includes(a)) continue;
        row.push(a);
        const p = partnerOf(a, sorted.filter((b) => !row.includes(b)));
        if (p) row.push(p);
      }
      let edge = left - 150 - GAP;
      for (const a of row) {
        const x = Math.round(Math.max(onGrid(wish(a), GRID_COL), edge + 150 + GAP, left));
        placed.set(a, { x, y: Math.round(top + g * ROW) });
        edge = x;
      }
    }
    const made: CardRow[] = fresh.map((a) => {
      const ch = characterOf(articles.find((x) => x.id === a)!);
      const at = placed.get(a)!;
      return {
        id: crypto.randomUUID(),
        project_id: project,
        bloodline_id: bloodline,
        name: ch.name,
        born: ch.born,
        died: ch.died,
        summary: ch.summary,
        x: at.x,
        y: at.y,
        deleted_at: null,
        article_id: a,
        own: "[]",
        picture: 1,
        colour: null,
      };
    });
    for (const c of made) {
      statements.push([
        `INSERT INTO bl_cards (${CARD_COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [c.id, project, bloodline, c.name, c.born, c.died, c.summary, c.x, c.y, null, c.article_id, c.own, 1, null],
      ]);
      byArticle.set(c.article_id!, c);
    }
    const lines = missingLines(
      bloodline,
      project,
      byArticle,
      bloodlineLines.filter((l) => l.bloodline_id === bloodline)
    );
    statements.push(...lines.map(lineStatement));
    if (statements.length) saveAll(statements);
    setBloodlineCards((list) => [...list, ...made]);
    setBloodlineLines((list) => [...list, ...lines]);
    const card = byArticle.get(id);
    if (card) showCard(card);
  }

  // A Family link changed on an article ("before" and "after"; null when added
  // or removed): every Bloodline where both have Cards gets the line added,
  // changed or removed to match.
  function syncFamilyLines(before: Family | null, after: Family | null) {
    // A change that came from a line on the canvas: the canvas has it already.
    if (fromCanvas.current) return;
    const ok = (r: Family | null) => !!r && r.kind === "family" && !!r.parent_id && !!r.child_id;
    const statements: [string, (string | number | null)[]][] = [];
    // Only live Cards: one in the Trash may still name the same article.
    const cardOf = (bl: string, article: string) =>
      bloodlineCards.find((c) => c.bloodline_id === bl && c.article_id === article && !c.deleted_at);
    let next = bloodlineLines;
    if (ok(before)) {
      for (const l of bloodlineLines) {
        const p = bloodlineCards.find((c) => c.id === l.parent_id)?.article_id;
        const c = bloodlineCards.find((x) => x.id === l.child_id)?.article_id;
        const same =
          (p === before!.parent_id && c === before!.child_id) || (p === before!.child_id && c === before!.parent_id);
        if (!same) continue;
        const stays =
          ok(after) &&
          ((after!.parent_id === before!.parent_id && after!.child_id === before!.child_id) ||
            (after!.parent_id === before!.child_id && after!.child_id === before!.parent_id));
        if (!stays) {
          statements.push(["DELETE FROM bl_lines WHERE id = $1", [l.id]]);
          next = next.filter((x) => x.id !== l.id);
          continue;
        }
        // The Cards the line already joins (either may be in the Trash), the
        // right way round.
        const pc = { id: p === after!.parent_id ? l.parent_id : l.child_id };
        const cc = { id: p === after!.parent_id ? l.child_id : l.parent_id };
        if (l.parent_id === pc.id && l.child_id === cc.id && l.relationship === after!.relationship) continue;
        statements.push([
          "UPDATE bl_lines SET parent_id = $1, child_id = $2, relationship = $3 WHERE id = $4",
          [pc.id, cc.id, after!.relationship, l.id],
        ]);
        next = next.map((x) =>
          x.id === l.id ? { ...x, parent_id: pc.id, child_id: cc.id, relationship: after!.relationship } : x
        );
      }
    }
    if (ok(after)) {
      for (const b of bloodlines) {
        const pc = cardOf(b.id, after!.parent_id!);
        const cc = cardOf(b.id, after!.child_id!);
        if (!pc || !cc || pc.deleted_at || cc.deleted_at) continue;
        const joined = next.some(
          (l) =>
            (l.parent_id === pc.id && l.child_id === cc.id) || (l.parent_id === cc.id && l.child_id === pc.id)
        );
        if (joined) continue;
        const made: LineRow = {
          id: crypto.randomUUID(),
          project_id: b.project_id,
          bloodline_id: b.id,
          parent_id: pc.id,
          child_id: cc.id,
          relationship: after!.relationship,
          from_end: null,
          to_end: null,
        };
        statements.push(lineStatement(made));
        next = [...next, made];
      }
    }
    if (!statements.length) return;
    saveAll(statements);
    const was = new Set(bloodlineLines.map((l) => l.id));
    const now = new Map(next.map((l) => [l.id, l]));
    setBloodlineLines((list) => [
      ...list.filter((l) => !was.has(l.id) || now.has(l.id)).map((l) => now.get(l.id) ?? l),
      ...next.filter((l) => !was.has(l.id)),
    ]);
  }

  function insertFamily(entry: Family) {
    save(
      `INSERT INTO family (${FAMILY_COLUMNS})
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        entry.id,
        entry.parent_id,
        entry.parent_name,
        entry.child_id,
        entry.child_name,
        entry.relationship,
        entry.kind,
        entry.counterpart,
        entry.parent_label ?? "",
        entry.child_label ?? "",
      ]
    );
    setFamily((list) => [...list, entry]);
    syncFamilyLines(null, entry);
  }

  // Adds to one of an article's link fields: either another article (id) or just
  // a name.
  function addRelative(
    article: Article,
    side: Side,
    id: string | null,
    name: string
  ) {
    const { kind, end } = LINK_FIELDS[side];
    const here = { id: article.id, name: "" };
    const there = { id, name };
    // A new relative starts as this article's parent.
    const parent = end === "parent" ? here : there;
    const child = end === "parent" ? there : here;
    insertFamily({
      id: crypto.randomUUID(),
      kind,
      parent_id: parent.id,
      parent_name: parent.name,
      child_id: child.id,
      child_name: child.name,
      // A Connection starts with no words: you type both.
      relationship: kind === "family" && side !== "Connections" ? "parent" : "",
      counterpart: kind === "family" && side !== "Connections" ? "child" : "",
      parent_label: "",
      child_label: "",
    });
    // Linking someone again does away with the offer to undo their removal.
    if (id) {
      setRemovedFamily((list) =>
        list.filter((r) => !(r.kind === kind && joins(r, article.id, id)))
      );
    }
  }

  // Turns a name-only entry into a link to an article.
  function linkRelative(entry: Family, _side: Side, id: string) {
    // The end with only a name.
    const end = entry.parent_id === null ? "parent" : "child";
    save(
      `UPDATE family SET ${end}_id = $1, ${end}_name = '' WHERE id = $2`,
      [id, entry.id]
    );
    const linked = { ...entry, [`${end}_id`]: id, [`${end}_name`]: "" };
    setFamily((list) => list.map((r) => (r.id === entry.id ? linked : r)));
    syncFamilyLines(entry, linked);
    // Linking someone again does away with the offer to undo their removal.
    setRemovedFamily((list) =>
      list.filter(
        (r) =>
          r.kind !== linked.kind ||
          !joins(r, linked.parent_id ?? "", linked.child_id ?? "")
      )
    );
  }

  // Makes an article headed with the name, and links the entry to it.
  function createRelative(entry: Family, side: Side, from: string) {
    const { name } = relativeIn(entry, from);
    linkRelative(entry, side, makeArticle(name).id);
  }

  // Sets what the relative (seen from an article) and the article are to each
  // other. The older of a pair goes at the parent end; a child-side word for
  // the relative swaps the ends.
  function relate(entry: Family, from: string, theirs: string, mine: string) {
    const relEnd = relativeEnd(entry, from);
    const swap = DESCENDANTS.includes(relEnd === "parent" ? theirs : mine);
    const ends = {
      parent_id: entry.parent_id,
      parent_name: entry.parent_name,
      child_id: entry.child_id,
      child_name: entry.child_name,
    };
    const next: Family = swap
      ? {
          ...entry,
          parent_id: ends.child_id,
          parent_name: ends.child_name,
          child_id: ends.parent_id,
          child_name: ends.parent_name,
          parent_label: entry.child_label,
          child_label: entry.parent_label,
        }
      : { ...entry };
    const relAtParent = relativeEnd(next, from) === "parent";
    next.relationship = relAtParent ? theirs : mine;
    next.counterpart = relAtParent ? mine : theirs;
    replaceFamily(next);
  }

  // Sets the text an entry shows for the relative, seen from an article.
  function labelRelative(entry: Family, from: string, text: string) {
    const end = relativeEnd(entry, from);
    replaceFamily({ ...entry, [`${end}_label`]: text });
  }

  function replaceFamily(next: Family) {
    save(
      `UPDATE family SET parent_id = $1, parent_name = $2, child_id = $3,
         child_name = $4, relationship = $5, counterpart = $6,
         parent_label = $8, child_label = $9 WHERE id = $7`,
      [
        next.parent_id,
        next.parent_name,
        next.child_id,
        next.child_name,
        next.relationship,
        next.counterpart,
        next.id,
        next.parent_label ?? "",
        next.child_label ?? "",
      ]
    );
    setFamily((list) => list.map((r) => (r.id === next.id ? next : r)));
    syncFamilyLines(family.find((r) => r.id === next.id) ?? null, next);
  }

  function removeRelative(entry: Family) {
    save("DELETE FROM family WHERE id = $1", [entry.id]);
    setFamily((list) => list.filter((r) => r.id !== entry.id));
    syncFamilyLines(entry, null);
    setRemovedFamily((list) => [...list, entry]);
  }

  function undoRelative(entry: Family) {
    insertFamily(entry);
    setRemovedFamily((list) => list.filter((r) => r.id !== entry.id));
  }

  // Opens a linked article, starting at the top of it.
  function jump(id: string) {
    show(id);
    page.current?.scrollTo(0, 0);
  }

  // Once the picked article shows, its first match is selected and scrolled to.
  useEffect(() => {
    if (!reveal) return;
    const frame = requestAnimationFrame(() => {
      if (page.current) revealMatch(page.current, reveal.words);
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal]);

  function change(
    id: string,
    field: "title" | "body" | "type" | "other_names" | "tags" | "summary",
    value: string | null
  ) {
    const now = new Date().toISOString();
    setArticles((list) =>
      list.map((a) =>
        a.id === id ? { ...a, [field]: value, edited_at: now } : a
      )
    );
    save(`UPDATE articles SET ${field} = $1, edited_at = $2 WHERE id = $3`, [
      value,
      now,
      id,
    ]);
    const article = articles.find((a) => a.id === id);
    if (field === "title" && article) followArticle(article, fieldsShown(article), value ?? "");
  }

  // The fields on screen for an article.
  const fieldsShown = (article: Article) =>
    shownFields(article, family, removedFamily);

  // "naming" is set when a name box or its checkbox may have changed.
  function changeFields(
    article: Article,
    fields: Field[],
    naming = false,
    layout?: Layout,
    // false when the change came from a Timeline Event, which is already in step.
    follow = true
  ) {
    // An empty list is still saved, so deleted suggestions stay deleted.
    // A deleted Other names stays on record until it's restored.
    const gone = fieldsOf(article).filter(
      (old) =>
        old.removed && !fields.some((f) => f.suggestion === old.suggestion)
    );
    const text = JSON.stringify([...fields, ...gone]);
    // The heading is rebuilt only when what the name fields say has changed, so
    // one you typed yourself is otherwise left alone.
    const heading = headingFrom(fields);
    const title =
      naming &&
      article.type === ARTICLE &&
      heading !== headingFrom(fieldsOf(article))
        ? heading || "Untitled"
        : article.title;
    const arrangement = layout ? JSON.stringify(layout) : article.layout;
    const now = new Date().toISOString();
    setArticles((list) =>
      list.map((a) =>
        a.id === article.id
          ? { ...a, fields: text, title, layout: arrangement, edited_at: now }
          : a
      )
    );
    // Together, so the heading can't be saved without the names it came from,
    // nor fields without the sections they're in.
    save(
      "UPDATE articles SET fields = $1, title = $2, layout = $3, edited_at = $4 WHERE id = $5",
      [text, title, arrangement, now, article.id]
    );
    if (follow) followArticle(article, fields, title);
  }

  // For changes that leave every field where it is.
  function changeLayout(article: Article, layout: Layout) {
    const text = JSON.stringify(layout);
    setArticles((list) =>
      list.map((a) => (a.id === article.id ? { ...a, layout: text } : a))
    );
    save("UPDATE articles SET layout = $1 WHERE id = $2", [text, article.id]);
  }

  function changeSection(article: Article, id: string, part: Partial<Section>) {
    const layout = layoutOf(article);
    changeLayout(article, {
      ...layout,
      sections: layout.sections.map((s) =>
        s.id === id ? { ...s, ...part } : s
      ),
    });
  }

  // Adding, moving or deleting a section first notes where every field is, so
  // none of them shift by accident.
  function changeSections(
    article: Article,
    change: (groups: Field[][], sections: Section[]) => void
  ) {
    const layout = layoutOf(article);
    const sections = [...layout.sections];
    const groups = arrange(fieldsShown(article), layout.sections).map(
      (group, i) => cells(group, sections[i].columns)
    );
    change(groups, sections);
    changeFields(article, pin(groups, sections), false, { ...layout, sections });
  }

  const addSection = (article: Article) =>
    changeSections(article, (groups, sections) => {
      sections.push({ id: crypto.randomUUID(), name: "", divider: true });
      groups.push([]);
    });

  const moveSection = (article: Article, from: number, by: number) =>
    changeSections(article, (groups, sections) => {
      const [section] = sections.splice(from, 1);
      const [group] = groups.splice(from, 1);
      sections.splice(from + by, 0, section);
      groups.splice(from + by, 0, group);
    });

  // Its fields join the section above; the top one's join the section below.
  const deleteSection = (article: Article, at: number) =>
    changeSections(article, (groups, sections) => {
      // Rows are offset so the two sets don't mix.
      const below = (group: Field[]) =>
        group.map((f) => ({ ...f, row: f.row! + 1000 }));
      if (at > 0) groups[at - 1].push(...below(groups[at]));
      else groups[1] = [...groups[0], ...below(groups[1])];
      sections.splice(at, 1);
      groups.splice(at, 1);
    });

  const setColumns = (article: Article, at: number, columns: number) =>
    changeSections(article, (_, sections) => {
      sections[at] = { ...sections[at], columns };
    });

  function toggleEditing(article: Article) {
    if (!arranging) {
      const layout = layoutOf(article);
      const { sections } = layout;
      const fields = pin(arrange(fieldsShown(article), sections), sections);
      setOriginal({ layout, fields });
    }
    setArranging(!arranging);
  }

  // Puts sections and field positions back. What you've typed, added or deleted
  // stays that way; a field added while editing goes to the bottom.
  function discardLayout(article: Article) {
    setAdded(null);
    const { layout, fields, before } = original!;
    const { sections } = layout;
    // After Change template, the fields from before come back, with what's
    // been typed in them since.
    let now = article;
    if (before) {
      const latest = fieldsOf(article);
      const back = before.fields
        ? (JSON.parse(before.fields) as Field[]).map((f) => {
            const was = latest.find((l) => l.key === f.key);
            return was ? { ...f, value: was.value, date: was.date } : f;
          })
        : null;
      now = { ...article, fields: back && JSON.stringify(back), layout: before.layout };
      setOriginal({ layout, fields });
    }
    const placed = fieldsShown(now).map((f) => {
      const was = fields.find((old) => old.key === f.key);
      const { section, col, row } = was ?? {};
      return { ...f, section, col, row };
    });
    changeFields(now, pin(arrange(placed, sections), sections), false, {
      ...layout,
      gone: before ? layout.gone : layoutOf(article).gone,
    });
    setArranging(false);
  }

  // Puts restored fields where they were, or failing that at the bottom.
  function restoreFields(article: Article, picked: string[]) {
    const shown = fieldsShown(article);
    const layout = layoutOf(article);
    const { sections } = layout;
    const all = withDefaults(shown, templateOf(article, shown), picked);
    const isNew = (f: Field) => !shown.some((old) => old.key === f.key);
    // A field of yours may have just become a default one, where it was.
    const groups = arrange(shown, sections).map((group, i) =>
      cells(group, sections[i].columns).map((f): Field => ({
        ...all.find((now) => now.key === f.key)!,
        col: f.col,
        row: f.row,
      }))
    );
    const was = (f: Field) => layout.gone?.[f.suggestion!];
    const rowWas = (f: Field) => was(f)?.row ?? was(f)?.at ?? Infinity;
    const restored = all.filter(isNew).sort((a, b) => rowWas(a) - rowWas(b));
    for (const f of restored) {
      const old = was(f);
      const to = sections.findIndex((s) => s.id === old?.section);
      const bottom = { ...f, col: 0, row: undefined };
      if (to < 0) {
        groups[groups.length - 1].push(bottom);
        continue;
      }
      const row = rowWas(f);
      const col = Math.min(old!.col ?? 0, (sections[to].columns ?? 1) - 1);
      if (old!.alone ?? true) {
        // Its row closed up behind it, so open it again.
        groups[to] = [...pushDown(groups[to], row), { ...f, col, row }];
      } else {
        const taken = groups[to].some((g) => g.row === row && g.col === col);
        groups[to].push(taken ? bottom : { ...f, col, row });
      }
    }
    changeFields(article, pin(groups, sections));
  }

  function changeField(article: Article, key: string, part: Partial<Field>) {
    changeFields(
      article,
      fieldsShown(article).map((f) => (f.key === key ? { ...f, ...part } : f)),
      true
    );
  }

  // At the bottom of the section whose Add field was pressed.
  function addField(article: Article, section: string) {
    const key = crypto.randomUUID();
    const { sections } = layoutOf(article);
    const groups = arrange(fieldsShown(article), sections);
    const at = Math.max(0, sections.findIndex((s) => s.id === section));
    groups[at] = [
      ...cells(groups[at], sections[at].columns),
      { key, name: "New field", value: "", suggestion: null, col: 0 },
    ];
    changeFields(article, pin(groups, sections));
    setAdded(key);
  }

  // The layout, with a note of where a field is just before it's deleted.
  function leaving(article: Article, field: Field): Layout {
    const layout = layoutOf(article);
    const groups = arrange(fieldsShown(article), layout.sections);
    const at = groups.findIndex((g) => g.some((f) => f.key === field.key));
    const group = cells(groups[at], layout.sections[at].columns);
    const { col, row } = group.find((f) => f.key === field.key)!;
    const place = {
      section: layout.sections[at].id,
      col,
      row,
      alone: group.filter((f) => f.row === row).length === 1,
    };
    return { ...layout, gone: { ...layout.gone, [field.suggestion!]: place } };
  }

  // Experimental: the Key date button's choice. A pair adds Start, End and Age
  // (End shown till you leave the article); Event adds one Event.
  // Experimental: an Event whose date picker closed with no date and no text
  // is taken away again (Create event makes a new one).
  function dropEmptyEvent(id: string, key: string) {
    const article = articlesNow.current.find((a) => a.id === id);
    const field = article && fieldsShown(article).find((f) => f.key === key);
    if (!article || !field || (field.date ?? "").trim() || field.value.trim()) return;
    changeFields(article, fieldsShown(article).filter((f) => f.key !== key));
  }

  function addKeyDate(article: Article, choice: string) {
    const field = (name: string, part: Partial<Field> = {}): Field => ({
      key: crypto.randomUUID(),
      name,
      value: "",
      suggestion: name,
      ...part,
    });
    const added =
      choice === "Event"
        ? [field("Event", { date: "" })]
        : [field("Born", { pair: choice }), field("Died"), field("Age")];
    if (choice !== "Event") setEndShown(true);
    openPicker(...added.filter((f) => f.suggestion !== "Age").map((f) => f.key));
    // At the bottom of the first section, where the Key date button is.
    const { sections } = layoutOf(article);
    const groups = arrange(fieldsShown(article), sections);
    groups[0] = [
      ...cells(groups[0], sections[0].columns),
      ...added.map((f) => ({ ...f, col: 0 })),
    ];
    changeFields(article, pin(groups, sections));
  }

  // Experimental: the Start date's label pair changes. Leaving Born / Died
  // takes the empty name and group fields away; coming back brings them.
  // The pair is kept on Born, whichever date's label the menu sits under.
  function changePair(article: Article, pair: string) {
    const fields = fieldsShown(article).map((f) => (f.suggestion === "Born" ? { ...f, pair } : f));
    changeFields(article, pair.startsWith("Born/") ? fields : withoutPersonFields(fields), true);
  }

  // "answered": the question about its Timeline Events has been answered.
  function removeField(article: Article, field: Field, answered = false) {
    const column = listColumn(field);
    // Anything with text in it needs a second click.
    const text = column ? article[column] : field.value;
    if (text.trim() && removing !== field.key && !answered) {
      setRemoving(field.key);
      return;
    }
    // Experimental: dates already on a Timeline ask what happens to the Event there.
    const source =
      article.type === "Experimental" && (field.suggestion === "Born" || field.suggestion === "Event")
        ? `${article.id}|${field.suggestion === "Born" ? "pair" : field.key}`
        : null;
    const tied = source ? timelineEvents.filter((e) => !e.deleted_at && e.source === source) : [];
    if (tied.length && !answered) {
      setRemoving(null);
      setUntying({ article, field, events: tied });
      return;
    }
    // An empty list of links would otherwise bring the field straight back.
    const side = sideOf(field);
    if (side) {
      setRemovedFamily((list) =>
        list.filter((r) => !entriesFor([r], article.id, side).length)
      );
    }
    // These come back by themselves unless their deletion is on record.
    const remembered = !!column || isOptionalPart(field);
    // Experimental: deleting the Start date of a life takes the empty name and
    // group fields with it.
    const lifeEnds = article.type === "Experimental" && field.suggestion === "Born";
    changeFields(
      article,
      lifeEnds
        ? withoutPersonFields(fieldsShown(article)).filter(
            (f) => f.key !== field.key && f.suggestion !== "Died" && f.suggestion !== "Age"
          )
        : remembered
        ? fieldsShown(article).map((f) =>
            f.key === field.key
              ? { ...f, value: "", include: false, removed: true }
              : f
          )
        : fieldsShown(article).filter(
            (f) =>
              f.key !== field.key &&
              // Experimental: deleting the Start date takes its End and Age with it.
              !(
                article.type === "Experimental" &&
                field.suggestion === "Born" &&
                (f.suggestion === "Died" || f.suggestion === "Age")
              )
          ),
      true,
      field.suggestion === null ? undefined : leaving(article, field),
      // Its Timeline Events were just dealt with.
      !answered
    );
    // Its text goes too, so those names no longer find this article.
    if (column) change(article.id, column, "");
    setRemoving(null);
  }

  // Uses pointer events, because Tauri on Windows blocks the browser's own
  // drag and drop. Nothing is saved until the field is dropped.
  function startDrag(article: Article, key: string, grip: HTMLElement) {
    const list = grip.closest(".details")!;
    const page = grip.closest("main")!;
    const { sections } = layoutOf(article);
    const before = pin(arrange(fieldsShown(article), sections), sections);
    let order = before;
    // Where the rows were when you picked the field up. Measuring against these
    // stops the preview from chasing its own changes.
    const rows = [...list.querySelectorAll<HTMLElement>(".grid")].map((grid) => {
      const top = grid.getBoundingClientRect().top;
      const found: { top: number; bottom: number }[] = [];
      for (const el of grid.querySelectorAll<HTMLElement>(".field")) {
        const box = el.getBoundingClientRect();
        const n = Number(el.dataset.row);
        found[n] = {
          top: box.top - top,
          bottom: Math.max(found[n]?.bottom ?? 0, box.bottom - top),
        };
      }
      return found;
    });
    setDrag({ key, fields: order });

    function move(event: PointerEvent) {
      // Scrolls the page when dragging near its top or bottom edge.
      const view = page.getBoundingClientRect();
      // The top edge is the bottom of the fixed heading.
      const head = page.querySelector(".head")!.getBoundingClientRect();
      if (event.clientY < head.bottom + 40) page.scrollBy(0, -12);
      if (event.clientY > view.bottom - 40) page.scrollBy(0, 12);
      // The section is the last one that starts above you.
      const boxes = [...list.querySelectorAll<HTMLElement>("[data-section]")];
      const section = Math.max(
        0,
        boxes.filter((b) => b.getBoundingClientRect().top < event.clientY)
          .length - 1
      );
      const grid = boxes[section].querySelector(".grid")!;
      const area = grid.getBoundingClientRect();
      const columns = sections[section].columns ?? 1;
      const col = Math.max(
        0,
        Math.min(
          columns - 1,
          Math.floor(((event.clientX - area.left) / area.width) * columns)
        )
      );
      const y = event.clientY - area.top;
      const found = rows[section];
      let row = found.findIndex((r) => y < r.bottom);
      if (row < 0) row = found.length;
      const others = cells(
        arrange(before, sections)[section],
        columns
      ).filter((f) => f.key !== key);
      const taken = (r: number) =>
        others.some((f) => f.col === col && f.row === r);
      let push = false;
      if (taken(row)) {
        // The lower half of a field means below it.
        if (y > (found[row].top + found[row].bottom) / 2) row++;
        push = taken(row);
      }
      order = placeField(before, sections, key, section, col, row, push);
      setDrag({ key, fields: order });
    }
    function finish(drop: boolean) {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", escape);
      setDrag(null);
      if (drop && orderOf(order) !== orderOf(before)) {
        changeFields(article, order);
      }
    }
    const up = () => finish(true);
    const cancel = () => finish(false);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", escape);
  }

  // The arrow keys move a field too, when its grip is selected. A field in the
  // way swaps places. Past the top or bottom of a section, it goes into the next.
  function nudgeField(article: Article, key: string, across: number, down: number) {
    const { sections } = layoutOf(article);
    const fields = fieldsShown(article);
    const groups = arrange(fields, sections).map((group, i) =>
      cells(group, sections[i].columns)
    );
    const at = groups.findIndex((g) => g.some((f) => f.key === key));
    const moving = groups[at].find((f) => f.key === key)!;
    const col = moving.col! + across;
    const row = moving.row! + down;
    if (col < 0 || col >= (sections[at].columns ?? 1)) return;
    const others = groups[at].filter((f) => f.key !== key);
    const last = Math.max(-1, ...others.map((f) => f.row!));
    const alone = !others.some((f) => f.row === moving.row);
    if (row < 0 || (down > 0 && row > last && (alone || row > last + 1))) {
      const to = at + down;
      if (to < 0 || to >= sections.length) return;
      const end = Math.max(-1, ...groups[to].map((f) => f.row!)) + 1;
      const into = Math.min(col, (sections[to].columns ?? 1) - 1);
      changeFields(
        article,
        placeField(fields, sections, key, to, into, down < 0 ? end : 0, down > 0)
      );
    } else {
      groups[at] = groups[at].map((f) =>
        f.key === key
          ? { ...f, col, row }
          : f.col === col && f.row === row
            ? { ...f, col: moving.col, row: moving.row }
            : f
      );
      changeFields(article, pin(groups, sections));
    }
    // The grip is a new one if the field changed section.
    requestAnimationFrame(() =>
      page.current
        ?.querySelector<HTMLElement>(`.field[data-key="${key}"] .grip`)
        ?.focus()
    );
  }

  // The articles you've been in, most recent last.
  const visited = useRef<string[]>([]);
  useEffect(() => {
    if (!openId) return;
    visited.current = [...visited.current.filter((id) => id !== openId), openId];
  }, [openId]);

  // What to open in a list: the last article you were in (other than one that's
  // just left it), or failing that the first.
  function openAfter(gone: string, trash: boolean) {
    const left = mine.filter((a) => a.id !== gone && !!a.deleted_at === trash);
    const last = [...visited.current]
      .reverse()
      .find((id) => left.some((a) => a.id === id));
    return last ?? left[0]?.id ?? null;
  }

  // Only the current Project's articles.
  const mine = articles.filter((a) => a.project_id === projectId);

  // An article as a Bloodlines Card sees it.
  function characterOf(a: Article): Character {
    const fields = fieldsOf(a);
    const value = (name: string) =>
      fields.find((f) => f.suggestion === name)?.value ?? "";
    const main = placed.find((p) => p.article_id === a.id && p.is_main);
    const picture = main && pictures.find((p) => p.id === main.image_id);
    return {
      id: a.id,
      title: a.title,
      type: a.type,
      deleted_at: a.deleted_at,
      names: namesOf(a),
      name: value("Known as").trim() || a.title,
      born: value("Born"),
      died: value("Died"),
      summary: a.summary,
      image: picture && !picture.deleted_at ? picture.id : null,
      family: value("Family").trim(),
      lineage: value("Lineage").trim(),
      dynasty: value("Dynasty").trim(),
      person: a.type === "Experimental" && isPerson(fields),
    };
  }

  // Before articles are deleted forever: their Cards keep what they show, unlinked.
  function freeCards(gone: Set<string>, statements: [string, string[]][]) {
    const freed = new Map<string, Partial<CardRow>>();
    for (const c of bloodlineCards) {
      if (!c.article_id || !gone.has(c.article_id)) continue;
      const a = articles.find((x) => x.id === c.article_id);
      const { name, born, died, summary } = shownCard(c, a && characterOf(a));
      freed.set(c.id, { name, born, died, summary, article_id: null, own: null });
      statements.push([
        "UPDATE bl_cards SET name = $1, born = $2, died = $3, summary = $4, article_id = NULL, own = NULL WHERE id = $5",
        [name, born, died, summary, c.id],
      ]);
    }
    if (freed.size) {
      setBloodlineCards((list) =>
        list.map((c) => (freed.has(c.id) ? { ...c, ...freed.get(c.id) } : c))
      );
    }
  }

  function show(id: string | null) {
    setOpenId(id);
    setInSearch(false);
    setInSettings(false);
    setPicking(null);
    setInCalendars(false);
    setInTimelines(false);
    setInBloodlines(false);
    setInMaps(false);
    setConfirming(false);
    setRemoving(null);
    setAdded(null);
    setArranging(false);
    setRemovedFamily([]);
    setRemovedImages([]);
    setImageNote("");
    setViewing(null);
    setInGallery(false);
    setLooking(null);
    setPicks(null);
    setBinned(null);
    setBinnedEvent(null);
    setBinnedCard(null);
    setDooming(null);
  }

  // This Project's images in the Trash, newest first.
  const trashedImages = (list: Picture[]) =>
    list
      .filter((p) => p.project_id === projectId && p.deleted_at)
      .sort((a, b) => b.deleted_at!.localeCompare(a.deleted_at!));

  // This Project's Events in the Trash, newest first.
  const trashedEvents = (list: EventRow[]) =>
    list
      .filter((e) => e.project_id === projectId && e.deleted_at)
      .sort((a, b) => b.deleted_at!.localeCompare(a.deleted_at!));

  // This Project's Bloodlines Cards in the Trash, newest first.
  const trashedCards = (list: CardRow[]) =>
    list
      .filter((c) => c.project_id === projectId && c.deleted_at)
      .sort((a, b) => b.deleted_at!.localeCompare(a.deleted_at!));

  function showBinnedCard(id: string) {
    show(null);
    setBinnedCard(id);
  }

  function showBinned(id: string) {
    show(null);
    setBinned(id);
  }

  function showBinnedEvent(id: string) {
    show(null);
    setBinnedEvent(id);
  }

  // Back to the Trash page, with nothing open.
  function showInBin() {
    show(null);
  }

  // After something leaves the Trash, back to the Trash page.
  function leaveBinned() {
    show(null);
  }

  // Brings an Event back from the Trash, to its Timeline.
  function restoreEvent(id: string) {
    save("UPDATE events SET deleted_at = NULL WHERE id = $1", [id]);
    setTimelineEvents((list) =>
      list.map((e) => (e.id === id ? { ...e, deleted_at: null } : e))
    );
    leaveBinned();
  }

  // Brings a Card back from the Trash, to its Bloodline.
  // If its article is on that Bloodline again by now, it comes back unlinked.
  function restoreCard(id: string) {
    const card = bloodlineCards.find((c) => c.id === id);
    const twin =
      !!card?.article_id &&
      bloodlineCards.some(
        (c) =>
          c.id !== id &&
          !c.deleted_at &&
          c.bloodline_id === card.bloodline_id &&
          c.article_id === card.article_id
      );
    let change: Partial<CardRow> = { deleted_at: null };
    if (card && twin) {
      const a = articles.find((x) => x.id === card.article_id);
      const { name, born, died, summary } = shownCard(card, a && characterOf(a));
      change = { ...change, name, born, died, summary, article_id: null, own: null };
      save(
        "UPDATE bl_cards SET deleted_at = NULL, name = $1, born = $2, died = $3, summary = $4, article_id = NULL, own = NULL WHERE id = $5",
        [name, born, died, summary, id]
      );
    } else {
      save("UPDATE bl_cards SET deleted_at = NULL WHERE id = $1", [id]);
    }
    setBloodlineCards((list) =>
      list.map((c) => (c.id === id ? { ...c, ...change } : c))
    );
    leaveBinned();
    // Family links made while it was in the Trash get their lines now.
    if (card && card.article_id && !twin) {
      const byArticle = cardsByArticle(card.bloodline_id);
      byArticle.set(card.article_id, { ...card, deleted_at: null });
      const made = missingLines(
        card.bloodline_id,
        card.project_id,
        byArticle,
        bloodlineLines.filter((l) => l.bloodline_id === card.bloodline_id)
      ).filter((l) => l.parent_id === id || l.child_id === id);
      if (made.length) {
        saveAll(made.map(lineStatement));
        setBloodlineLines((list) => [...list, ...made]);
      }
    }
  }

  function deleteCard(id: string) {
    setDooming(null);
    save("DELETE FROM bl_cards WHERE id = $1", [id]);
    setBloodlineCards((list) => list.filter((c) => c.id !== id));
    // The database drops its lines too.
    setBloodlineLines((list) =>
      list.filter((l) => l.parent_id !== id && l.child_id !== id)
    );
    leaveBinned();
  }

  function deleteEvent(id: string) {
    setDooming(null);
    save("DELETE FROM events WHERE id = $1", [id]);
    setTimelineEvents((list) => list.filter((e) => e.id !== id));
    leaveBinned();
  }

  function openGallery() {
    if (inTrash) switchView(false);
    setInSearch(false);
    setInSettings(false);
    setInCalendars(false);
    setInTimelines(false);
    setInBloodlines(false);
    setInMaps(false);
    setInGallery(true);
    setImageNote("");
    page.current?.scrollTo(0, 0);
  }


  // Shows either the normal list or the Trash, and opens the last article you
  // were in there.
  function switchView(trash: boolean) {
    setInTrash(trash);
    setPicking(null);
    if (trash) showInBin();
    else show(openAfter("", false));
  }

  // Moves an article into the Trash, or restores it.
  // Restoring clears the answer, so trashing it again asks again.
  function setDeleted(
    id: string,
    deletedAt: string | null,
    choice: NameChoice | null = null
  ) {
    save("UPDATE articles SET deleted_at = $1, name_choice = $2 WHERE id = $3", [
      deletedAt,
      choice,
      id,
    ]);
    setArticles((list) =>
      list.map((a) =>
        a.id === id ? { ...a, deleted_at: deletedAt, name_choice: choice } : a
      )
    );
    showNext(openAfter(id, inTrash));
  }

  // Articles with a link from a live article ask what to do with the name.
  function pressDelete(article: Article) {
    if (liveLinks(article.id).length) {
      setKeepName(true);
      setTrashing(article.id);
    } else {
      setDeleted(article.id, new Date().toISOString());
    }
  }

  function trash(id: string, choice: NameChoice) {
    setTrashing(null);
    setDeleted(id, new Date().toISOString(), choice);
  }

  // The ticked articles that live articles outside the ticked ones link to.
  const linkedOutside = (ids: string[]) =>
    ids.filter((id) => liveLinks(id).some((a) => !ids.includes(a.id)));

  // Sends the ticked articles to the Trash, asking once about linked names.
  function pressDeleteMany() {
    const ids = mine
      .filter((a) => !a.deleted_at && picking?.has(a.id))
      .map((a) => a.id);
    if (!ids.length) return;
    if (linkedOutside(ids).length) {
      setKeepName(true);
      setTrashingMany(ids);
    } else {
      trashMany(ids, null);
    }
  }

  // Linked articles get "choice"; the rest are asked again if restored.
  function trashMany(ids: string[], choice: NameChoice | null) {
    setTrashingMany(null);
    const now = new Date().toISOString();
    const linked = new Set(choice ? linkedOutside(ids) : []);
    const answer = (id: string) => (linked.has(id) ? choice : null);
    saveAll(
      ids.map((id) => [
        "UPDATE articles SET deleted_at = $1, name_choice = $2 WHERE id = $3",
        [now, answer(id), id],
      ])
    );
    setArticles((list) =>
      list.map((a) =>
        ids.includes(a.id)
          ? { ...a, deleted_at: now, name_choice: answer(a.id) }
          : a
      )
    );
    setPicking(null);
    if (openId && ids.includes(openId)) {
      const left = mine.filter((a) => !a.deleted_at && !ids.includes(a.id));
      const last = [...visited.current]
        .reverse()
        .find((id) => left.some((a) => a.id === id));
      show(last ?? left[0]?.id ?? null);
    }
  }

  // Esc stops choosing articles to delete. So does changing Project.
  useEffect(() => {
    if (!picking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        setPicking(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picking]);
  useEffect(() => setPicking(null), [projectId]);

  // Loads which of the open Project's categories are closed.
  useEffect(() => {
    if (!ready || !projectId) return;
    let wanted = true;
    setClosedCats(new Set());
    setRenamingCat(null);
    setNewCatFor(null);
    getSetting(`closedcats:${projectId}`)
      .then((value) => {
        if (wanted && value) setClosedCats(new Set(JSON.parse(value)));
      })
      .catch(() => {});
    return () => {
      wanted = false;
    };
  }, [ready, projectId]);

  // The category menu closes on a click elsewhere, Esc, or scrolling.
  useEffect(() => {
    if (!catMenu) return;
    const close = (e: Event) => {
      if (e instanceof MouseEvent && (e.target as Element).closest?.(".cat-menu")) return;
      if (e instanceof KeyboardEvent) {
        if (e.key !== "Escape") return;
        e.stopPropagation();
      }
      setCatMenu(null);
    };
    window.addEventListener("mousedown", close, true);
    window.addEventListener("keydown", close, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("mousedown", close, true);
      window.removeEventListener("keydown", close, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("blur", close);
    };
  }, [catMenu]);

  // Opens or closes an article list category, and remembers it.
  function setCatOpen(id: string, open: boolean) {
    if (closedCats.has(id) !== open) return;
    const next = new Set(closedCats);
    if (open) next.delete(id);
    else next.add(id);
    setClosedCats(next);
    const project = projectId;
    // Not an edit, so no backup.
    queue = queue
      .then(() =>
        db.execute(
          `INSERT OR REPLACE INTO settings (key, value)
           SELECT $1, $2 WHERE EXISTS (SELECT 1 FROM projects WHERE id = $3)`,
          [`closedcats:${project}`, JSON.stringify([...next]), project]
        )
      )
      .catch((e) => setError(String(e)));
  }

  // Loads the open Project's Gallery sort order and picture size.
  useEffect(() => {
    if (!ready || !projectId) return;
    let wanted = true;
    setGalleryPrefs(GALLERY_DEFAULTS);
    getSetting(`gallery:${projectId}`)
      .then((value) => {
        if (wanted && value) setGalleryPrefs({ ...GALLERY_DEFAULTS, ...JSON.parse(value) });
      })
      .catch(() => {});
    return () => {
      wanted = false;
    };
  }, [ready, projectId]);

  function changeGalleryPrefs(prefs: GalleryPrefs) {
    setGalleryPrefs(prefs);
    const id = projectId;
    // Not an edit, so no backup.
    queue = queue
      .then(() =>
        db.execute(
          `INSERT OR REPLACE INTO settings (key, value)
           SELECT $1, $2 WHERE EXISTS (SELECT 1 FROM projects WHERE id = $3)`,
          [`gallery:${id}`, JSON.stringify(prefs), id]
        )
      )
      .catch((e) => setError(String(e)));
  }


  // In the Trash, images and Events are shown once no articles are left there.
  function showNext(article: string | null) {
    if (inTrash) showInBin();
    else show(article);
  }

  // The articles at the other end of a Character's links, one per link.
  function linkedTo(id: string): Article[] {
    const others = [
      ...links.flatMap((l) => (l.a === id ? [l.b] : l.b === id ? [l.a] : [])),
      ...family.flatMap((r) =>
        r.parent_id === id ? [r.child_id] : r.child_id === id ? [r.parent_id] : []
      ),
    ];
    return others.flatMap((other) => articles.find((a) => a.id === other) ?? []);
  }

  // The live articles an article is linked to or from.
  const liveLinks = (id: string) => linkedTo(id).filter((a) => !a.deleted_at);

  function pressDeleteForever(article: Article) {
    const linked = linkedTo(article.id).length > 0;
    // Articles trashed before answers were stored are asked once, here.
    if (linked && !article.name_choice) {
      setAsking(article.id);
    } else if (!confirming) {
      setConfirming(true);
    } else {
      deleteForever(article.id, linked ? article.name_choice ?? undefined : undefined);
    }
  }

  function answer(id: string, choice: NameChoice) {
    setAsking(null);
    deleteForever(id, choice);
  }

  // With no choice, family fields keep the name and Related lists drop it.
  function deleteForever(id: string, choice?: NameChoice) {
    const title = articles.find((a) => a.id === id)?.title ?? "";
    const partners = links.flatMap((l) =>
      l.a === id ? [l.b] : l.b === id ? [l.a] : []
    );
    const kept =
      choice === "keep"
        ? partners.map((article_id) => ({
            id: crypto.randomUUID() as string,
            article_id,
            name: title,
          }))
        : [];
    const statements: [string, string[]][] = kept.map((n) => [
      "INSERT INTO name_links (id, article_id, name) VALUES ($1, $2, $3)",
      [n.id, n.article_id, n.name],
    ]);
    if (choice === "remove") {
      statements.push([
        "DELETE FROM family WHERE parent_id = $1 OR child_id = $1",
        [id],
      ]);
    }
    freeCards(new Set([id]), statements);
    // The database's triggers tidy up the rest.
    statements.push(["DELETE FROM articles WHERE id = $1", [id]]);
    saveAll(statements);

    setArticles((list) => list.filter((a) => a.id !== id));
    setLinks((list) => list.filter((l) => l.a !== id && l.b !== id));
    setPlaced((list) => list.filter((p) => p.article_id !== id));
    setNames((list) => [...list.filter((n) => n.article_id !== id), ...kept]);
    // Matches what the database does.
    setFamily((list) =>
      list
        .filter(
          (r) =>
            choice !== "remove" || (r.parent_id !== id && r.child_id !== id)
        )
        .map((r) => ({
          ...r,
          ...(r.parent_id === id && { parent_id: null, parent_name: title }),
          ...(r.child_id === id && { child_id: null, child_name: title }),
        }))
        .filter((r) => r.parent_id || r.child_id)
    );
    showNext(openAfter(id, true));
  }

  // How many live articles a trashed article is still linked from.
  const stillLinked = (a: Article) => liveLinks(a.id).length;

  // Brings the ticked things back from the Trash, each to where it came from.
  function restoreMany(ids: string[]) {
    for (const id of ids) {
      if (trashedArticles.some((a) => a.id === id)) setDeleted(id, null);
      else if (bin.some((p) => p.id === id)) restorePicture(id);
      else if (eventBin.some((e) => e.id === id)) restoreEvent(id);
      else if (cardBin.some((c) => c.id === id)) restoreCard(id);
    }
    show(null);
  }

  // Deletes everything in this Project's Trash for good. Each article uses its
  // stored answer; "choice" answers for linked ones that have none.
  function emptyTrash(choice?: NameChoice) {
    setEmptying(false);
    const only = emptyOnly;
    setEmptyOnly(null);
    const chosen = (id: string) => !only || only.has(id);
    const doomed = mine.filter((a) => a.deleted_at && chosen(a.id));
    const gone = new Set(doomed.map((a) => a.id));
    const pics = trashedImages(pictures).filter((p) => chosen(p.id));
    const picIds = new Set(pics.map((p) => p.id));
    const choiceOf = (a: Article) =>
      stillLinked(a) ? a.name_choice ?? choice : undefined;
    const statements: [string, string[]][] = [];
    const kept: NameLink[] = [];
    freeCards(gone, statements);
    for (const article of doomed) {
      const how = choiceOf(article);
      if (how === "keep") {
        for (const l of links) {
          const other =
            l.a === article.id ? l.b : l.b === article.id ? l.a : null;
          // Names stay only on articles that are staying.
          if (other && !gone.has(other)) {
            const entry: NameLink = {
              id: crypto.randomUUID() as string,
              article_id: other,
              name: article.title,
            };
            kept.push(entry);
            statements.push([
              "INSERT INTO name_links (id, article_id, name) VALUES ($1, $2, $3)",
              [entry.id, entry.article_id, entry.name],
            ]);
          }
        }
      }
      if (how === "remove") {
        statements.push([
          "DELETE FROM family WHERE parent_id = $1 OR child_id = $1",
          [article.id],
        ]);
      }
      // The database's triggers tidy up the rest.
      statements.push(["DELETE FROM articles WHERE id = $1", [article.id]]);
    }
    for (const p of pics) {
      statements.push(["DELETE FROM article_images WHERE image_id = $1", [p.id]]);
      statements.push(["UPDATE events SET image_id = NULL WHERE image_id = $1", [p.id]]);
      statements.push(["DELETE FROM images WHERE id = $1", [p.id]]);
    }
    const goneImages = new Set(pics.map((p) => p.id));
    setTimelineEvents((list) =>
      list.map((e) =>
        e.image_id && goneImages.has(e.image_id) ? { ...e, image_id: null } : e
      )
    );
    const binnedEvents = new Set(
      trashedEvents(timelineEvents).filter((e) => chosen(e.id)).map((e) => e.id)
    );
    for (const id of binnedEvents) {
      statements.push(["DELETE FROM events WHERE id = $1", [id]]);
    }
    const binnedCards = new Set(
      trashedCards(bloodlineCards).filter((c) => chosen(c.id)).map((c) => c.id)
    );
    for (const id of binnedCards) {
      statements.push(["DELETE FROM bl_cards WHERE id = $1", [id]]);
    }
    if (!statements.length) return;
    saveAll(statements);
    setTimelineEvents((list) => list.filter((e) => !binnedEvents.has(e.id)));
    setBloodlineCards((list) => list.filter((c) => !binnedCards.has(c.id)));
    setBloodlineLines((list) =>
      list.filter((l) => !binnedCards.has(l.parent_id) && !binnedCards.has(l.child_id))
    );

    setArticles((list) => list.filter((a) => !gone.has(a.id)));
    setLinks((list) => list.filter((l) => !gone.has(l.a) && !gone.has(l.b)));
    setPlaced((list) =>
      list.filter((p) => !gone.has(p.article_id) && !picIds.has(p.image_id))
    );
    setPictures((list) => list.filter((p) => !picIds.has(p.id)));
    setNames((list) => [
      ...list.filter((n) => !gone.has(n.article_id)),
      ...kept,
    ]);
    // Matches what the database does, one article after another.
    setFamily((list) =>
      doomed.reduce((rows, article) => {
        const how = choiceOf(article);
        const id = article.id;
        const title = article.title;
        return rows
          .filter(
            (r) => how !== "remove" || (r.parent_id !== id && r.child_id !== id)
          )
          .map((r) => ({
            ...r,
            ...(r.parent_id === id && { parent_id: null, parent_name: title }),
            ...(r.child_id === id && { child_id: null, child_name: title }),
          }))
          .filter((r) => r.parent_id || r.child_id);
      }, list)
    );
    show(null);

    // The files go once the database has let go of them, and any running
    // backup has finished copying them.
    inTurn(async () => {
      await queue;
      for (const p of pics) {
        try {
          const left = await db.select<unknown[]>(
            "SELECT 1 FROM images WHERE project_id = $1 AND file = $2",
            [p.project_id, p.file]
          );
          if (!left.length) {
            await invoke("delete_image", { project: p.project_id, file: p.file });
          }
        } catch (e) {
          setError(`Couldn't delete the file of ${p.name}: ${e}`);
        }
      }
    }).catch((e) => setError(String(e)));
  }

  // Asks where a Project's backups go, and remembers it. Gives back the
  // folder, or nothing if none was chosen.
  async function chooseBackupFolder(id: string) {
    const name = projects.find((p) => p.id === id)?.name;
    const picked = await openDialog({
      directory: true,
      title: `Choose a backup folder for ${name ?? "this Project"}`,
      defaultPath: await getSetting("lastBackupFolder"),
    });
    if (!picked) return undefined;
    // Picking a Project's backup folder means the folder it's in.
    const folder = await invoke<string>("backup_root", { folder: picked });
    // A new folder has nothing in it yet, so the Project needs a backup.
    await queue;
    clean.delete(id);
    await db.execute("DELETE FROM settings WHERE key = $1", [`backedUp:${id}`]);
    await setSetting(folderKey(id), folder);
    await setSetting("lastBackupFolder", folder);
    return folder;
  }

  // Backs up the Project. If it has no backup folder yet, asks for one.
  async function backUp() {
    setBackupNote("");
    try {
      const folder =
        (await getSetting(folderKey(projectId))) ??
        (await chooseBackupFolder(projectId));
      if (!folder) return;
      const made = await backupInTurn(folder, projectId);
      closeBackupFailed = false;
      if (made?.words !== undefined) {
        const words = made.words;
        setBackupWords((all) => ({ ...all, [projectId]: words }));
      }
      const lost = made?.missing
        ? `. Image files not found, so not in it: ${made.missing}.`
        : "";
      setBackupNote(`Backed up to ${made?.path}${lost}`);
    } catch (e) {
      setBackupNote(`Backup failed: ${e}`);
    }
  }

  // Shows a Project, and remembers it for next time.
  function openProject(id: string, list: Article[]) {
    // Saves the page being left.
    flushDeskNow();
    setProjectId(id);
    setInTrash(false);
    setRenaming(false);
    // Back to what you last had open there.
    const start = startView(id, list);
    show(start.article);
    if (start.gallery) setInGallery(true);
    if (start.calendars) setInCalendars(true);
    setCalendarId(start.calendar ?? null);
    if (start.timelines) setInTimelines(true);
    setTimelineId(start.timeline ?? null);
    if (start.bloodlines) setInBloodlines(true);
    setBloodlineId(start.bloodline ?? null);
    if (start.maps) setInMaps(true);
    setMapId(start.map ?? null);
    // Not an edit, so it doesn't count as a change needing a backup.
    queue = queue
      .then(() => setSetting("currentProject", id))
      .catch((e) => setError(String(e)));
  }

  // Makes an empty Project, ready to be named.
  function newProject() {
    const id = crypto.randomUUID();
    let name = "New Project";
    for (let n = 2; projects.some((p) => p.name === name); n++) {
      name = `New Project ${n}`;
    }
    save("INSERT INTO projects (id, name) VALUES ($1, $2)", [id, name], id);
    // Every Project starts with a Gregorian calendar, in use.
    const calendar: CalendarRow = {
      id: crypto.randomUUID(),
      project_id: id,
      data: JSON.stringify(gregorian("Gregorian")),
      draft: null,
      in_use: 1,
    };
    save(
      "INSERT INTO calendars (id, project_id, data, draft, in_use) VALUES ($1, $2, $3, NULL, 1)",
      [calendar.id, id, calendar.data],
      id
    );
    setCalendars((list) => [...list, calendar]);
    setProjects((list) => [...list, { id, name }]);
    setBackupNote("");
    openProject(id, articles);
    setRenaming(true);
    needsFolder.current = id;
  }

  function renameProject(name: string) {
    setProjects((list) =>
      list.map((p) => (p.id === projectId ? { ...p, name } : p))
    );
    save("UPDATE projects SET name = $1 WHERE id = $2", [name, projectId]);
  }

  function finishRenaming() {
    if (!project?.name.trim()) renameProject("My Project");
    setRenaming(false);
    // A new Project, once named, asks where its backups go.
    if (needsFolder.current === projectId) {
      needsFolder.current = null;
      setFolderPrompt(projectId);
    }
  }

  async function askToDelete() {
    setAlsoBackups(false);
    try {
      setDeleting({ folder: await getSetting(folderKey(projectId)) });
    } catch (e) {
      setError(String(e));
    }
  }

  // Removes the current Project and all its articles, Trash included.
  async function deleteProject(folder: string | undefined) {
    const id = projectId;
    const name = project?.name;
    // Its backup folder may be the one it was restored from.
    const tag = await backupTag(id).catch(() => id);
    // Text still waiting to be saved would only bring the Project back.
    if (deskPending.current?.project === id) deskPending.current = null;
    delete desks.current[id];
    if (padPending.current === id) padPending.current = null;
    const rest = projects.filter((p) => p.id !== id);
    const kept = articles.filter((a) => a.project_id !== id);
    setDeleting(null);
    // Articles go first, because they belong to the Project.
    save("DELETE FROM articles WHERE project_id = $1", [id]);
    save("DELETE FROM projects WHERE id = $1", [id]);
    setProjects(rest);
    setArticles(kept);
    const keptIds = new Set(kept.map((a) => a.id));
    setFamily((list) =>
      list.filter(
        (r) => keptIds.has(r.parent_id ?? "") || keptIds.has(r.child_id ?? "")
      )
    );
    setNames((list) => list.filter((n) => keptIds.has(n.article_id)));
    setPictures((list) => list.filter((p) => p.project_id !== id));
    setPlaced((list) => list.filter((p) => keptIds.has(p.article_id)));
    setCategories((list) => list.filter((c) => c.project_id !== id));
    setPicCats((list) => list.filter((c) => c.project_id !== id));
    openProject(rest[0].id, kept);
    setBackupNote(`Deleted ${name}.`);
    try {
      // Its image files go only once the database has let go of them, and any
      // running backup has finished copying them.
      await inTurn(async () => {
        await queue;
        const left = await db.select<unknown[]>(
          "SELECT 1 FROM projects WHERE id = $1",
          [id]
        );
        if (!left.length) {
          await invoke("delete_project_images", { project: id });
        }
      });
    } catch (e) {
      setError(`Couldn't delete the images of ${name}: ${e}`);
    }
    if (!alsoBackups || !folder) return;
    try {
      // Waits for any running backup, so it can't put files back afterwards.
      await inTurn(async () => {
        await queue;
        const left = await db.select<unknown[]>(
          "SELECT 1 FROM projects WHERE id = $1",
          [id]
        );
        if (left.length) throw "the Project is still there";
        await invoke("delete_project_backups", { folder, id: tag });
      });
      setBackupNote(`Deleted ${name} and its backups.`);
    } catch (e) {
      setBackupNote(`Couldn't delete the backups of ${name}: ${e}`);
    }
  }

  // Where "Restore a backup" opens: the open Project's own backups if it has
  // any, otherwise the last backup folder chosen.
  async function restoreStart() {
    const root = await getSetting(folderKey(projectId));
    const own = root
      ? await invoke<string | null>("find_project_folder", {
          folder: root,
          id: await backupTag(projectId),
        }).catch(() => null)
      : null;
    return own ?? root ?? (await getSetting("lastBackupFolder"));
  }

  // Shows the open Project's backups in File Explorer (where Restore opens).
  async function openBackupFolder() {
    setBackupNote("");
    const folder = await restoreStart();
    if (!folder) {
      setBackupNote("This Project has no backup folder yet. Create a backup first.");
      return;
    }
    await invoke("open_folder", { path: folder }).catch((e) =>
      setBackupNote(`Couldn't open the backup folder: ${e}`)
    );
  }

  async function restoreBackup() {
    setBackupNote("");
    try {
      const file = await openDialog({
        title: "Choose a backup to restore",
        defaultPath: await restoreStart(),
        filters: [{ name: "Wyrdwright backup", extensions: ["db"] }],
      });
      if (!file) return;
      setRestoring(true);
      // Takes a turn with backups, which can remove old files and images.
      const restored = await inTurn(async () => {
        await queue;
        return readBackup(file, projects);
      });
      setProjects((list) => [...list, ...restored.projects]);
      setArticles((list) => [...list, ...restored.articles]);
      setLinks((list) => [...list, ...restored.links]);
      setFamily((list) => [...list, ...restored.family]);
      setNames((list) => [...list, ...restored.names]);
      setPictures((list) => [...list, ...restored.pictures]);
      setPlaced((list) => [...list, ...restored.placed]);
      setCalendars((list) => [...list, ...restored.calendars]);
      setTimelines((list) => [...list, ...restored.timelines]);
      setTimelineEvents((list) => [...list, ...restored.timelineEvents]);
      setEventLinks((list) => [...list, ...restored.eventLinks]);
      setEventRelations((list) => [...list, ...restored.eventRelations]);
      setBloodlines((list) => [...list, ...restored.bloodlines]);
      setBloodlineCards((list) => [...list, ...restored.bloodlineCards]);
      setBloodlineLines((list) => [...list, ...restored.bloodlineLines]);
      setGroupNames((list) => [...list, ...restored.groupNames]);
      setMaps((list) => [...list, ...restored.maps]);
      setPins((list) => [...list, ...restored.pins]);
      setPinTypes((list) => [...list, ...restored.pinTypes]);
      setMapLabels((list) => [...list, ...restored.mapLabels]);
      setCategories((list) => [...list, ...restored.categories]);
      setPicCats((list) => [...list, ...restored.picCategories]);
      for (const d of restored.desks) desks.current[d.project_id] = d.content;
      setPads((all) => ({
        ...all,
        ...Object.fromEntries(
          restored.pads.map((d) => [d.project_id, readNotes(d.notes)])
        ),
      }));
      setWordLists((all) => ({
        ...all,
        ...Object.fromEntries(
          restored.wordLists.map((d) => [d.project_id, readWords(d.words)])
        ),
      }));
      // Back to what was open when the backup was made.
      for (const [id, view] of Object.entries(restored.views)) {
        views.current[id] = view;
        queue = queue
          .then(() =>
            db.execute(
              "INSERT OR REPLACE INTO settings (key, value) VALUES ($1, $2)",
              [`lastview:${id}`, JSON.stringify(view)]
            )
          )
          .catch((e) => setError(String(e)));
      }
      // A Project's backup, from the folder the app made for it: the restored
      // copy goes on backing up there.
      const from = file.replace(/[\\/][^\\/]*$/, "");
      const fromTag = folderTagOf(from);
      if (fromTag && restored.projects.length === 1) {
        const id = restored.projects[0].id;
        const root = from.replace(/[\\/][^\\/]*$/, "");
        queue = queue
          .then(async () => {
            await setSetting(backupAsKey(id), fromTag);
            await setSetting(folderKey(id), root);
          })
          .catch((e) => setError(String(e)));
      }
      openProject(restored.projects[0].id, restored.articles);
      const lost = restored.missing
        ? ` Image files not found: ${restored.missing}. They belong in an "images" folder beside the backup file.`
        : "";
      setBackupNote(
        `Restored as ${restored.projects.map((p) => p.name).join(", ")}.${lost}`
      );
    } catch (e) {
      setBackupNote(`Restore failed: ${e}`);
    } finally {
      setRestoring(false);
    }
  }

  // Parent and Child stay. Nationality can go once it has no links.
  const canDelete = (article: Article, f: Field) => {
    const side = sideOf(f);
    if (!side) return true;
    return (
      side === "Nationality" && !entriesFor(family, article.id, side).length
    );
  };

  // Family, Lineage and Dynasty of this Project's Characters (Trash aside).
  const grouped = mine.filter(
    (a) => a.type === ARTICLE && !a.deleted_at
  );
  const groupOf = (a: Article, g: Group) =>
    fieldsOf(a).find((f) => f.suggestion === g && !f.removed)?.value.trim() ?? "";
  // The bigger group the members of a smaller one are in, e.g. the Lineage
  // of the McCall Family. Leaves out the Characters in "skip".
  // Names remembered for this Project, used or not.
  const remembered = groupNames.filter((g) => g.project_id === projectId);
  const rememberedAs = (level: Group, name: string) =>
    remembered.find((g) => g.level === level && sameGroup(g.name, name));
  // Whether a Character outside "skip" uses this name.
  const inUse = (level: Group, name: string, skip = new Set<string>()) =>
    grouped.some((a) => !skip.has(a.id) && sameGroup(groupOf(a, level), name));
  // A name already known: used, or remembered.
  const knownGroup = (level: Group, name: string, skip = new Set<string>()) =>
    inUse(level, name, skip) || !!rememberedAs(level, name);
  // Failing that, the bigger group it was last remembered in.
  const biggerOf = (small: Group, name: string, skip: Set<string>) => {
    const big = GROUPS[GROUPS.indexOf(small) + 1];
    for (const a of grouped) {
      if (skip.has(a.id) || !sameGroup(groupOf(a, small), name)) continue;
      const value = groupOf(a, big);
      if (value) return value;
    }
    return rememberedAs(small, name)?.parent ?? "";
  };
  // The bigger group the Characters themselves say, ignoring what's remembered.
  const usedBiggerOf = (small: Group, name: string, skip: Set<string>) => {
    const big = GROUPS[GROUPS.indexOf(small) + 1];
    for (const a of grouped) {
      if (skip.has(a.id) || !sameGroup(groupOf(a, small), name)) continue;
      const value = groupOf(a, big);
      if (value) return value;
    }
    return "";
  };

  // Keeps note of the names a Character now has, and which bigger group each is in.
  function rememberGroups(values: Record<Group, string>[]) {
    const statements: [string, (string | number | null)[]][] = [];
    const added: GroupName[] = [];
    const changed = new Map<string, string>();
    for (const v of values) {
      GROUPS.forEach((level, i) => {
        const name = v[level];
        if (!name) return;
        const parent = i < GROUPS.length - 1 ? v[GROUPS[i + 1]] : "";
        const was =
          rememberedAs(level, name) ??
          added.find((g) => g.level === level && sameGroup(g.name, name));
        if (!was) {
          const row = { id: crypto.randomUUID(), project_id: projectId, level, name, parent };
          added.push(row);
          statements.push([
            "INSERT INTO char_groups (id, project_id, level, name, parent) VALUES ($1, $2, $3, $4, $5)",
            [row.id, row.project_id, level, name, parent],
          ]);
        } else if (parent && !sameGroup(changed.get(was.id) ?? was.parent, parent)) {
          if (added.includes(was)) was.parent = parent;
          else changed.set(was.id, parent);
          statements.push(["UPDATE char_groups SET parent = $1 WHERE id = $2", [parent, was.id]]);
        }
      });
    }
    if (!statements.length) return;
    setGroupNames((list) => [
      ...list.map((g) => (changed.has(g.id) ? { ...g, parent: changed.get(g.id)! } : g)),
      ...added,
    ]);
    saveAll(statements);
  }

  // Deleting a name: straight away if no Character uses it, else after a warning.
  function askForget(level: Group, name: string) {
    const users = grouped.filter((a) => sameGroup(groupOf(a, level), name));
    if (users.length) setForgetting({ level, name, users: users.map((a) => a.id) });
    else forgetGroup(level, name);
  }
  // Takes the name out of every article that has it, then forgets it.
  function forgetUsed(f: { level: Group; name: string; users: string[] }) {
    writeGroups(new Map(f.users.map((id) => [id, { [f.level]: "" }])));
    forgetGroup(f.level, f.name);
  }

  // Forgets a name, and that anything was in it.
  function forgetGroup(level: Group, name: string) {
    const smaller = GROUPS[GROUPS.indexOf(level) - 1];
    const gone = remembered.filter((g) => g.level === level && sameGroup(g.name, name));
    const freed = smaller
      ? remembered.filter((g) => g.level === smaller && sameGroup(g.parent, name))
      : [];
    setGroupNames((list) =>
      list.flatMap((g) =>
        gone.includes(g) ? [] : freed.includes(g) ? [{ ...g, parent: "" }] : [g]
      )
    );
    saveAll([
      ...gone.map((g): [string, string[]] => ["DELETE FROM char_groups WHERE id = $1", [g.id]]),
      ...freed.map((g): [string, string[]] => ["UPDATE char_groups SET parent = '' WHERE id = $1", [g.id]]),
    ]);
  }
  // What a group box offers: names used or remembered. When the smaller group
  // is already in one, that comes first; picking any other asks to move the
  // whole smaller group.
  function groupChoices(article: Article, g: Group) {
    const i = GROUPS.indexOf(g);
    let fixed = "";
    let small: Group | null = null;
    let smallName = "";
    if (i > 0) {
      small = GROUPS[i - 1];
      smallName = groupOf(article, small);
      fixed = smallName ? usedBiggerOf(small, smallName, new Set([article.id])) : "";
    }
    const names: string[] = [];
    for (const value of [
      ...grouped.map((a) => groupOf(a, g)),
      ...remembered.filter((r) => r.level === g).map((r) => r.name),
    ]) {
      if (value && !names.some((n) => sameGroup(n, value))) names.push(value);
    }
    names.sort((x, y) => x.localeCompare(y));
    const hints: Record<string, string> = {};
    if (fixed) {
      hints[fixed] = `the ${smallName} ${small}'s ${g}`;
      for (const n of names) {
        if (!sameGroup(n, fixed)) hints[n] = `moves the whole ${smallName} ${small}`;
      }
    }
    return {
      options: fixed ? [fixed, ...names.filter((n) => !sameGroup(n, fixed))] : names,
      hints,
      // Any name can be deleted; one in use asks first.
      forgettable: names,
    };
  }

  // Saves Family, Lineage and Dynasty changes, each to its own Character.
  function writeGroups(changes: Map<string, Partial<Record<Group, string>>>) {
    const now: Record<Group, string>[] = [];
    for (const [id, change] of changes) {
      const a = mine.find((x) => x.id === id);
      if (!a) continue;
      now.push({
        Family: change.Family ?? groupOf(a, "Family"),
        Lineage: change.Lineage ?? groupOf(a, "Lineage"),
        Dynasty: change.Dynasty ?? groupOf(a, "Dynasty"),
      });
      const fields = fieldsShown(a);
      if (!fields.some((f) => f.suggestion! in change && GROUPS.includes(f.suggestion as Group))) continue;
      changeFields(
        a,
        fields.map((f) =>
          GROUPS.includes(f.suggestion as Group) && f.suggestion! in change
            ? { ...f, value: change[f.suggestion as Group]! }
            : f
        )
      );
    }
    rememberGroups(now);
  }

  // Names already typed in articles (before 11 Dec, or in a restored backup)
  // are remembered once the Project's articles are loaded.
  const seeded = useRef<string | null>(null);
  useEffect(() => {
    if (!grouped.length || seeded.current === projectId) return;
    seeded.current = projectId;
    rememberGroups(
      grouped.map((a) => ({
        Family: groupOf(a, "Family"),
        Lineage: groupOf(a, "Lineage"),
        Dynasty: groupOf(a, "Dynasty"),
      }))
    );
  });

  // A Character's Family, Lineage or Dynasty changes, unless that would split
  // a group across two bigger ones: then a box asks what to do.
  function changeGroups(article: Article, change: Partial<Record<Group, string>>) {
    // Picking a Family fills in an empty Lineage and Dynasty with the ones it
    // already has.
    if (change.Family) {
      const skip = new Set([article.id]);
      const lineage = groupOf(article, "Lineage") || biggerOf("Family", change.Family, skip);
      if (!groupOf(article, "Lineage") && lineage) change = { ...change, Lineage: lineage };
      const dynasty = lineage && biggerOf("Lineage", lineage, skip);
      if (!groupOf(article, "Dynasty") && dynasty) change = { ...change, Dynasty: dynasty };
    }
    // Picking a Lineage brings its Dynasty with it; a new Lineage has none yet.
    if (change.Lineage && change.Dynasty === undefined) {
      const used = knownGroup("Lineage", change.Lineage, new Set([article.id]));
      const dynasty = biggerOf("Lineage", change.Lineage, new Set([article.id]));
      if (!used) change = { ...change, Dynasty: "" };
      else if (dynasty) change = { ...change, Dynasty: dynasty };
    }
    const now = (g: Group) => change[g] ?? groupOf(article, g);
    for (let i = 0; i < GROUPS.length - 1; i++) {
      const small = GROUPS[i];
      const big = GROUPS[i + 1];
      const name = now(small);
      const wanted = now(big);
      if (!name || !wanted) continue;
      const already = usedBiggerOf(small, name, new Set([article.id]));
      if (already && !sameGroup(already, wanted)) {
        setClash({ article, change, small, big, name, wanted, already });
        return;
      }
    }
    writeGroups(new Map([[article.id, change]]));
  }

  // Moves everyone in the smaller group into the wanted bigger group. Moving a
  // Family into a Lineage that has a Dynasty puts its members in that too.
  function moveGroup(c: GroupClash) {
    const members = grouped.filter(
      (a) => a.id === c.article.id || sameGroup(groupOf(a, c.small), c.name)
    );
    const skip = new Set(members.map((a) => a.id));
    const top = c.big === "Lineage" ? biggerOf("Lineage", c.wanted, skip) : "";
    // A Lineage nobody else is in yet is new: it has no Dynasty.
    const fresh = c.big === "Lineage" && !knownGroup("Lineage", c.wanted, skip);
    const changes = new Map<string, Partial<Record<Group, string>>>();
    for (const a of members) {
      const change: Partial<Record<Group, string>> =
        a.id === c.article.id ? { ...c.change } : {};
      change[c.big] = c.wanted;
      if (fresh) change.Dynasty = "";
      else if (top) change.Dynasty = top;
      changes.set(a.id, change);
    }
    writeGroups(changes);
  }

  // The box for an ordinary field's text.
  const valueBox = (article: Article, f: Field) => (
    <textarea
      aria-label={f.name}
      title={f.suggestion === "Known as" ? KNOWN_AS_NOTE : undefined}
      rows={1}
      placeholder="..."
      readOnly={inTrash}
      value={f.value}
      onChange={(e) => changeField(article, f.key, { value: e.target.value })}
    />
  );

  // Where you are on a Timeline isn't an edit, so it needs no new backup.
  function rememberTimeline(id: string, view: string) {
    setTimelines((list) =>
      list.map((t) => (t.id === id ? { ...t, view } : t))
    );
    queue = queue
      .then(() =>
        db.execute("UPDATE timelines SET view = $1 WHERE id = $2", [view, id])
      )
      .catch((e) => setError(String(e)));
  }

  // Where you are on a Bloodline isn't an edit either.
  function rememberBloodline(id: string, view: string) {
    setBloodlines((list) =>
      list.map((b) => (b.id === id ? { ...b, view } : b))
    );
    queue = queue
      .then(() =>
        db.execute("UPDATE bloodlines SET view = $1 WHERE id = $2", [view, id])
      )
      .catch((e) => setError(String(e)));
  }

  // The first time a Project's maps are opened, it gets the starting pin
  // types (not again, even if they're all deleted). Not an edit either.
  const ensurePinTypes = useCallback((project: string) => {
    if (seededTypes.has(project)) return;
    seededTypes.add(project);
    queue = queue
      .then(async () => {
        const have = await db.select<{ n: number }[]>(
          "SELECT count(*) AS n FROM pin_types WHERE project_id = $1",
          [project]
        );
        if (have[0].n > 0 || (await getSetting(`pintypes:${project}`))) return;
        const made: PinTypeRow[] = DEFAULT_PIN_TYPES.map((t) => ({
          ...t,
          id: crypto.randomUUID(),
          project_id: project,
          hidden: 0,
        }));
        for (const t of made) {
          await db.execute(
            `INSERT INTO pin_types (${PIN_TYPE_COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6)`,
            [t.id, t.project_id, t.name, t.colour, t.symbol, t.hidden]
          );
        }
        await setSetting(`pintypes:${project}`, "1");
        setPinTypes((list) => [...list, ...made]);
      })
      .catch((e) => setError(String(e)));
  }, []);

  // Where you are on a map isn't an edit either.
  function rememberMap(id: string, view: string) {
    setMaps((list) => list.map((m) => (m.id === id ? { ...m, view } : m)));
    queue = queue
      .then(() => db.execute("UPDATE maps SET view = $1 WHERE id = $2", [view, id]))
      .catch((e) => setError(String(e)));
  }

  const project = projects.find((p) => p.id === projectId);
  const visible = mine.filter((a) => !!a.deleted_at === inTrash);
  const open = visible.find((a) => a.id === openId);
  // Where the open article is mentioned on the Desk. A Desk document is never
  // changed in place, so a new one means there were edits to look through.
  const deskDoc = editor && !editor.isDestroyed ? editor.state.doc : null;
  const openNames = open ? namesOf(open).join("\n") : "";
  const mentions = useMemo(
    () => (deskDoc && openNames ? mentionsOf(deskDoc, openNames.split("\n")) : []),
    [deskDoc, openNames]
  );

  // Shows a mention on the Desk: the cursor goes to it, and every mention in
  // that paragraph pulses five times in the accent colour.
  function showMention(m: Mention) {
    if (busy || document.querySelector("dialog[open]")) return;
    if (!desk) toggleDesk();
    const together = mentions.flatMap((g) => g.list).filter((x) => x.block === m.block);
    window.setTimeout(() => {
      if (!editor || editor.isDestroyed) return;
      if (m.to > editor.state.doc.content.size) return;
      editor.chain().focus().setTextSelection(m.from).scrollIntoView().run();
      // A frame later, once the page has scrolled.
      window.requestAnimationFrame(() => pulseText(editor.view, together));
    }, 150);
  }
  // Live articles, as the Articles search bar sees them.
  const searchable: Searchable[] = useMemo(
    () =>
      mine
        .filter((a) => !a.deleted_at)
        .map((a) => ({
          id: a.id,
          title: a.title,
          type: a.type,
          texts: [
            a.summary,
            ...fieldsOf(a)
              .filter((f) => !f.removed)
              .map((f) => (f.link && mine.find((x) => x.id === f.link)?.title) || f.value),
            a.other_names,
            a.tags,
            a.body,
          ].filter(Boolean),
        })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [articles, projectId]
  );
  // Everything the Project search looks through, built when its page opens
  // (and again when the Desk or any text changes).
  const searchItems: SearchItem[] = useMemo(() => {
    if (!inSearch) return [];
    const out: SearchItem[] = [];
    // The Desk: one result for each paragraph, with the heading it falls under.
    if (editor && !editor.isDestroyed) {
      let under = "";
      let count = 0;
      editor.state.doc.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        const text = node.textBetween(0, node.content.size, undefined, "\n");
        if (text.trim()) {
          count++;
          const heading = node.type.name === "heading";
          if (heading) under = text;
          out.push({
            module: "Desk",
            key: `desk ${pos}`,
            title: heading ? text : `Paragraph ${count}`,
            where: heading || !under ? "" : `Under: ${under}`,
            texts: heading ? [] : [text],
            target: { kind: "desk", pos },
          });
        }
        return false;
      });
    }
    for (const n of pads[projectId] ?? []) {
      out.push({
        module: "Scratchpad",
        key: `note ${n.id}`,
        title: n.text.trim().split("\n")[0].slice(0, 60) || "Empty Note",
        where: n.pid ? "Attached to a paragraph" : "Free Note",
        texts: [n.text],
        target: { kind: "note", id: n.id },
      });
    }
    for (const a of mine) {
      const trashed = !!a.deleted_at;
      out.push({
        module: trashed ? "Trash" : "Articles",
        key: `article ${a.id}`,
        title: a.title || "Untitled",
        where: trashed ? "Article" : "",
        texts: [
          a.summary,
          ...fieldsOf(a)
            .filter((f) => !f.removed)
            // A linked field is found by the linked article's name now, and
            // by the text it shows.
            .map((f) =>
              [(f.link && mine.find((x) => x.id === f.link)?.title) || f.value, f.link ? f.shown : ""]
                .filter(Boolean)
                .join("\n")
            ),
          // The text Connections and Related links show, like "Avalonian".
          ...family
            .filter((r) => (r.parent_id === a.id || r.child_id === a.id) && labelIn(r, a.id))
            .map((r) => labelIn(r, a.id)),
          ...links.filter((l) => l.a === a.id || l.b === a.id).map((l) => linkLabel(l, a.id)),
          a.other_names,
          a.tags,
          a.body,
        ].filter(Boolean),
        target: { kind: "article", id: a.id, trashed },
      });
    }
    for (const p of pictures) {
      if (p.project_id !== projectId) continue;
      const trashed = !!p.deleted_at;
      out.push({
        module: trashed ? "Trash" : "Gallery",
        key: `picture ${p.id}`,
        title: p.name || "Unnamed image",
        where: trashed ? "Image" : "",
        texts: [p.caption, p.tags].filter(Boolean),
        target: { kind: "picture", id: p.id, trashed },
      });
    }
    const mineCalendars = calendars.filter((c) => c.project_id === projectId);
    for (const row of mineCalendars) {
      for (const h of calendarHits(row)) {
        out.push({
          module: "Calendars",
          key: `calendar ${row.id} ${h.kind} ${h.id}`,
          title: h.title,
          where: h.kind + (mineCalendars.length > 1 ? `, ${h.calName}` : ""),
          texts: h.texts,
          target: { kind: "calendar", focus: { calId: row.id, date: h.date, pick: h.pick } },
        });
      }
    }
    for (const e of timelineEvents) {
      if (e.project_id !== projectId) continue;
      const trashed = !!e.deleted_at;
      const where = timelines.find((t) => t.id === e.timeline_id)?.name || "Timeline";
      out.push({
        module: trashed ? "Trash" : "Timelines",
        key: `event ${e.id}`,
        title: e.title || "Untitled Event",
        where: trashed ? `Event, ${where}` : where,
        texts: [e.note].filter(Boolean),
        target: { kind: "event", id: e.id, trashed },
      });
    }
    for (const c of bloodlineCards) {
      if (c.project_id !== projectId) continue;
      const trashed = !!c.deleted_at;
      const a = c.article_id ? articles.find((x) => x.id === c.article_id) : undefined;
      const shown = shownCard(c, a && characterOf(a));
      const where = bloodlines.find((b) => b.id === c.bloodline_id)?.name || "Bloodline";
      out.push({
        module: trashed ? "Trash" : "Bloodlines",
        key: `card ${c.id}`,
        title: shown.name || "Unnamed",
        where: trashed ? `Card, ${where}` : where,
        texts: [shown.born, shown.died, shown.summary].filter(Boolean),
        target: { kind: "card", id: c.id, trashed },
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    inSearch,
    desk,
    projectId,
    articles,
    pictures,
    calendars,
    timelines,
    timelineEvents,
    bloodlines,
    bloodlineCards,
    pads,
    placed,
    family,
    links,
  ]);

  // Opens a result of the Project search where it is, and picks it out.
  function openSearchResult(target: SearchTarget, words: string[]) {
    if (busy || document.querySelector("dialog[open]")) return;
    // Coming back to the search shows the full list of results again.
    setSearchState((s) => ({ ...s, module: null }));
    switch (target.kind) {
      case "desk":
        // The Desk page, with the first match selected. (The search page stays
        // as it was, for when you come back.)
        if (!desk) toggleDesk();
        window.setTimeout(() => {
          if (!editor || editor.isDestroyed) return;
          const node = editor.state.doc.nodeAt(target.pos);
          if (!node) return;
          const text = node.textBetween(0, node.content.size, undefined, "\n");
          const [a, b] = spans(text, words)[0] ?? [0, 0];
          editor
            .chain()
            .focus()
            .setTextSelection({ from: target.pos + 1 + a, to: target.pos + 1 + b })
            .scrollIntoView()
            .run();
        }, 150);
        return;
      case "note":
        if (!desk) toggleDesk();
        setPadOpen(true);
        setNoteJump((j) => ({ id: target.id, n: (j?.n ?? 0) + 1 }));
        return;
      case "article":
        setInTrash(target.trashed);
        show(target.id);
        page.current?.scrollTo(0, 0);
        setReveal({ words });
        return;
      case "picture":
        if (target.trashed) {
          setInTrash(true);
          showBinned(target.id);
        } else {
          openGallery();
          setLooking(target.id);
        }
        return;
      case "event": {
        if (target.trashed) {
          setInTrash(true);
          showBinnedEvent(target.id);
          return;
        }
        const event = timelineEvents.find((e) => e.id === target.id);
        if (event) showEvent(event);
        return;
      }
      case "card": {
        if (target.trashed) {
          setInTrash(true);
          showBinnedCard(target.id);
          return;
        }
        const card = bloodlineCards.find((c) => c.id === target.id);
        if (card) showCard(card);
        return;
      }
      case "calendar":
        if (inTrash) switchView(false);
        setInSearch(false);
        setInSettings(false);
        setInGallery(false);
        setInTimelines(false);
        setInBloodlines(false);
        setInMaps(false);
        setCalendarId(target.focus.calId);
        setCalendarJump((j) => ({ ...target.focus, n: (j?.n ?? 0) + 1 }));
        setInCalendars(true);
        page.current?.scrollTo(0, 0);
        return;
    }
  }

  // Ctrl+Shift+F, from anywhere: the Project search, filled in with the text
  // selected, if any and short.
  const openSearch = useRef<() => void>(() => {});
  openSearch.current = () => {
    if (busy || !ready || document.querySelector("dialog[open]")) return;
    if (!inSearch) {
      let picked = "";
      if (desk && editor && !editor.isDestroyed) {
        const { from, to } = editor.state.selection;
        picked = editor.state.doc.textBetween(from, to, " ");
      } else {
        picked = window.getSelection()?.toString() ?? "";
      }
      picked = picked.trim();
      if (picked && picked.length <= 60 && !picked.includes("\n")) {
        setSearchState({ query: picked, module: null });
      }
    }
    goToFeature("search");
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.ctrlKey &&
        event.shiftKey &&
        !event.altKey &&
        !event.metaKey &&
        event.key.toLowerCase() === "f"
      ) {
        event.preventDefault();
        event.stopPropagation();
        openSearch.current();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
  // The calendar in use, which Born and Died dates are chosen from.
  const useRow =
    calendars.find((c) => c.project_id === projectId && c.in_use === 1) ??
    calendars.find((c) => c.project_id === projectId);
  const useCal = useRow ? readCalendar(useRow.data) : null;
  // Biological parents and children ("parent" links only; step, foster,
  // adoptive, guardian and other links don't count) that are linked to articles
  // outside the Trash, with their Born text.
  const kinOf = (a: Article): Kin => {
    const biological = ["parent"];
    const bornOf = (id: string | null) => {
      const o = id ? mine.find((x) => x.id === id) : undefined;
      if (!o || o.deleted_at) return null;
      return {
        name: o.title || "Untitled",
        born: fieldsOf(o).find((f) => f.suggestion === "Born")?.value ?? "",
      };
    };
    const rows = family.filter(
      (r) => r.kind === "family" && biological.includes(r.relationship)
    );
    return {
      parents: rows.flatMap((r) => (r.child_id === a.id ? bornOf(r.parent_id) ?? [] : [])),
      children: rows.flatMap((r) => (r.parent_id === a.id ? bornOf(r.child_id) ?? [] : [])),
    };
  };
  // Born and Died checked against it, and the Age worked out from them.
  const datesOf = (a: Article) => {
    if (!useCal) return null;
    const fields = fieldsOf(a);
    const text = (name: string) => fields.find((f) => f.suggestion === name)?.value ?? "";
    // An End of "present" (still going on) counts to the present day, like none.
    const end = text("Died") === "present" ? "" : text("Died");
    return reportDates(useCal, text("Born"), end, kinOf(a));
  };
  const openDates = open ? datesOf(open) : null;
  // Experimental: the open article's date labels, and its Start date.
  const fieldValue = (a: Article, name: string) =>
    fieldsOf(a).find((f) => f.suggestion === name)?.value ?? "";
  const openPair = open ? pairOf(fieldsOf(open)) : DATE_PAIRS[0].split("/");
  const openStart = open ? fieldValue(open, "Born") : "";
  const projectTimelines = timelines.filter((t) => t.project_id === projectId);
  // Experimental: an empty End (and an Age with nothing worked out) stays off
  // the page, unless End was just added or the Start date is being changed.
  // Experimental: the Events section. The article's own Events (from Key
  // date) and the Timeline Events linked to it, by date, undated last. An own
  // Event already on a Timeline shows that Timeline instead of a second line.
  const keyEvents = (a: Article) => {
    const own = fieldsShown(a).filter((f) => f.suggestion === "Event");
    const linked = timelineEvents.filter(
      (e) =>
        !e.deleted_at &&
        eventLinks.some((l) => l.event_id === e.id && l.article_id === a.id)
    );
    const ownOn = (f: Field) => linked.filter((e) => e.source === `${a.id}|${f.key}`);
    const rows = [
      ...own.map((f) => ({ key: f.key, when: f.date ?? "", f, e: null as EventRow | null })),
      ...linked
        .filter((e) => !own.some((f) => ownOn(f).includes(e)))
        .map((e) => ({ key: e.id, when: e.starts, f: null as Field | null, e })),
    ].map((r) => {
      const slot = useCal && r.when ? slotOf(useCal, r.when) : null;
      return { ...r, date: slot?.kind === "date" ? slot.date : null };
    });
    rows.sort((x, y) =>
      x.date && y.date && useCal ? compareDates(useCal, x.date, y.date) : x.date ? -1 : y.date ? 1 : 0
    );
    if (!rows.length && inTrash) return null;
    const timelineName = (e: EventRow) =>
      timelines.find((t) => t.id === e.timeline_id)?.name || "Untitled Timeline";
    return (
      <section className="related" aria-label="Events">
        <h2>Events</h2>
        <ul className="key-events">
          {rows.map(({ key, f, e, date }) =>
            f ? (
              <li key={key} className="key-date">
                <DateEntry
                  key={`${f.key}/${pickersOpen[f.key] ?? 0}`}
                  startOpen={freshPickers.has(f.key)}
                  cal={useCal}
                  value={f.date ?? ""}
                  role="born"
                  what="Event date"
                  notBefore={null}
                  notAfter={null}
                  notes={[]}
                  readOnly={inTrash}
                  onChange={(d) => changeField(a, f.key, { date: d })}
                  // An Event left with no date and no text goes again.
                  onPicking={(picking) => {
                    if (!picking) setTimeout(() => dropEmptyEvent(a.id, f.key));
                  }}
                />
                <input
                  aria-label="Event text"
                  placeholder="Text..."
                  readOnly={inTrash}
                  value={f.value}
                  onChange={(ev) => changeField(a, f.key, { value: ev.target.value })}
                  // Enter presses the date picker's Set (or OK) button.
                  onKeyDown={(ev) => {
                    if (ev.key !== "Enter") return;
                    const buttons = [
                      ...(ev.currentTarget.closest("li")?.querySelectorAll<HTMLButtonElement>(".cal-picker button") ?? []),
                    ];
                    const press =
                      buttons.find((b) => b.textContent === "OK") ??
                      buttons.find((b) => b.textContent === "Set");
                    if (press && !press.disabled) {
                      ev.preventDefault();
                      press.click();
                    }
                  }}
                />
                {ownOn(f).map((on) => (
                  <button
                    key={on.id}
                    className="jump"
                    title="Open this Event on its Timeline"
                    onClick={() => showEvent(on)}
                  >
                    {timelineName(on)}
                  </button>
                ))}
                {!inTrash && (
                  <AddToTimeline
                    timelines={projectTimelines}
                    taken={timelinesWith(`${a.id}|${f.key}`)}
                    disabled={!(f.date ?? "").trim()}
                    onAdd={(t) => putOnTimeline(a, t, f.value.trim() || a.title, f.date ?? "", null, `${a.id}|${f.key}`)}
                  />
                )}
                {!inTrash && (
                  <button
                    className="remove"
                    aria-label="Delete this Event"
                    title="Delete this Event"
                    onClick={() => removeField(a, f)}
                    onBlur={() => setRemoving(null)}
                  >
                    {removing === f.key ? "Click again to delete" : "\u00d7"}
                  </button>
                )}
              </li>
            ) : (
              <li key={key}>
                {inTrash ? (
                  <span>{e!.title || "Untitled Event"}</span>
                ) : (
                  <button className="jump" title="Open this Event on its Timeline" onClick={() => showEvent(e!)}>
                    {e!.title || "Untitled Event"}
                  </button>
                )}
                <small>
                  {date && useCal ? shortDate(useCal, date) : "date not on this calendar"}
                  {" \u00b7 "}
                  {timelineName(e!)}
                </small>
              </li>
            )
          )}
        </ul>
        {!inTrash && (
          <button title="Add an Event to this article" className="make create-event" onClick={() => addKeyDate(a, "Event")}>
            Create event
          </button>
        )}
      </section>
    );
  };
  const tucked = (a: Article, f: Field) =>
    a.type === "Experimental" &&
    // Events show in the Events section instead.
    (f.suggestion === "Event" ||
      (f.suggestion === "Died" && !f.value.trim() && !endShown) ||
      (f.suggestion === "Age" && !(a.id === open?.id && openDates?.age)));
  // Timelines that already have an Event made from these dates.
  const timelinesWith = (source: string) =>
    new Set(
      timelineEvents.filter((e) => !e.deleted_at && e.source === source).map((e) => e.timeline_id)
    );
  const missing = open ? missingDefaults(fieldsShown(open), templateOf(open, fieldsShown(open))) : [];
  const layout = open && layoutOf(open);
  const editing = arranging && !inTrash;
  // The open article's images, the main one apart from the rest.
  const pictureOf = (entry: ArticleImage) =>
    pictures.find((p) => p.id === entry.image_id);
  const inArticle = placed.filter(
    (p) => p.article_id === open?.id && isShown(p)
  );
  const mainImage = inArticle.find((p) => p.is_main);
  const otherImages = inArticle.filter((p) => !p.is_main);
  const mainPicture = mainImage && pictureOf(mainImage);
  // Removed while it was the main image.
  const removedMain = removedImages.filter((p) => p.is_main);
  // How many other articles have this image.
  const othersUsing = (entry: ArticleImage) =>
    placed.filter(
      (p) => p.image_id === entry.image_id && p.article_id !== entry.article_id
    ).length;
  const undoLine = (entry: ArticleImage) => {
    const picture = pictureOf(entry);
    const others = othersUsing(entry);
    return (
      <div key={entry.id} className="undo">
        <p>
          Removed {picture?.name}.{" "}
          <button title="Undo (Ctrl+Z)" onClick={() => undoImage(entry)}>Undo</button>
        </p>
        <label>
          <input
            type="checkbox"
            checked={!!picture?.deleted_at}
            onChange={(e) =>
              e.target.checked
                ? trashPicture(entry.image_id)
                : restorePicture(entry.image_id)
            }
          />{" "}
          Delete from Gallery?
        </label>
        {others > 0 && (
          <p className="warning">
            Used by {others} other {others === 1 ? "article" : "articles"}.
            Deleting hides it there too.
          </p>
        )}
      </div>
    );
  };
  const viewed = inArticle.find((p) => p.id === viewing);
  const viewedPicture = viewed && pictureOf(viewed);
  // Other articles in this Project that use the image being viewed.
  const alsoIn = mine.filter(
    (a) =>
      a.id !== open?.id &&
      placed.some((p) => p.article_id === a.id && p.image_id === viewed?.image_id)
  );
  // Newest first.
  const gallery = pictures
    .filter((p) => p.project_id === projectId && !p.deleted_at)
    .reverse();
  const bin = trashedImages(pictures);
  const binnedImage = inTrash ? bin.find((p) => p.id === binned) : undefined;
  const eventBin = trashedEvents(timelineEvents);
  const binnedEventRow = inTrash
    ? eventBin.find((e) => e.id === binnedEvent)
    : undefined;
  const cardBin = trashedCards(bloodlineCards);
  const binnedCardRow = inTrash
    ? cardBin.find((c) => c.id === binnedCard)
    : undefined;
  // An Event's dates in words, for the Trash.
  const eventDates = (e: EventRow) => {
    const words = (value: string) => {
      if (value === "present") return "the present day";
      const slot = useCal ? slotOf(useCal, value) : null;
      if (slot?.kind === "date") return formatDate(useCal!, slot.date);
      return "a date not on the calendar in use";
    };
    return e.ends ? `${words(e.starts)} to ${words(e.ends)}` : words(e.starts);
  };
  // How many articles have an image, and how many of those are in the Trash.
  const useCount = (id: string) => {
    const users = mine.filter((a) =>
      placed.some((p) => p.article_id === a.id && p.image_id === id)
    );
    const trashed = users.filter((a) => a.deleted_at).length;
    const count = `${users.length} ${users.length === 1 ? "article" : "articles"}`;
    return `Used by ${count}${trashed ? ` (${trashed} in the Trash)` : ""}.`;
  };
  // Those the open article doesn't have yet.
  const unused = gallery.filter(
    (p) => !inArticle.some((entry) => entry.image_id === p.id)
  );
  const looked = gallery.find((p) => p.id === looking);
  // Each article using the image being looked at, with its own words for it.
  const uses = mine.flatMap((a) =>
    placed
      .filter((p) => p.article_id === a.id && p.image_id === looked?.id)
      .map((entry) => ({ article: a, entry }))
  );
  // An article's name, as a link unless it's in the Trash.
  // For the Calendars day panel: this Project's Article dates (Start and End,
  // and each Event) and its Timeline Events. A date put on a Timeline shows
  // once, as the Article's, with a link to the Timeline too.
  function dayItems(): DayItem[] {
    const live = timelineEvents.filter((e) => e.project_id === projectId && !e.deleted_at);
    const timelineName = (id: string) =>
      timelines.find((t) => t.id === id)?.name || "Untitled Timeline";
    const onTimeline = (source: string) => {
      const e = live.find((x) => x.source === source);
      return e ? { label: `On ${timelineName(e.timeline_id)}`, open: () => showEvent(e) } : undefined;
    };
    const fromArticles = mine
      .filter((a) => !a.deleted_at)
      .flatMap((a): DayItem[] => {
        const fields = fieldsShown(a);
        const title = a.title || "Untitled";
        const open = () => {
          setInTrash(false);
          jump(a.id);
        };
        const born = fields.find((f) => f.suggestion === "Born");
        const died = fields.find((f) => f.suggestion === "Died");
        const [startWord, endWord] = pairOf(fields);
        const pair: DayItem[] =
          born?.value.trim()
            ? [{
                key: `${a.id} pair`,
                title,
                starts: born.value,
                ends: died?.value.trim() ? died.value : null,
                startWord,
                endWord,
                single: startWord,
                open,
                also: onTimeline(`${a.id}|pair`),
              }]
            : [];
        const events = fields
          .filter((f) => f.suggestion === "Event" && f.date)
          .map((f): DayItem => ({
            key: `${a.id} ${f.key}`,
            title,
            starts: f.date!,
            ends: null,
            startWord: "",
            endWord: "",
            single: f.value.trim() || "Event",
            open,
            also: onTimeline(`${a.id}|${f.key}`),
          }));
        return [...pair, ...events];
      });
    const tied = (e: EventRow) => {
      const from = e.source?.split("|")[0];
      return !!from && mine.some((a) => a.id === from && !a.deleted_at);
    };
    const fromTimelines = live
      .filter((e) => !tied(e))
      .map((e): DayItem => ({
        key: `event ${e.id}`,
        title: e.title || "Untitled",
        starts: e.starts,
        ends: e.ends,
        startWord: `begins (${timelineName(e.timeline_id)})`,
        endWord: `ends (${timelineName(e.timeline_id)})`,
        single: timelineName(e.timeline_id),
        open: () => showEvent(e),
      }));
    return [...fromArticles, ...fromTimelines];
  }

  const articleLink = (a: Article) =>
    a.deleted_at ? (
      `${a.title || "Untitled"} (in Trash)`
    ) : (
      <button
        className="jump"
        onClick={() => {
          setInTrash(false);
          jump(a.id);
        }}
      >
        {a.title || "Untitled"}
      </button>
    );
  // Nothing else can be touched while files are being copied in or out.
  const busy = restoring || adding;
  // Where dropped or pasted images would go: the Gallery or the open article.
  const takes =
    !desk &&
    !busy &&
    !inTrash &&
    !inSearch &&
    !inCalendars &&
    !inTimelines &&
    !inBloodlines &&
    !inMaps &&
    (inGallery || !!open);
  receive.current = takes
    ? (images) => {
        // Not while a box is up.
        if (document.querySelector("dialog[open]")) return false;
        addImages(inGallery ? undefined : open, images);
        return true;
      }
    : null;
  const dropping =
    dragging && takes && !document.querySelector("dialog[open]");
  const asked = mine.find((a) => a.id === asking);
  const trashedArticles = mine.filter((a) => a.deleted_at);
  // Everything in this Project's Trash.
  const trashCount =
    trashedArticles.length + bin.length + eventBin.length + cardBin.length;
  // At the bottom of each module's list: opens the Trash.
  const trashButton = (
    <button title="Open the Trash"
      className="new trash-link"
      disabled={!ready}
      onClick={() => goToFeature("trash")}
    >
      Trash ({trashCount})
    </button>
  );
  // Trashed articles that live articles still link to, and whether any of
  // them still needs an answer.
  // What "Delete all" or "Delete selected" would delete.
  const emptyChosen = (id: string) => !emptyOnly || emptyOnly.has(id);
  const doomedArticles = trashedArticles.filter((a) => emptyChosen(a.id));
  const doomedImages = bin.filter((p) => emptyChosen(p.id));
  const doomedEvents = eventBin.filter((e) => emptyChosen(e.id));
  const doomedCards = cardBin.filter((c) => emptyChosen(c.id));
  const doomedLinked = doomedArticles.filter((a) => stillLinked(a) > 0);
  const needAnswer = doomedLinked.some((a) => !a.name_choice);
  const toTrash = mine.find((a) => a.id === trashing);
  // The user's own categories in this Project.
  const myCats = categories.filter((c) => c.project_id === projectId);
  const catIds = new Set(myCats.map((c) => c.id));
  // The category an article is in ("" for Uncategorised).
  const catOf = (a: Article) =>
    a.category && catIds.has(a.category) ? a.category : "";
  const parentOf = (c: Category) => (catIds.has(c.parent) ? c.parent : "");
  const byCatName = (x: Category, y: Category) => nameOrder(x.name, y.name);
  const childCats = (parent: string) =>
    myCats.filter((c) => parentOf(c) === parent).sort(byCatName);
  // Whether category "id" sits somewhere inside category "outer".
  const isInside = (id: string, outer: string) => {
    const seen = new Set<string>();
    let c = myCats.find((x) => x.id === id);
    while (c && !seen.has(c.id)) {
      seen.add(c.id);
      const up = parentOf(c);
      if (!up) return false;
      if (up === outer) return true;
      c = myCats.find((x) => x.id === up);
    }
    return false;
  };
  // Every category, in list order, with how deep it sits.
  const catTree: { c: Category; depth: number }[] = [];
  const addTree = (parent: string, depth: number) => {
    for (const c of childCats(parent)) {
      catTree.push({ c, depth });
      addTree(c.id, depth + 1);
    }
  };
  addTree("", 0);

  // Adds a category at the top level and lets you name it straight away.
  function newCategory() {
    const c: Category = {
      id: crypto.randomUUID(),
      project_id: projectId,
      name: "New category",
      parent: "",
    };
    save("INSERT INTO categories (id, project_id, name, parent) VALUES ($1, $2, $3, $4)", [
      c.id,
      c.project_id,
      c.name,
      c.parent,
    ]);
    setCategories((list) => [...list, c]);
    setRenamingCat({ id: c.id, name: "", fresh: true });
    return c;
  }

  // Ends naming a category. A blank name keeps the old one, except that a
  // category just made and left blank (or Esc) goes again.
  function finishCatRename(keep: boolean) {
    const r = renamingCat;
    if (!r) return;
    setRenamingCat(null);
    const name = r.name.trim();
    if (!keep || !name) {
      if (r.fresh) removeCategory(r.id);
      return;
    }
    const c = myCats.find((x) => x.id === r.id);
    if (!c || c.name === name) return;
    save("UPDATE categories SET name = $1 WHERE id = $2", [name, r.id]);
    setCategories((list) => list.map((x) => (x.id === r.id ? { ...x, name } : x)));
  }

  // Deleting a category asks first, unless nothing is in it.
  function askDeleteCategory(c: Category) {
    setRenamingCat(null);
    const used =
      mine.some((a) => a.category === c.id) || myCats.some((x) => parentOf(x) === c.id);
    if (used) setDeletingCat(c);
    else removeCategory(c.id);
  }

  // Its articles become Uncategorised (Trash too); categories inside it move
  // up a level.
  function removeCategory(id: string) {
    const c = categories.find((x) => x.id === id);
    if (!c) return;
    const up = parentOf(c);
    saveAll([
      ["UPDATE articles SET category = NULL WHERE category = $1", [id]],
      ["UPDATE categories SET parent = $1 WHERE parent = $2", [up, id]],
      ["DELETE FROM categories WHERE id = $1", [id]],
    ]);
    setArticles((list) => list.map((a) => (a.category === id ? { ...a, category: null } : a)));
    setCategories((list) =>
      list.flatMap((x) => (x.id === id ? [] : x.parent === id ? [{ ...x, parent: up }] : [x]))
    );
  }

  // Puts an article in a category ("" for Uncategorised). Not an edit of its
  // text, so it doesn't move it up the Recent list.
  function setArticleCategory(id: string, category: string) {
    const value = category || null;
    save("UPDATE articles SET category = $1 WHERE id = $2", [value, id]);
    setArticles((list) => list.map((a) => (a.id === id ? { ...a, category: value } : a)));
    if (category) setCatOpen(category, true);
  }

  // Puts a category inside another ("" for the top level).
  function moveCategory(id: string, parent: string) {
    if (id === parent || (parent && isInside(parent, id))) return;
    const c = myCats.find((x) => x.id === id);
    if (!c || parentOf(c) === parent) return;
    save("UPDATE categories SET parent = $1 WHERE id = $2", [parent, id]);
    setCategories((list) => list.map((x) => (x.id === id ? { ...x, parent } : x)));
    if (parent) setCatOpen(parent, true);
  }

  // The Gallery's own categories in this Project.
  const myPicCats = picCats.filter((c) => c.project_id === projectId);
  const picCatIds = new Set(myPicCats.map((c) => c.id));
  // The Gallery category shown (null for All images), if it still exists.
  const galleryCat =
    galleryPrefs.cat === null || galleryPrefs.cat === "" || picCatIds.has(galleryPrefs.cat)
      ? galleryPrefs.cat
      : null;

  function addPicCategory(parent = "") {
    const c: Category = {
      id: crypto.randomUUID(),
      project_id: projectId,
      name: "New category",
      parent,
    };
    save("INSERT INTO pic_categories (id, project_id, name, parent) VALUES ($1, $2, $3, $4)", [
      c.id,
      c.project_id,
      c.name,
      c.parent,
    ]);
    setPicCats((list) => [...list, c]);
    return c.id;
  }

  function renamePicCategory(id: string, name: string) {
    save("UPDATE pic_categories SET name = $1 WHERE id = $2", [name, id]);
    setPicCats((list) => list.map((x) => (x.id === id ? { ...x, name } : x)));
  }

  // Its images (Trash too) go up to the category it sits in, or else become
  // Uncategorised; categories inside it move up a level.
  function removePicCategory(id: string) {
    const c = picCats.find((x) => x.id === id);
    if (!c) return;
    const up = picCatIds.has(c.parent) ? c.parent : "";
    saveAll([
      ["UPDATE images SET category = $1 WHERE category = $2", [up || null, id]],
      ["UPDATE pic_categories SET parent = $1 WHERE parent = $2", [up, id]],
      ["DELETE FROM pic_categories WHERE id = $1", [id]],
    ]);
    setPictures((list) =>
      list.map((p) => (p.category === id ? { ...p, category: up || null } : p))
    );
    setPicCats((list) =>
      list.flatMap((x) => (x.id === id ? [] : x.parent === id ? [{ ...x, parent: up }] : [x]))
    );
  }

  function movePicCategory(id: string, parent: string) {
    save("UPDATE pic_categories SET parent = $1 WHERE id = $2", [parent, id]);
    setPicCats((list) => list.map((x) => (x.id === id ? { ...x, parent } : x)));
  }

  // Puts an image in a Gallery category ("" for Uncategorised).
  function setPictureCategory(id: string, category: string) {
    const value = category || null;
    save("UPDATE images SET category = $1 WHERE id = $2", [value, id]);
    setPictures((list) => list.map((p) => (p.id === id ? { ...p, category: value } : p)));
  }

  const galleryTicked = (galleryPicking ?? []).filter((id) => gallery.some((p) => p.id === id));

  // What the Gallery shows for a category (null for All images, "" for
  // Uncategorised), in its order.
  const galleryView = (cat: string | null) => {
    const inside = cat ? withInside(myPicCats, cat) : null;
    const list = [...gallery]
      .reverse()
      .filter((p) =>
        cat === null
          ? true
          : inside
            ? !!p.category && inside.has(p.category)
            : !p.category || !picCatIds.has(p.category)
      );
    return sortPictures(list, galleryPrefs.sort);
  };
  // The categories in list order, then Uncategorised.
  const galleryStops = [...categoryTree(myPicCats).map((t) => t.c.id), ""];
  // The category Next goes on to from the end of "cat": the next one in the
  // list with pictures, past the ones inside it (already shown with it).
  const nextGalleryStop = (cat: string): string | null => {
    const inside = cat ? withInside(myPicCats, cat) : new Set<string>();
    for (const stop of galleryStops.slice(galleryStops.indexOf(cat) + 1)) {
      if (inside.has(stop)) continue;
      if (galleryView(stop).length) return stop;
    }
    return null;
  };
  // Previous, from the start of "cat": the earliest category whose Next
  // comes here, so a category is shown whole, with the ones inside it.
  const prevGalleryStop = (cat: string): string | null =>
    galleryStops
      .slice(0, galleryStops.indexOf(cat))
      .find((stop) => galleryView(stop).length && nextGalleryStop(stop) === cat) ?? null;
  // Where Previous and Next go from a picture in the large view, and the
  // category they open, if they leave this one.
  const galleryStep = (id: string, by: 1 | -1): { id: string; cat?: string; name?: string } | null => {
    const order = galleryShown;
    const at = order.indexOf(id);
    if (at < 0) return null;
    if (order[at + by]) return { id: order[at + by] };
    if (galleryCat === null) return null;
    const cat = by > 0 ? nextGalleryStop(galleryCat) : prevGalleryStop(galleryCat);
    if (cat === null) return null;
    const view = galleryView(cat);
    const name = cat ? myPicCats.find((c) => c.id === cat)?.name : "Uncategorised";
    return { id: (by > 0 ? view[0] : view[view.length - 1]).id, cat, name };
  };
  function stepGallery(id: string, by: 1 | -1) {
    const to = galleryStep(id, by);
    if (!to) return;
    if (to.cat !== undefined) changeGalleryPrefs({ ...galleryPrefs, cat: to.cat });
    setLooking(to.id);
  }

  // Dragging in the article list starts once the mouse has moved a little.
  function startListDrag(
    e: React.PointerEvent,
    what: { kind: "article" | "category"; id: string; label: string }
  ) {
    if (e.button !== 0 || picking || inTrash || renamingCat || !myCats.length) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const list = (e.currentTarget as HTMLElement).closest("nav");
    let on = false;
    // No text gets highlighted while dragging.
    const noSelect = (ev: Event) => ev.preventDefault();
    document.addEventListener("selectstart", noSelect);
    const move = (ev: PointerEvent) => {
      if (!on) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        on = true;
        window.getSelection()?.removeAllRanges();
      }
      // Near the top or bottom of the list, it scrolls.
      if (list) {
        const box = list.getBoundingClientRect();
        if (ev.clientY < box.top + 30) list.scrollTop -= 12;
        else if (ev.clientY > box.bottom - 30) list.scrollTop += 12;
      }
      const target = document
        .elementFromPoint(ev.clientX, ev.clientY)
        ?.closest<HTMLElement>("[data-cat-drop]");
      let over: string | null = target ? target.dataset.catDrop ?? null : null;
      if (
        over !== null &&
        what.kind === "category" &&
        (over === what.id || (over && isInside(over, what.id)))
      ) {
        over = null;
      }
      listDragOver.current = over;
      setListDrag({ ...what, x: ev.clientX, y: ev.clientY, over });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.removeEventListener("selectstart", noSelect);
      if (!on) return;
      dragJustEnded.current = true;
      setTimeout(() => (dragJustEnded.current = false), 0);
      const over = listDragOver.current;
      listDragOver.current = null;
      setListDrag(null);
      if (over === null) return;
      if (what.kind === "article") {
        const a = mine.find((x) => x.id === what.id);
        if (a && catOf(a) !== over) setArticleCategory(what.id, over);
      } else {
        moveCategory(what.id, over);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  // The article list: the five most recently edited, then all A to Z.
  const byTitle = (x: Article, y: Article) =>
    nameOrder(x.title || "Untitled", y.title || "Untitled");
  const recent = inTrash
    ? []
    : visible
        .filter((a) => a.edited_at)
        .sort((x, y) => y.edited_at!.localeCompare(x.edited_at!))
        .slice(0, 5);
  const aToZ = inTrash ? [] : [...visible].sort(byTitle);
  // One article in the list. While choosing what to delete, a click ticks it.
  const listItem = (a: Article, key: string) => {
    const ticked = !!picking?.has(a.id);
    const tick = () =>
      setPicking((set) => {
        const now = new Set(set);
        if (now.has(a.id)) now.delete(a.id);
        else now.add(a.id);
        return now;
      });
    return (
      <button
        key={key}
        className={
          (a.id === openId &&
          !inGallery &&
          !inCalendars &&
          !inTimelines &&
          !inBloodlines &&
          !inMaps
            ? "item selected"
            : "item") + (picking ? " picking" : "")
        }
        aria-pressed={picking ? ticked : undefined}
        data-article={picking || listDrag ? undefined : a.id}
        onPointerDown={(e) =>
          startListDrag(e, { kind: "article", id: a.id, label: a.title || "Untitled" })
        }
        onClick={() => {
          if (dragJustEnded.current) return;
          if (picking) tick();
          else show(a.id);
        }}
      >
        {picking && (
          <input
            type="checkbox"
            tabIndex={-1}
            aria-hidden="true"
            checked={ticked}
            readOnly
          />
        )}
        {datesOf(a)?.bad && (
          <span
            className="dot"
            role="img"
            aria-label="Has a date problem"
            title="Something in this article's dates needs attention"
          />
        )}
        {a.title || "Untitled"}
      </button>
    );
  };
  // How many live articles are in a category, counting those inside it.
  const catCount = (id: string): number =>
    aToZ.filter((a) => catOf(a) === id).length +
    childCats(id).reduce((n, k) => n + catCount(k.id), 0);
  // A category in the list: its heading, then the categories inside it, then
  // its articles. Dropping anywhere on it puts the dragged thing in it.
  const catBlock = (c: Category | null, depth: number): React.ReactNode => {
    const id = c?.id ?? "";
    const open = !closedCats.has(id);
    const items = aToZ.filter((a) => catOf(a) === id);
    const name = c ? c.name : "Uncategorised";
    return (
      <div
        key={id || "uncategorised"}
        className="category"
        data-cat-drop={id}
        style={{ "--depth": depth } as React.CSSProperties}
      >
        {c && renamingCat?.id === c.id ? (
          <div className="category-rename">
            <input
              autoFocus
              aria-label="Category name"
              placeholder="Category name"
              value={renamingCat.name}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setRenamingCat({ ...renamingCat, name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") finishCatRename(true);
                else if (e.key === "Escape") {
                  e.stopPropagation();
                  finishCatRename(false);
                }
              }}
              onBlur={() => finishCatRename(true)}
            />
            <button
              className="category-delete"
              aria-label={`Delete category ${c.name}`}
              title="Delete category"
              // Keeps the name box from saving first.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() =>
                renamingCat.fresh ? finishCatRename(false) : askDeleteCategory(c)
              }
            >
              ×
            </button>
          </div>
        ) : (
          <button
            className={
              "category-head" + (listDrag && listDrag.over === id ? " drop-here" : "")
            }
            aria-expanded={open}
            title={c ? "Double-click to rename" : undefined}
            onPointerDown={
              c ? (e) => startListDrag(e, { kind: "category", id, label: name }) : undefined
            }
            onClick={() => {
              if (!dragJustEnded.current) setCatOpen(id, !open);
            }}
            onDoubleClick={() => {
              if (c && !picking) setRenamingCat({ id, name: c.name });
            }}
            onContextMenu={(e) => {
              if (!c || picking) return;
              e.preventDefault();
              setCatMenu({ x: e.clientX, y: e.clientY, id });
            }}
          >
            <span className="caret">{open ? "▾" : "▸"}</span>
            <span className="name">{name}</span>
            <span className="count">{c ? catCount(id) || "" : items.length || ""}</span>
          </button>
        )}
        {open && (
          <>
            {c && childCats(id).map((k) => catBlock(k, depth + 1))}
            {items.map((a) => listItem(a, a.id))}
          </>
        )}
      </div>
    );
  };
  const manyLinked = trashingMany ? linkedOutside(trashingMany) : [];
  const askedLinks = asked ? linkedTo(asked.id) : [];
  const trashedLinks = askedLinks.filter((a) => a.deleted_at).length;

  return (
    <>
    <FeaturePanel
      open={panelOpen}
      setOpen={setPanelOpen}
      onDesk={desk}
      disabled={!ready || busy}
      projectName={project?.name ?? ""}
      top={
        <>
        {renaming ? (
          <input
            className="new feature-small"
            aria-label="Project name"
            autoFocus
            // Selected, so typing replaces the old name.
            onFocus={(e) => e.target.select()}
            value={project?.name ?? ""}
            onChange={(e) => renameProject(e.target.value)}
            onBlur={finishRenaming}
            onKeyDown={(e) => {
              if (e.key === "Enter") finishRenaming();
            }}
          />
        ) : (
          <select
            className="new feature-small"
            aria-label="Project"
            value={projectId}
            onChange={(e) => {
              openProject(e.target.value, articles);
              // Straight to where you were last writing in it.
              setDesk(true);
              setPanelOpen(false);
            }}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        <button title="Start a new, empty Project" className="new feature-small" disabled={!ready} onClick={newProject}>
          New Project
        </button>
        <button title="Change this Project's name"
          className="new feature-small"
          disabled={!ready}
          onClick={() => setRenaming(true)}
        >
          Rename Project
        </button>
        <button title="Delete this Project (asks first)"
          className="new feature-small"
          // There must always be one Project left.
          disabled={!ready || projects.length < 2}
          onClick={askToDelete}
        >
          Delete Project
        </button>
        <button title="Back up this Project now" className="new feature-small" disabled={!ready} onClick={backUp}>
          Create a backup
        </button>
        <button title="Bring back a Project from a backup file"
          className="new feature-small"
          disabled={!ready || restoring}
          onClick={restoreBackup}
        >
          Restore a backup
        </button>
        <button title="Show this Project's backups in File Explorer" className="new feature-small" disabled={!ready} onClick={openBackupFolder}>
          Open backup folder
        </button>
        {backupNote && <p className="feature-note">{backupNote}</p>}
        </>
      }
      features={[
        {
          gap: true,
          label: "Search Project",
          title: "Search the whole Project (Ctrl+Shift+F)",
          on: !desk && inSearch,
          go: () => goToFeature("search"),
        },
        { label: "Writer's Desk", title: "Write your story (Ctrl+Tab switches between the Desk and Worldbuilding)", gap: true, on: desk, go: () => !desk && toggleDesk() },
        {
          label: "Articles",
          title: "Your world's people, places, things and ideas",
          on:
            !desk &&
            !inTrash &&
            !inSettings &&
            !inSearch &&
            !inGallery &&
            !inCalendars &&
            !inTimelines &&
            !inBloodlines &&
            !inMaps,
          go: () => goToFeature("articles"),
        },
        {
          label: "Calendars",
          title: "Your world's calendars, Ages and present day",
          on: !desk && inCalendars,
          go: () => goToFeature("calendars"),
        },
        {
          label: "Timelines",
          title: "Events in order, in columns",
          on: !desk && inTimelines,
          go: () => goToFeature("timelines"),
        },
        {
          label: "Bloodlines",
          title: "Family trees",
          on: !desk && inBloodlines,
          go: () => goToFeature("bloodlines"),
        },
        {
          label: "Maps",
          title: "Your maps, with pins and labels",
          on: !desk && inMaps,
          go: () => goToFeature("maps"),
        },
        {
          label: "Gallery",
          title: "All your images",
          on: !desk && inGallery,
          go: () => goToFeature("gallery"),
        },
        {
          bottom: true,
          label: "Help",
          title: "Help (F1)",
          on: helpOpen,
          go: () => setHelpOpen(true),
        },
        {
          bottom: true,
          label: "Settings",
          title: "Settings (Ctrl+comma)",
          on: !desk && inSettings,
          go: () => goToFeature("settings"),
        },
        {
          bottom: true,
          label: "Trash",
          title: "Deleted things, waiting to be restored or deleted for good",
          on: !desk && inTrash,
          go: () => goToFeature("trash"),
        },
      ]}
    />
    <div className="desk" hidden={!desk}>
      <div className="desk-bar">
        <button
          className="desk-back"
          disabled={!ready || !canBack}
          title="Back to where you were (Ctrl+Backspace, or your mouse's back button)"
          onClick={goBack}
        >
          {"\u2190"} Back
        </button>
        <button
          className="desk-toggle"
          title="Back to worldbuilding (Ctrl+Tab)"
          onClick={toggleDesk}
        >
          Worldbuilding
        </button>
      </div>
      {finding && (
        <div className="desk-find" role="search">
          <div className="find-row">
            <input
              ref={findInput}
              aria-label="Find"
              placeholder="Find" title="Find (Ctrl+F). F3 goes to the next match, Shift+F3 the previous"
              value={findText}
              onChange={(event) => {
                setFindText(event.target.value);
                runFind(
                  { query: event.target.value, matchCase, wholeWords },
                  editor?.state.selection.from
                );
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  goToMatch(event.shiftKey ? -1 : 1);
                } else if (event.key === "Tab" && !event.shiftKey) {
                  // Tab goes to Replace first.
                  event.preventDefault();
                  replaceInput.current?.focus();
                }
              }}
            />
            <span className="find-count" aria-live="polite">
              {findNote ||
                (!findText
                  ? ""
                  : !deskState?.found
                    ? "No matches"
                    : deskState.current
                      ? `${deskState.current.toLocaleString()} of ${deskState.found.toLocaleString()}`
                      : `${deskState.found.toLocaleString()} ${deskState.found === 1 ? "match" : "matches"}`)}
            </span>
            <button
              title="Previous (Shift+F3)"
              aria-label="Previous match"
              disabled={!deskState?.found}
              onClick={() => goToMatch(-1)}
            >
              {"\u2191"}
            </button>
            <button
              title="Next (F3)"
              aria-label="Next match"
              disabled={!deskState?.found}
              onClick={() => goToMatch(1)}
            >
              {"\u2193"}
            </button>
            <label>
              <input
                type="checkbox"
                checked={matchCase}
                onChange={(event) => {
                  setMatchCase(event.target.checked);
                  runFind(
                    { query: findText, matchCase: event.target.checked, wholeWords },
                    editor?.state.selection.from
                  );
                }}
              />
              Match case
            </label>
            <label>
              <input
                type="checkbox"
                checked={wholeWords}
                onChange={(event) => {
                  setWholeWords(event.target.checked);
                  runFind(
                    { query: findText, matchCase, wholeWords: event.target.checked },
                    editor?.state.selection.from
                  );
                }}
              />
              Whole words
            </label>
            <button title="Close (Esc)" aria-label="Close" onClick={closeFind}>
              {"\u00D7"}
            </button>
          </div>
          {finding === "replace" && (
            <div className="find-row">
              <input
                ref={replaceInput}
                aria-label="Replace with"
                placeholder="Replace with"
                value={replaceText}
                onChange={(event) => setReplaceText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    replaceOne();
                  } else if (event.key === "Tab" && event.shiftKey) {
                    // Back to Find.
                    event.preventDefault();
                    findInput.current?.focus();
                  }
                }}
              />
              <button title="Replace this match and go to the next" disabled={!deskState?.found} onClick={replaceOne}>
                Replace
              </button>
              <button title="Replace every match on the Desk" disabled={!deskState?.found} onClick={replaceAll}>
                Replace all
              </button>
            </div>
          )}
        </div>
      )}
      <div className="desk-tools" role="toolbar" aria-label="Formatting">
        {deskTools.map((tool) => (
          <button
            key={tool.label}
            title={tool.title}
            aria-pressed={tool.on === undefined ? undefined : tool.on}
            className={tool.on ? "on" : undefined}
            disabled={!ready}
            // Keeps the cursor in the text.
            onMouseDown={(event) => event.preventDefault()}
            onClick={tool.run}
          >
            {tool.label}
          </button>
        ))}
        <div className="spell-menu-wrap" ref={spellBox}>
          <button
            title="Spelling and grammar"
            aria-haspopup="true"
            aria-expanded={spellOpen}
            className={spell.settings.underline ? undefined : "off"}
            disabled={!ready}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setSpellOpen((open) => !open)}
          >
            ABC
          </button>
          {spellOpen && (
            <div className="spell-menu" role="dialog" aria-label="Spelling and grammar">
              <label>
                <input
                  type="checkbox"
                  checked={spell.settings.underline}
                  onChange={(e) => changeSpelling({ underline: e.target.checked })}
                />
                Show underlines
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={spell.settings.grammar}
                  disabled={!spell.settings.underline}
                  onChange={(e) => changeSpelling({ grammar: e.target.checked })}
                />
                Check grammar
              </label>
              <label>
                English
                <select
                  value={spell.settings.dialect}
                  onChange={(e) =>
                    changeSpelling({ dialect: e.target.value as DialectName })
                  }
                >
                  {DIALECTS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={spell.settings.names}
                  onChange={(e) => changeSpelling({ names: e.target.checked })}
                />
                Accept article names
              </label>
              <label title="While you type, offers words from the word list that have special letters. Tab takes the word.">
                <input
                  type="checkbox"
                  checked={spell.settings.autocomplete}
                  onChange={(e) => changeSpelling({ autocomplete: e.target.checked })}
                />
                Autocomplete special words
              </label>
              <button title="Words this Project never underlines"
                className="spell-list-button"
                onClick={() => {
                  setSpellOpen(false);
                  setListOpen(true);
                }}
              >
                Word list ({words.length})
              </button>
            </div>
          )}
        </div>
        <button
          ref={charButton}
          title="Special characters (Ctrl+Shift+C)"
          aria-pressed={charsAt?.target === "desk"}
          className={charsAt?.target === "desk" ? "on" : undefined}
          disabled={!ready}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => (charsAt ? setCharsAt(null) : openCharsOnDesk())}
        >
          {"\u03A9"}
        </button>
      </div>
      <div className="desk-body">
      {outlineRows.length > 0 && (
        <div className="desk-outline" role="navigation" aria-label="Outline">
          <ul>
            {outlineRows.map(({ entry, key, parent }) => {
              const bookmark = entry.kind === "bookmark";
              const current =
                !!currentKey && shownAs[currentKey] === key ? " current" : "";
              const active =
                bookmark && inBookmarks && inBookmarks.split("|").includes(entry.id)
                  ? " active"
                  : "";
              return (
                <li
                  key={key}
                  className={entry.kind + current + active}
                  style={{ paddingLeft: (entry.level - 1) * 12 }}
                >
                  {parent ? (
                    <button
                      className="fold"
                      aria-expanded={!folded.has(entry.pid)}
                      title={folded.has(entry.pid) ? "Show what's under it" : "Fold"}
                      onClick={() => toggleFold(entry.pid)}
                    >
                      {folded.has(entry.pid) ? "▸" : "▾"}
                    </button>
                  ) : (
                    <span className="fold" />
                  )}
                  {bookmark && markRenaming === entry.id ? (
                    <input
                      ref={renameBox}
                      aria-label="Bookmark name"
                      value={renameText}
                      onFocus={(event) => event.target.select()}
                      onChange={(event) => setRenameText(event.target.value)}
                      onBlur={() => finishRename(true)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === "Escape") {
                          event.preventDefault();
                          event.stopPropagation();
                          finishRename(event.key === "Enter");
                          editor?.commands.focus(null, { scrollIntoView: false });
                        }
                      }}
                    />
                  ) : (
                    <button
                      className="entry"
                      title={bookmark ? "Double-click to rename" : undefined}
                      // The second click of a double-click doesn't jump again,
                      // so the name box keeps the cursor.
                      onClick={(event) => event.detail < 2 && (bookmark ? jumpToBookmark(entry) : jumpTo(entry.pid))}
                      onDoubleClick={() => bookmark && startRename(entry.id)}
                      onContextMenu={(event) => {
                        if (!bookmark) return;
                        event.preventDefault();
                        setMenu({
                          x: event.clientX,
                          y: event.clientY,
                          pid: entry.id,
                          outline: true,
                        });
                      }}
                    >
                      {entry.text}
                    </button>
                  )}
                  {bookmark && markRenaming !== entry.id && (
                    <button
                      className="unmark"
                      title="Remove bookmark"
                      aria-label={`Remove ${entry.text}`}
                      onClick={() => removeBookmark(entry.id)}
                    >
                      ×
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div
        className="desk-page"
        ref={deskPage}
        onScroll={() => {
          notePlace();
          findCurrent();
        }}
        onBlur={flushDeskNow}
        onContextMenu={openMenu}
      >
        <div className="sheet">
          <EditorContent editor={editor} />
        </div>
      </div>
      </div>
      {menu && (
        <div
          className="desk-menu"
          role="menu"
          ref={menuBox}
          style={{
            left: Math.min(menu.x, window.innerWidth - 220),
            top: Math.min(menu.y, window.innerHeight - (menu.fix ? 380 : 210)),
          }}
          // Keeps the cursor and selection in the text.
          onMouseDown={(event) => event.preventDefault()}
        >
          {menu.fix && !menu.outline && (
            <SpellChoices
              flag={menu.fix.flag}
              onFix={(fix) => {
                const { from, to, flag } = menu.fix!;
                if (editor && !editor.isDestroyed &&
                    editor.state.doc.textBetween(from, to) === flag.problem) {
                  applyFix(editor.view, from, to, fix);
                }
                setMenu(null);
              }}
              spell={spell}
              onIgnore={() => {
                ignore(projectId, menu.fix!.flag);
                setMenu(null);
              }}
              onClose={() => setMenu(null)}
            />
          )}
          {bmId ? (
            <>
              <button role="menuitem" onClick={() => {
                startRename(bmId);
                setMenu(null);
              }}>
                Rename bookmark
              </button>
              <button role="menuitem" onClick={() => {
                removeBookmark(bmId);
                setMenu(null);
              }}>
                Remove bookmark
              </button>
              {isRangeId(bmId) && (
                <div className="bm-swatches" role="radiogroup" aria-label="Highlight colour">
                  {[{ name: "", light: "", dark: "" }, ...ACCENTS].map((a) => (
                    <button
                      key={a.name || "accent"}
                      role="radio"
                      aria-checked={bmColour === a.name}
                      className={bmColour === a.name ? "on" : ""}
                      title={a.name ? a.name[0].toUpperCase() + a.name.slice(1) : "Accent colour"}
                      style={{ background: a.name ? `light-dark(${a.light}, ${a.dark})` : "var(--accent)" }}
                      onClick={() => {
                        setBookmarkColour(bmId, a.name);
                        setMenu(null);
                      }}
                    />
                  ))}
                </div>
              )}
            </>
          ) : (
            <button
              role="menuitem"
              disabled={!menu.pid && !!editor?.state.selection.empty}
              title={menu.pid ? undefined : "Select some text, or click in a line with words"}
              onClick={() => {
                if (editor && !editor.state.selection.empty) addRangeBookmark();
                else if (menu.pid) addBookmark(menu.pid);
                setMenu(null);
              }}
            >
              Add bookmark <span>Ctrl+D</span>
            </button>
          )}
          {!menu.outline && (<>
          <hr />
          {menu.look && editor && !editor.isDestroyed && (
            <>
              <button
                role="menuitem"
                onClick={() => {
                  const look = menu.look!;
                  setMenu(null);
                  lookUpOnDesk(look);
                }}
              >
                Look up {"\u201c"}{shortWord(editor.state.doc.textBetween(
                  Math.min(menu.look.from, editor.state.doc.content.size),
                  Math.min(menu.look.to, editor.state.doc.content.size)
                ))}{"\u201d"} <span>Shift+F7</span>
              </button>
              <hr />
            </>
          )}
          <button
            role="menuitem"
            disabled={!!editor?.state.selection.empty}
            onClick={() => {
              document.execCommand("cut");
              setMenu(null);
            }}
          >
            Cut <span>Ctrl+X</span>
          </button>
          <button
            role="menuitem"
            disabled={!!editor?.state.selection.empty}
            onClick={() => {
              document.execCommand("copy");
              setMenu(null);
            }}
          >
            Copy <span>Ctrl+C</span>
          </button>
          <button role="menuitem" onClick={menuPaste}>
            Paste <span>Ctrl+V</span>
          </button>
          </>)}
          {menu.note && <p>{menu.note}</p>}
        </div>
      )}
      <DeskFoot onDesk={desk} goToDesk={() => !desk && toggleDesk()} nudgeMinutes={nudgeMinutes}>
        {deskWords !== null && deskLine(deskWords, backupWords[projectId] ?? 0)}
      </DeskFoot>
    </div>
    {/* Outside the Desk, so the Settings page can open it too. */}
    {listOpen && (
      <WordListBox
        words={words}
        others={projects.flatMap((p) =>
          p.id !== projectId && wordLists[p.id]?.length
            ? [{ id: p.id, name: p.name, words: wordLists[p.id] }]
            : []
        )}
        onAdd={(list) => addWords(projectId, list)}
        onRemove={(word) => saveWords(projectId, words.filter((w) => w !== word))}
        onClose={() => setListOpen(false)}
      />
    )}
    {boxMenu && (
      <div
        className="desk-menu"
        role="menu"
        ref={boxMenuEl}
        style={{
          left: Math.min(boxMenu.x, window.innerWidth - 220),
          top: Math.min(boxMenu.y, window.innerHeight - 170),
        }}
        // Keeps the cursor and selection in the box.
        onMouseDown={(event) => event.preventDefault()}
      >
        <button role="menuitem" onClick={() => {
          const { box, look } = boxMenu;
          setBoxMenu(null);
          if (box.isConnected) lookUpInBox(box, look[0], look[1]);
        }}>
          Look up {"\u201c"}{shortWord(boxMenu.box.value.slice(boxMenu.look[0], boxMenu.look[1]))}{"\u201d"} <span>Shift+F7</span>
        </button>
        <hr />
        {(["cut", "copy"] as const).map((what) => (
          <button
            key={what}
            role="menuitem"
            disabled={boxMenu.box.selectionStart === boxMenu.box.selectionEnd || (what === "cut" && boxMenu.box.readOnly)}
            onClick={() => {
              boxMenu.box.focus();
              document.execCommand(what);
              setBoxMenu(null);
            }}
          >
            {what === "cut" ? "Cut" : "Copy"} <span>{what === "cut" ? "Ctrl+X" : "Ctrl+C"}</span>
          </button>
        ))}
        <button role="menuitem" disabled={boxMenu.box.readOnly} onClick={async () => {
          const box = boxMenu.box;
          try {
            const text = await navigator.clipboard.readText();
            box.focus();
            document.execCommand("insertText", false, text);
            setBoxMenu(null);
          } catch {
            setBoxMenu((old) => old && { ...old, note: "Press Ctrl+V to paste." });
          }
        }}>
          Paste <span>Ctrl+V</span>
        </button>
        {boxMenu.note && <p>{boxMenu.note}</p>}
      </div>
    )}
    {lookupAt && (
      <Lookup
        word={lookupAt.word}
        anchor={lookupAt.anchor}
        canReplace={!!lookupAt.target}
        onReplace={putLookupWord}
        onClose={closeLookup}
      />
    )}
    {charsAt && (
      <SpecialChars
        anchor={() => {
          const rect =
            charsAt.target === "desk"
              ? charButton.current?.getBoundingClientRect()
              : undefined;
          return rect ? { left: rect.left, bottom: rect.bottom } : charsAt.at;
        }}
        recent={recentChars}
        keepOpen={() =>
          charsAt.target === "desk"
            ? // The text column: margins and everything else close it.
              [deskPage.current?.querySelector(".sheet") ?? null, charButton.current]
            : [charsAt.target]
        }
        onPick={pickChar}
        onClose={closeChars}
      />
    )}
    <SummaryPreview articles={articles} />
    <Help
      open={helpOpen}
      setOpen={setHelpOpen}
      onDesk={desk}
      disabled={!ready || busy}
      onTour={startTour}
      onExample={openExample}
      onWelcome={showWelcome}
      here={
        desk
          ? "desk"
          : inSettings
            ? "settings"
            : inTrash
              ? "trash"
              : inSearch
                ? "search"
                : inGallery
                  ? "gallery"
                  : inCalendars
                    ? "calendars"
                    : inTimelines
                      ? "timelines"
                      : inBloodlines
                        ? "bloodlines"
                        : inMaps
                          ? "maps"
                          : "articles"
      }
    />
    {quote !== null && ready && !welcome && (
      <Quote
        quote={QUOTES[quote][0]}
        author={QUOTES[quote][1]}
        show={quotesOn}
        onShow={changeQuotes}
        onClose={() => setQuote(null)}
      />
    )}
    {welcome && ready && (
      <Welcome
        onClose={() => setWelcome(false)}
        onTour={() => {
          setWelcome(false);
          startTour("start");
        }}
        onExample={() => {
          setWelcome(false);
          openExample();
        }}
        onWrite={() => {
          setWelcome(false);
          if (!desk) toggleDesk();
        }}
      />
    )}
    {tour && (
      <Tour
        name={tour.name}
        steps={tour.steps}
        index={tour.step}
        setIndex={(step) => setTour({ ...tour, step })}
        onStep={(s) => {
          setPanelOpen(!!s.panel);
          if (s.pad !== undefined) setPadOpen(s.pad);
        }}
        onEnd={() => {
          setTour(null);
          setPanelOpen(false);
          if (tour.steps.some((s) => s.pad !== undefined)) setPadOpen(tour.padWas);
        }}
      />
    )}
    <Scratchpad
      key={projectId}
      project={projectId}
      open={padOpen}
      setOpen={setPadOpen}
      onDesk={desk}
      disabled={!ready || busy}
      notes={pads[projectId] ?? []}
      setNotes={changeNotes}
      show={noteJump}
    />
    <div className={padOpen ? "layout pad-open" : "layout"} hidden={desk}>
      {/* The article list: only in Articles; the other modules, and the
          Trash, get the room instead. */}
      <nav
        inert={busy}
        hidden={inTrash || inSettings || inGallery || inCalendars || inTimelines || inBloodlines || inMaps || inSearch}
      >
        <NewArticleButton
          templates={templates}
          defaultId={defaultTemplate}
          disabled={!ready || !!picking}
          onNew={newArticle}
          onSetDefault={chooseDefaultTemplate}
          onRename={(t) => setTplNaming({ name: t.name, id: t.id })}
          onDelete={setTplDeleting}
        />
        <button title="Add a category to the article list"
          className="new"
          disabled={!ready || !!picking}
          onClick={newCategory}
        >
          New category
        </button>
        <div className={listDrag ? "article-list dragging" : "article-list"}>
              {recent.length > 0 && (
                <div className="list-label">Recent</div>
              )}
              {recent.map((a) => listItem(a, `recent ${a.id}`))}
              {myCats.length > 0 ? (
                <>
                  {childCats("").map((c) => catBlock(c, 0))}
                  {catBlock(null, 0)}
                </>
              ) : (
                <>
                  {recent.length > 0 && aToZ.length > 0 && (
                    <div className="list-label">A to Z</div>
                  )}
                  {aToZ.map((a) => listItem(a, a.id))}
                </>
              )}
        </div>
        {catMenu && (() => {
          const c = myCats.find((x) => x.id === catMenu.id);
          if (!c) return null;
          return (
            <div
              className="desk-menu cat-menu"
              role="menu"
              style={{
                left: Math.min(catMenu.x, window.innerWidth - 220),
                top: Math.min(catMenu.y, window.innerHeight - 90),
              }}
            >
              <button
                role="menuitem"
                onClick={() => {
                  setCatMenu(null);
                  setRenamingCat({ id: c.id, name: c.name });
                }}
              >
                Rename category
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  setCatMenu(null);
                  askDeleteCategory(c);
                }}
              >
                Delete category
              </button>
            </div>
          );
        })()}
        {listDrag && (
          <div
            className="list-drag-ghost"
            style={{ left: listDrag.x + 12, top: listDrag.y + 8 }}
          >
            {listDrag.label}
          </div>
        )}
        {!inTrash && (
          // At the bottom: Delete (or, while choosing, Move to Trash and
          // Cancel), then the Trash button.
          <div className="nav-bottom">
            {picking ? (
              <div className="list-actions">
                <button title="Move the ticked articles to the Trash"
                  className="new"
                  disabled={!picking.size}
                  onClick={pressDeleteMany}
                >
                  Move {picking.size || ""} to Trash
                </button>
                <button title="Stop choosing articles" className="new" onClick={() => setPicking(null)}>
                  Cancel
                </button>
              </div>
            ) : (
              visible.length > 0 && (
                <button
                  className="new"
                  disabled={!ready}
                  title="Choose articles to move to the Trash"
                  onClick={() => setPicking(new Set())}
                >
                  Delete
                </button>
              )
            )}
            {trashButton}
          </div>
        )}
      </nav>
      {/* The Gallery's categories, where the article list would be. */}
      {inGallery && !inTrash && (
        <nav inert={busy}>
          <GalleryCats
            cats={myPicCats}
            pictures={gallery}
            selected={galleryCat}
            select={(cat) => changeGalleryPrefs({ ...galleryPrefs, cat })}
            closed={galleryPrefs.closed}
            setClosed={(closed) => changeGalleryPrefs({ ...galleryPrefs, closed })}
            disabled={!ready}
            add={addPicCategory}
            rename={renamePicCategory}
            remove={removePicCategory}
            move={movePicCategory}
          />
          {/* At the bottom: Delete (or, while choosing, Move to Trash and
              Cancel), then the Trash button. */}
          <div className="nav-bottom">
            {galleryPicking ? (
              <div className="list-actions">
                <button title="Move the ticked images to the Trash"
                  className="new"
                  disabled={!galleryTicked.length}
                  onClick={() =>
                    askTrashPictures(galleryTicked, () => setGalleryPicking(null))
                  }
                >
                  Move {galleryTicked.length || ""} to Trash
                </button>
                <button title="Stop choosing images" className="new" onClick={() => setGalleryPicking(null)}>
                  Cancel
                </button>
              </div>
            ) : (
              gallery.length > 0 && (
                <button
                  className="new"
                  disabled={!ready}
                  title="Choose images to move to the Trash (or Shift-click them)"
                  onClick={() => setGalleryPicking([])}
                >
                  Delete
                </button>
              )
            )}
            {trashButton}
          </div>
        </nav>
      )}
      <div className="world-side">
      <div className="desk-bar">
        <button
          className="desk-back"
          disabled={!ready || !canBack}
          title="Back to where you were (Ctrl+Backspace, or your mouse's back button)"
          onClick={goBack}
        >
          {"\u2190"} Back
        </button>
        <button
          className="desk-toggle"
          disabled={!ready}
          title="Back to the Writer's Desk (Ctrl+Tab)"
          onClick={toggleDesk}
        >
          Writer's Desk
        </button>
      </div>
      <main
        ref={page}
        inert={busy}
        className={dropping ? "dropping" : undefined}
      >
        {dropping && (
          <div className="drop-note" role="status">
            Drop to add to {inGallery ? "the Gallery" : "this article"}
          </div>
        )}
        {error && <p className="error">Something went wrong: {error}</p>}
        {backupNote && <p>{backupNote}</p>}
        {inSettings ? (
          <Settings
            section={settingsSection}
            setSection={setSettingsSection}
            mode={mode}
            onMode={changeMode}
            accent={accent}
            onAccent={changeAccent}
            quotesOn={quotesOn}
            onQuotes={changeQuotes}
            spelling={spellSettings}
            onSpelling={changeSpelling}
            wordCount={words.length}
            onWordList={() => setListOpen(true)}
            nudgeMinutes={nudgeMinutes}
            onNudge={changeNudge}
            templates={templates}
            defaultTemplate={defaultTemplate}
            onDefaultTemplate={chooseDefaultTemplate}
            onRenameTemplate={(id) => {
              const t = templates.find((x) => x.id === id);
              if (t) setTplNaming({ name: t.name, id: t.id });
            }}
            onDeleteTemplate={(id) => {
              const t = templates.find((x) => x.id === id);
              if (t) setTplDeleting(t);
            }}
            backupEvery={backupEvery}
            onBackupEvery={changeBackupEvery}
            keepBackups={keepCount}
            onKeepBackups={changeKeepBackups}
            backupFolder={backupFolder}
            onChangeFolder={async () => {
              setBackupNote("");
              const folder = await chooseBackupFolder(projectId).catch((e) => {
                setBackupNote(`Couldn't change the backup folder: ${e}`);
                return undefined;
              });
              if (folder) setBackupFolder(folder);
            }}
            onOpenFolder={openBackupFolder}
            onReset={resetSettings}
            showAsModal={showAsModal}
          />
        ) : inSearch ? (
          <ProjectSearch
            items={searchItems}
            state={searchState}
            setState={(change) => setSearchState(change)}
            onOpen={openSearchResult}
          />
        ) : inCalendars ? (
          <Calendars
            trashButton={trashButton}
            project={projectId}
            calendars={calendars}
            setCalendars={setCalendars}
            save={save}
            chosenId={calendarId}
            setChosenId={setCalendarId}
            jump={calendarJump}
            dayItems={dayItems()}
          />
        ) : inTimelines ? (
          <Timelines
            trashButton={trashButton}
            key={projectId}
            project={projectId}
            timelines={timelines}
            setTimelines={setTimelines}
            events={timelineEvents}
            setEvents={setTimelineEvents}
            articles={mine.map((a) => ({
              id: a.id,
              title: a.title,
              type: a.type,
              deleted_at: a.deleted_at,
              names: namesOf(a),
            }))}
            eventLinks={eventLinks}
            relations={eventRelations}
            setRelations={setEventRelations}
            onLink={linkEvent}
            onUnlink={unlinkEvent}
            onLabelLink={labelEventLink}
            onDates={followEvent}
            onCreateArticle={(title) => makeArticle(title).id}
            onOpenArticle={(id) => {
              setInTimelines(false);
              jump(id);
            }}
            focus={focusEvent}
            onFocused={() => setFocusEvent(null)}
            calendar={useRow?.data ?? null}
            save={save}
            remember={rememberTimeline}
            chosenId={timelineId}
            setChosenId={setTimelineId}
            pictures={{
              show: (id) => {
                const picture = pictures.find((p) => p.id === id);
                return picture && !picture.deleted_at ? <Photo picture={picture} /> : null;
              },
              pick: pickCardImage,
            }}
          />
        ) : inBloodlines ? (
          <Bloodlines
            trashButton={trashButton}
            key={projectId}
            project={projectId}
            bloodlines={bloodlines}
            setBloodlines={setBloodlines}
            cards={bloodlineCards}
            setCards={setBloodlineCards}
            calendar={useRow?.data ?? null}
            save={save}
            remember={rememberBloodline}
            chosenId={bloodlineId}
            setChosenId={setBloodlineId}
            characters={mine.map(characterOf)}
            pictureOf={(id) => {
              const picture = pictures.find((p) => p.id === id);
              return picture && !picture.deleted_at ? <Photo picture={picture} /> : null;
            }}
            onCreateCharacter={(title) => makeArticle(title, JSON.stringify(personFields())).id}
            onOpenArticle={(id) => {
              setInBloodlines(false);
              jump(id);
            }}
            focus={focusCard}
            onFocused={() => setFocusCard(null)}
            lines={bloodlineLines}
            setLines={setBloodlineLines}
            onFamily={cardFamily}
            familyOf={(parent, child) => {
              const r = family.find((x) => x.kind === "family" && joins(x, parent, child));
              if (!r) return null;
              if (r.parent_id === parent) return { word: r.relationship, back: r.counterpart };
              // Siblings and partners read the same either way round.
              return counterpartOf(r.counterpart) === r.counterpart
                ? { word: r.counterpart, back: r.relationship }
                : null;
            }}
            onFamilyRemove={(parent, child) => {
              const gone = family.filter(
                (r) => r.kind === "family" && joins(r, parent, child)
              );
              for (const r of gone) {
                save("DELETE FROM family WHERE id = $1", [r.id]);
              }
              setFamily((list) => list.filter((r) => !gone.includes(r)));
            }}
          />
        ) : inMaps ? (
          <Maps
            trashButton={trashButton}
            key={projectId}
            project={projectId}
            maps={maps}
            setMaps={setMaps}
            pins={pins}
            setPins={setPins}
            pinTypes={pinTypes}
            setPinTypes={setPinTypes}
            labels={mapLabels}
            setLabels={setMapLabels}
            ensureTypes={ensurePinTypes}
            articles={mine.map((a) => ({
              id: a.id,
              title: a.title,
              deleted_at: a.deleted_at,
              names: namesOf(a),
            }))}
            onOpenArticle={(id) => {
              setInMaps(false);
              jump(id);
            }}
            onCreateArticle={(title) => makeArticle(title).id}
            focusPin={focusPin}
            onFocused={() => setFocusPin(null)}
            save={save}
            remember={rememberMap}
            chosenId={mapId}
            setChosenId={setMapId}
            gallery={gallery.map((p) => ({ id: p.id, name: p.name }))}
            photo={(id) => {
              const picture = pictures.find((p) => p.id === id);
              return picture ? <Photo picture={picture} /> : null;
            }}
            pictureOf={(id) => {
              const picture = pictures.find((p) => p.id === id);
              return picture && !picture.deleted_at ? <Photo picture={picture} /> : null;
            }}
            importPicture={() => pickImage("Choose a picture for the map")}
          />
        ) : inGallery ? (
          <Gallery
            key={projectId}
            pictures={[...gallery].reverse()}
            used={(id) => {
              const n = picturePlaces(id);
              return n.articles + n.cards + n.maps > 0;
            }}
            active={!desk && ready && !busy}
            prefs={galleryPrefs}
            setPrefs={changeGalleryPrefs}
            note={imageNote}
            adding={adding}
            addImages={() => addImages()}
            view={setLooking}
            trash={askTrashPictures}
            photo={(picture) => <Photo picture={picture} />}
            category={
              galleryCat === null
                ? null
                : galleryCat === ""
                  ? {
                      name: "Uncategorised",
                      has: (p) => !p.category || !picCatIds.has(p.category),
                    }
                  : (() => {
                      const inside = withInside(myPicCats, galleryCat);
                      return {
                        name: myPicCats.find((c) => c.id === galleryCat)?.name ?? "",
                        has: (p: Picture) => !!p.category && inside.has(p.category),
                      };
                    })()
            }
            file={setPictureCategory}
            picking={galleryPicking}
            setPicking={setGalleryPicking}
            onShown={setGalleryShown}
          />
        ) : open ? (
          <>
            {/* Stays on screen while the article scrolls under it. */}
            <div className="head">
              <div className="toolbar">
                {editing && (
                  <ChangeTemplateButton templates={templates} onPick={(t) => changeTemplate(open, t)} />
                )}
                {editing && (
                  <button title="Save this layout as a template for new articles" onClick={() => setTplNaming({ name: "", from: open.id })}>
                    Save as template
                  </button>
                )}
                {editing && (
                  <button title="Put the layout back as it was before editing" onClick={() => discardLayout(open)}>
                    Discard layout changes
                  </button>
                )}
                {!inTrash && (
                  <button title={editing ? "Stop editing the layout" : "Move, add and remove fields and sections"}
                    aria-pressed={editing}
                    onClick={() => toggleEditing(open)}
                  >
                    {editing ? "Done editing layout" : "Edit layout"}
                  </button>
                )}
                {!inTrash ? (
                  <button title="Move this article to the Trash"
                    onClick={() => pressDelete(open)}
                  >
                    Delete article
                  </button>
                ) : (
                  <>
                    <button title="Take this article out of the Trash" onClick={() => setDeleted(open.id, null)}>
                      Restore
                    </button>
                    <button title="Delete this article for good (can't be undone)"
                      onClick={() => pressDeleteForever(open)}
                    >
                      {confirming ? "Click again: no undo" : "Delete forever"}
                    </button>
                  </>
                )}
                {!inTrash && (
                  <ArticleSearch
                    articles={searchable}
                    active={!desk && ready && !busy}
                    onPick={(id, words) => {
                      jump(id);
                      setReveal({ words });
                    }}
                  />
                )}
              </div>
            <input
              key={`title ${open.id}`}
              className="title"
              aria-label="Title"
              readOnly={inTrash}
              value={open.title}
              onChange={(e) => change(open.id, "title", e.target.value)}
              onBlur={() => {
                if (!open.title.trim()) change(open.id, "title", "Untitled");
              }}
            />
            </div>
            <div className="top">
              <div className="columns">
                <div className="column">
                <div className="details" key={`details ${open.id}`}>
                  <label className="category-pick">
                    Category
                    {newCatFor?.id === open.id ? (
                      <input
                        autoFocus
                        placeholder="New category name (Enter to add)"
                        value={newCatFor.name}
                        onChange={(e) => setNewCatFor({ id: open.id, name: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            const name = newCatFor.name.trim();
                            setNewCatFor(null);
                            if (!name) return;
                            const c: Category = {
                              id: crypto.randomUUID(),
                              project_id: projectId,
                              name,
                              parent: "",
                            };
                            save(
                              "INSERT INTO categories (id, project_id, name, parent) VALUES ($1, $2, $3, $4)",
                              [c.id, c.project_id, c.name, c.parent]
                            );
                            setCategories((list) => [...list, c]);
                            setArticleCategory(open.id, c.id);
                          } else if (e.key === "Escape") {
                            e.stopPropagation();
                            setNewCatFor(null);
                          }
                        }}
                        onBlur={() => setNewCatFor(null)}
                      />
                    ) : (
                      <select
                        disabled={inTrash}
                        value={catOf(open)}
                        onChange={(e) => {
                          if (e.target.value === "\u0000new") setNewCatFor({ id: open.id, name: "" });
                          else setArticleCategory(open.id, e.target.value);
                        }}
                      >
                        <option value="">Uncategorised</option>
                        {catTree.map(({ c, depth }) => (
                          <option key={c.id} value={c.id}>
                            {"\u00a0\u00a0\u00a0\u00a0".repeat(depth) + c.name}
                          </option>
                        ))}
                        {!inTrash && <option value={"\u0000new"}>New category…</option>}
                      </select>
                    )}
                  </label>
                  <label title="A short description. It shows when the mouse rests on a link to this article, and in pickers.">
                    Summary
                    <textarea
                      rows={2}
                      placeholder="A short description"
                      readOnly={inTrash}
                      value={open.summary}
                      onChange={(e) => change(open.id, "summary", e.target.value)}
                    />
                  </label>
                  {arrange(
                    drag?.fields ?? fieldsShown(open),
                    layout!.sections
                  ).map((group, i) => {
                    const section = layout!.sections[i];
                    const last = i === layout!.sections.length - 1;
                    const called = section.name || `section ${i + 1}`;
                    const columns = section.columns ?? 1;
                    const placed = cells(group, columns);
                    return (
                      <div
                        key={section.id}
                        className={editing ? "section editing" : "section"}
                        data-section={section.id}
                      >
                        {editing ? (
                          <div className="controls">
                            <input
                              aria-label={`Name of section ${i + 1}`}
                              placeholder="Section name (optional)"
                              value={section.name}
                              onChange={(e) =>
                                changeSection(open, section.id, {
                                  name: e.target.value,
                                })
                              }
                            />
                            <select
                              aria-label={`Columns in ${called}`}
                              value={section.columns ?? 1}
                              onChange={(e) =>
                                setColumns(open, i, Number(e.target.value))
                              }
                            >
                              <option value={1}>1 column</option>
                              <option value={2}>2 columns</option>
                              <option value={3}>3 columns</option>
                              <option value={4}>4 columns</option>
                            </select>
                            <button title="Move this section up"
                              aria-label={`Move ${called} up`}
                              disabled={i === 0}
                              onClick={() => moveSection(open, i, -1)}
                            >
                              Move up
                            </button>
                            <button title="Move this section down"
                              aria-label={`Move ${called} down`}
                              disabled={last}
                              onClick={() => moveSection(open, i, 1)}
                            >
                              Move down
                            </button>
                            <button title="Delete this section"
                              aria-label={`Delete ${called}`}
                              disabled={layout!.sections.length === 1}
                              onClick={() => deleteSection(open, i)}
                            >
                              Delete section
                            </button>
                          </div>
                        ) : (
                          section.name && <h2>{section.name}</h2>
                        )}
                        <div className={`grid cols-${columns}`}>
                        {editing &&
                          Array.from({ length: columns }, (_, c) => (
                            <div
                              key={`outline ${c}`}
                              className="outline"
                              style={{
                                gridColumn: c + 1,
                                gridRow: `1 / ${(placed[placed.length - 1]?.row ?? 0) + 2}`,
                              }}
                            />
                          ))}
                        {placed.map((f) => {
                    const column = listColumn(f);
                    return (
                      <div
                        className={drag?.key === f.key ? "field dragging" : "field"}
                        data-key={f.key}
                        data-row={f.row}
                        key={f.key}
                        style={{
                          gridColumn: f.col! + 1,
                          gridRow: f.row! + 1,
                          ...(tucked(open, f) ? { display: "none" } : {}),
                        }}
                      >
                        {!inTrash && editing && (
                          <button
                            className="grip"
                            aria-label={`Move field ${f.name}`}
                            title="Drag to move"
                            onPointerDown={(e) => {
                              if (e.button !== 0) return;
                              e.preventDefault();
                              // So the arrow keys work after a click.
                              e.currentTarget.focus();
                              startDrag(open, f.key, e.currentTarget);
                            }}
                            onKeyDown={(e) => {
                              const by = ARROWS[e.key];
                              if (!by) return;
                              e.preventDefault();
                              nudgeField(open, f.key, ...by);
                            }}
                          >
                            {"\u283f"}
                          </button>
                        )}
                        <div className={f.suggestion === null ? "name own" : "name"}>
                          {open.type === "Experimental" &&
                          (f.suggestion === "Born" || f.suggestion === "Died" || f.suggestion === "Age") ? (
                            <PairLabel
                              field={f}
                              pair={pairOf(fieldsOf(open))}
                              readOnly={inTrash}
                              menu={
                                f.suggestion === "Died" ||
                                (f.suggestion === "Born" &&
                                  !fieldsShown(open).some(
                                    (d) => d.suggestion === "Died" && !tucked(open, d)
                                  ))
                              }
                              onPair={(pair) => changePair(open, pair)}
                            />
                          ) : (
                          <input
                            aria-label="Field name"
                            className={isLocked(f) ? "locked" : undefined}
                            title={
                              f.suggestion === "Known as"
                                ? KNOWN_AS_NOTE
                                : (f.suggestion && FIELD_NOTES[f.suggestion]) || undefined
                            }
                            autoFocus={f.key === added}
                            onFocus={(e) => {
                              if (f.key === added) e.target.select();
                            }}
                            readOnly={inTrash || isLocked(f)}
                            value={f.name}
                            onChange={(e) =>
                              changeField(open, f.key, { name: e.target.value })
                            }
                            onBlur={() => {
                              // Named now: it isn't picked out again if it moves.
                              if (f.key === added) setAdded(null);
                              if (!f.name.trim()) {
                                changeField(open, f.key, {
                                  name: f.suggestion ?? "New field",
                                });
                              }
                            }}
                          />
                          )}
                          {f.suggestion === null && (
                            <span className="tag" title={USER_NOTE}>
                              user
                            </span>
                          )}
                        </div>
                        {sideOf(f) ? (
                          <div>
                            <Relatives
                              article={open}
                              side={sideOf(f)!}
                              articles={mine}
                              family={family}
                              removed={removedFamily}
                              readOnly={inTrash}
                              onAdd={(id, name) =>
                                addRelative(open, sideOf(f)!, id, name)
                              }
                              onRelationship={(entry, theirs, mine) =>
                                relate(entry, open.id, theirs, mine)
                              }
                              onRemove={removeRelative}
                              onUndo={undoRelative}
                              onJump={jump}
                              onCreate={(entry) =>
                                createRelative(entry, sideOf(f)!, open.id)
                              }
                              onLink={(entry, id) =>
                                linkRelative(entry, sideOf(f)!, id)
                              }
                              onLabel={(entry, text) => labelRelative(entry, open.id, text)}
                              onNew={
                                sideOf(f) === "Connections"
                                  ? (name) =>
                                      addRelative(open, "Connections", makeArticle(name).id, "")
                                  : undefined
                              }
                              showAsModal={showAsModal}
                            />
                            {sideOf(f) === "Connections" && (() => {
                              // Your own fields in other articles that link here.
                              const back = mine.flatMap((a) =>
                                a.id === open.id || a.deleted_at
                                  ? []
                                  : fieldsOf(a)
                                      .filter((g) => g.suggestion === null && !g.removed && g.link === open.id)
                                      .map((g) => ({ a, g }))
                              );
                              return back.length > 0 && (
                                <ul className="field-backlinks">
                                  {back.map(({ a, g }) => (
                                    <li key={a.id + g.key}>
                                      <small>{(g.name.trim() || "Linked") + " of"}</small>{" "}
                                      {inTrash ? (
                                        <span>{g.backShown || a.title || "Untitled"}</span>
                                      ) : relabellingBack === a.id + g.key ? (
                                        <LinkTextBox
                                          title={a.title || "Untitled"}
                                          shown={g.backShown ?? ""}
                                          onDone={(text) => {
                                            setRelabellingBack(null);
                                            if (text !== null && text !== (g.backShown ?? ""))
                                              changeField(a, g.key, { backShown: text || undefined });
                                          }}
                                        />
                                      ) : (
                                        <>
                                          <button className="jump" data-article={a.id} onClick={() => jump(a.id)}>
                                            {g.backShown || a.title || "Untitled"}
                                          </button>
                                          <RelabelButton
                                            title={a.title || "Untitled"}
                                            onClick={() => setRelabellingBack(a.id + g.key)}
                                          />
                                        </>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              );
                            })()}
                            {/* Text typed before the field held links. */}
                            {f.value && (
                              <textarea
                                aria-label={`${f.name} notes`}
                                rows={1}
                                readOnly={inTrash}
                                value={f.value}
                                onChange={(e) =>
                                  changeField(open, f.key, { value: e.target.value })
                                }
                              />
                            )}
                          </div>
                        ) : (f.suggestion === "Born" || f.suggestion === "Died") && openDates ? (
                          <div className="date-row">
                          <DateEntry
                            key={`${f.key}/${pickersOpen[f.key] ?? 0}`}
                            startOpen={freshPickers.has(f.key)}
                            cal={useCal}
                            value={f.value}
                            role={f.suggestion === "Born" ? "born" : "died"}
                            present={
                              f.suggestion === "Died" &&
                              open.type === "Experimental" &&
                              openPair[0] !== "Born"
                            }
                            notBefore={
                              f.suggestion === "Born"
                                ? openDates.parentBorn
                                : openDates.born.kind === "date"
                                  ? openDates.born.date
                                  : null
                            }
                            notAfter={f.suggestion === "Born" ? openDates.childBorn : null}
                            notes={
                              f.suggestion === "Born" ? openDates.bornNotes : openDates.diedNotes
                            }
                            readOnly={inTrash}
                            onChange={(value) => changeField(open, f.key, { value })}
                            onPicking={
                              open.type !== "Experimental"
                                ? undefined
                                : f.suggestion === "Born"
                                  ? (picking) => {
                                      // Changing Start brings an empty End back, open.
                                      const end = fieldsShown(open).find((g) => g.suggestion === "Died");
                                      if (picking && end && !end.value.trim()) {
                                        setEndShown(true);
                                        openPicker(end.key);
                                      }
                                    }
                                  : (picking) => !picking && setEndShown(false)
                            }
                            what={
                              open.type === "Experimental" && openPair[0] !== "Born"
                                ? `${(f.suggestion === "Born" ? openPair[0] : openPair[1]).toLowerCase()} date`
                                : undefined
                            }
                          />
                          {/* Experimental, dates that aren't a life: Start and End go on a Timeline together. */}
                          {f.suggestion === "Died" &&
                            open.type === "Experimental" &&
                            openPair[0] !== "Born" &&
                            !inTrash && (
                              <AddToTimeline
                                timelines={projectTimelines}
                                taken={timelinesWith(`${open.id}|pair`)}
                                disabled={!openStart.trim()}
                                onAdd={(t) =>
                                  putOnTimeline(
                                    open,
                                    t,
                                    open.title,
                                    openStart,
                                    fieldValue(open, "Died") || null,
                                    `${open.id}|pair`
                                  )
                                }
                              />
                            )}
                          </div>
                        ) : f.suggestion === "Age" && openDates?.age ? (
                          <div className="date-entry">
                            <span
                              className="date-text"
                              title="Worked out from Born and Died, or the present day"
                            >
                              {openDates.age}
                            </span>
                          </div>
                        ) : GROUPS.includes(f.suggestion as Group) &&
                          open.type === ARTICLE ? (
                          <GroupBox
                            key={`${f.value}/${clashTick}`}
                            label={f.name}
                            value={f.value}
                            readOnly={inTrash}
                            {...groupChoices(open, f.suggestion as Group)}
                            onCommit={(value) =>
                              changeGroups(open, { [f.suggestion as Group]: value })
                            }
                            onForget={(name) => askForget(f.suggestion as Group, name)}
                          />
                        ) : column ? (
                          <input
                            aria-label={f.name}
                            placeholder="Separate with commas"
                            readOnly={inTrash}
                            value={open[column]}
                            onChange={(e) => change(open.id, column, e.target.value)}
                            {...(column === "tags" &&
                              tidiesTags(open.tags, (tidy) =>
                                change(open.id, "tags", tidy)
                              ))}
                          />
                        ) : isOptionalPart(f) &&
                          open.type === ARTICLE ? (
                          <div className="part">
                            {valueBox(open, f)}
                            <label className="include" title={INCLUDE_NOTE}>
                              <input
                                type="checkbox"
                                aria-label={`Include ${f.name} in heading`}
                                disabled={inTrash}
                                checked={!!f.include}
                                onChange={(e) =>
                                  changeField(open, f.key, {
                                    include: e.target.checked,
                                  })
                                }
                              />
                              In heading
                            </label>
                          </div>
                        ) : f.suggestion === null ? (
                          <LinkableValue
                            article={open}
                            field={f}
                            articles={mine}
                            readOnly={inTrash}
                            onText={(value) => changeField(open, f.key, { value })}
                            onLink={(target) =>
                              changeField(open, f.key, { value: target.title, link: target.id, shown: undefined, backShown: undefined })
                            }
                            onUnlink={() =>
                              // The box keeps the text the link showed.
                              changeField(open, f.key, { link: undefined, shown: undefined, backShown: undefined, ...(f.shown ? { value: f.shown } : {}) })
                            }
                            onCreate={(title) =>
                              changeField(open, f.key, { value: title, link: makeArticle(title).id, shown: undefined, backShown: undefined })
                            }
                            onJump={jump}
                            onShown={(text) => changeField(open, f.key, { shown: text || undefined })}
                          />
                        ) : (
                          valueBox(open, f)
                        )}
                        {!inTrash &&
                          canDelete(open, f) &&
                          column !== "tags" &&
                          !(open.type === "Experimental" && (f.suggestion === "Died" || f.suggestion === "Age")) && (
                          <button
                            className="remove"
                            aria-label={`Delete field ${f.name}`}
                            title="Delete field"
                            onClick={() => removeField(open, f)}
                            onBlur={() => setRemoving(null)}
                          >
                            {removing === f.key ? "Click again to delete" : "\u00d7"}
                          </button>
                        )}
                      </div>
                    );
                  })}
                        </div>
                        {!inTrash && (
                          <>
                            {/* Only while editing the layout. */}
                            {editing && (
                              <button title="Add a new field to this section" onClick={() => addField(open, section.id)}>
                                Add field
                              </button>
                            )}
                            {i === 0 && open.type === "Experimental" && (
                              <KeyDateMenu
                                pair={
                                  fieldsShown(open).some((f) => f.suggestion === "Born")
                                    ? openPair.join("/")
                                    : null
                                }
                                onPick={(choice) => addKeyDate(open, choice)}
                              />
                            )}
                            {i === 0 && missing.length > 0 && (
                              <button title="Bring back fields that were removed"
                                className="restore"
                                // Everything starts ticked.
                                onClick={() => setRestorePicks(missing)}
                              >
                                Restore fields
                              </button>
                            )}
                          </>
                        )}
                        <div
                          className={section.divider ? "divider" : "divider hidden"}
                        >
                          <label className="check">
                            <input
                              type="checkbox"
                              aria-label={`Show Divider for ${called}`}
                              disabled={inTrash}
                              checked={section.divider}
                              onChange={(e) =>
                                changeSection(open, section.id, {
                                  divider: e.target.checked,
                                })
                              }
                            />
                            Show Divider
                          </label>
                        </div>
                      </div>
                    );
                  })}
                  {editing && (
                    <button title="Add a new section to this article" onClick={() => addSection(open)}>Add section</button>
                  )}
                </div>
                </div>
                {(mainPicture || (!inTrash && removedMain.length > 0)) && (
                  <div className="side">
                  {mainImage && mainPicture && (
                    <figure className="portrait" aria-label="Main image">
                      <button title="View this image larger"
                        className="view"
                        aria-label={`View ${mainPicture.name}`}
                        onClick={() => setViewing(mainImage.id)}
                      >
                        <Photo picture={mainPicture} />
                      </button>
                      {!inTrash && (
                        <figcaption>
                          <button title="Stop using this as the main image (it stays in the article)"
                            aria-label={`Unset ${mainPicture.name} as main image`}
                            onClick={() => setMainImage(open.id, null)}
                          >
                            Unset as main
                          </button>
                          <button title="Take this image out of the article (it stays in the Gallery)"
                            aria-label={`Remove ${mainPicture.name} from article`}
                            onClick={() => removeImage(mainImage)}
                          >
                            Remove
                          </button>
                        </figcaption>
                      )}
                    </figure>
                  )}
                    {/* Undo stays where the main image was. */}
                    {!inTrash && removedMain.map(undoLine)}
                  </div>
                )}
              </div>
            </div>
            <section className="images" aria-label="Images">
              <h2>Images</h2>
              <ul>
                {otherImages.map((entry) => {
                  const picture = pictureOf(entry);
                  return (
                    picture && (
                      <li key={entry.id}>
                        <div className="thumb">
                          <button title="View this image larger"
                            className="view"
                            aria-label={`View ${picture.name}`}
                            onClick={() => setViewing(entry.id)}
                          >
                            <Photo picture={picture} />
                          </button>
                        </div>
                        {!inTrash && (
                          <div>
                            <button title="Show this image at the top of the article"
                              aria-label={`Make ${picture.name} the main image`}
                              onClick={() => setMainImage(open.id, entry.id)}
                            >
                              Make main
                            </button>
                            <button title="Take this image out of the article (it stays in the Gallery)"
                              aria-label={`Remove ${picture.name} from article`}
                              onClick={() => removeImage(entry)}
                            >
                              Remove
                            </button>
                          </div>
                        )}
                      </li>
                    )
                  );
                })}
              </ul>
              {!inTrash && removedImages.filter((p) => !p.is_main).map(undoLine)}
              {imageNote && <p role="status">{imageNote}</p>}
              {!inTrash && (
                <>
                  <button title="Add image files from your computer" disabled={adding} onClick={() => addImages(open)}>
                    Add image
                  </button>{" "}
                  <button title="Add images already in the Gallery" disabled={!unused.length} onClick={() => setPicks([])}>
                    Add from Gallery
                  </button>
                </>
              )}
            </section>
            <Related
              key={`related ${open.id}`}
              article={open}
              articles={mine}
              links={links}
              names={names.filter((n) => n.article_id === open.id)}
              readOnly={inTrash}
              onLink={(id) => addLink(open.id, id)}
              onCreate={(title) => addLink(open.id, makeArticle(title).id)}
              onUnlink={(id) => removeLink(open.id, id)}
              onLabel={(id, text) => labelLink(open.id, id, text)}
              onRemoveName={removeName}
              onRestoreName={insertName}
              onJump={jump}
            />
            {open.type === "Experimental" ? (
              keyEvents(open)
            ) : (
            <ArticleEvents
              events={timelineEvents.filter(
                (e) =>
                  !e.deleted_at &&
                  eventLinks.some(
                    (l) => l.event_id === e.id && l.article_id === open.id
                  )
              )}
              timelines={timelines}
              calendar={useCal}
              readOnly={inTrash}
              onOpen={showEvent}
            />
            )}
            <ArticleCards
              cards={bloodlineCards.filter(
                (c) => !c.deleted_at && c.article_id === open.id
              )}
              bloodlines={bloodlines.filter((b) => b.project_id === open.project_id)}
              readOnly={inTrash}
              onOpen={showCard}
              canAdd={
                open.type === ARTICLE &&
                openPair[0] === "Born" &&
                fieldsOf(open).some((f) => f.suggestion === "Born")
              }
              title={open.title}
              countFamily={(bl) => countFamily(open.id, bl)}
              onAdd={(target, who) => bringToBloodline(open.id, target, who)}
              showAsModal={showAsModal}
            />
            {(() => {
              // The pins linked to this article, on maps that are still there.
              const onMaps = pins.filter(
                (p) => p.article_id === open.id && maps.some((m) => m.id === p.map_id)
              );
              if (!onMaps.length) return null;
              return (
                <section className="related" aria-label="On maps">
                  <h2>On maps</h2>
                  <ul>
                    {onMaps.map((p) => {
                      const name = maps.find((m) => m.id === p.map_id)?.name || "Untitled Map";
                      return (
                        <li key={p.id}>
                          {inTrash ? (
                            <span>{name}</span>
                          ) : (
                            <button className="jump" title="Show this pin on its map" onClick={() => showPin(p)}>
                              {name}
                            </button>
                          )}
                          {p.name.trim() && p.name.trim() !== open.title.trim() && <small> ({p.name})</small>}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })()}
            <AppearsIn
              key={`appears ${open.id}`}
              groups={mentions}
              readOnly={inTrash}
              onJump={showMention}
            />
            {open.type === "Experimental" && <h2 className="notes-head">Notes</h2>}
            <SpellArea
              key={open.id}
              className="body"
              aria-label="Article text"
              placeholder="Start writing..."
              readOnly={inTrash}
              value={open.body}
              spell={spell}
              onChange={(e) => change(open.id, "body", e.target.value)}
              onLookUp={(box, start, end) => lookUpInBox(box, start, end)}
            />
          </>
        ) : binnedImage ? (
          <section key={binnedImage.id} aria-label="Image in the Trash">
            <div className="choices">
              <button title="Take this image out of the Trash"
                onClick={() => {
                  restorePicture(binnedImage.id);
                  leaveBinned();
                }}
              >
                Restore
              </button>
              <button title="Delete this image for good (asks first)" onClick={() => setDooming(binnedImage.id)}>
                Delete forever
              </button>
            </div>
            <h2>{binnedImage.name}</h2>
            <div className="large">
              <Photo picture={binnedImage} />
            </div>
            <p>{useCount(binnedImage.id)}</p>
          </section>
        ) : binnedEventRow ? (
          <section key={binnedEventRow.id} aria-label="Event in the Trash">
            <div className="choices">
              <button title="Put this Event back on its Timeline" onClick={() => restoreEvent(binnedEventRow.id)}>
                Restore
              </button>
              <button title="Delete this Event for good (asks first)" onClick={() => setDooming(binnedEventRow.id)}>
                Delete forever
              </button>
            </div>
            <h2>{binnedEventRow.title || "Untitled Event"}</h2>
            <p>{eventDates(binnedEventRow)}</p>
            <p>
              On the Timeline "
              {timelines.find((t) => t.id === binnedEventRow.timeline_id)
                ?.name || "Untitled Timeline"}
              "
            </p>
            {binnedEventRow.summary && (
              <p style={{ whiteSpace: "pre-wrap" }}>{binnedEventRow.summary}</p>
            )}
          </section>
        ) : binnedCardRow ? (
          <section key={binnedCardRow.id} aria-label="Card in the Trash">
            <div className="choices">
              <button title="Put this Card back on its Bloodline" onClick={() => restoreCard(binnedCardRow.id)}>
                Restore
              </button>
              <button title="Delete this Card for good (asks first)" onClick={() => setDooming(binnedCardRow.id)}>
                Delete forever
              </button>
            </div>
            <h2>
              {(() => {
                const a = binnedCardRow.article_id
                  ? articles.find((x) => x.id === binnedCardRow.article_id)
                  : undefined;
                return shownCard(binnedCardRow, a && characterOf(a)).name || "Unnamed";
              })()}
            </h2>
            {lifeOf(useCal, binnedCardRow) && (
              <p>{lifeOf(useCal, binnedCardRow)}</p>
            )}
            <p>
              A Card on the Bloodline "
              {bloodlines.find((b) => b.id === binnedCardRow.bloodline_id)
                ?.name || "Untitled Bloodline"}
              "
            </p>
            {binnedCardRow.summary && (
              <p style={{ whiteSpace: "pre-wrap" }}>{binnedCardRow.summary}</p>
            )}
          </section>
        ) : (
          ready &&
          (inTrash ? (
            <Trash
              back={{
                label: {
                  desk: "Writer's Desk",
                  articles: "Articles",
                  gallery: "Gallery",
                  calendars: "Calendars",
                  timelines: "Timelines",
                  bloodlines: "Bloodlines",
                  maps: "Maps",
                  search: "Search Project",
                }[trashFrom],
                go: () => {
                  if (trashFrom !== "desk") return goToFeature(trashFrom);
                  if (busy || document.querySelector("dialog[open]")) return;
                  switchView(false);
                  setDesk(true);
                },
              }}
              onEmpty={() => {
                setEmptyOnly(null);
                setEmptying(true);
              }}
              onDeleteSome={(ids) => {
                setEmptyOnly(new Set(ids));
                setEmptying(true);
              }}
              onRestoreSome={restoreMany}
              asking={emptying}
              groups={[
                {
                  label: "Articles",
                  open: show,
                  items: [...trashedArticles]
                    .sort((a, b) => b.deleted_at!.localeCompare(a.deleted_at!))
                    .map((a) => ({
                      id: a.id,
                      name: a.title || "Untitled",
                      deletedAt: a.deleted_at!,
                    })),
                },
                {
                  label: "Gallery",
                  open: showBinned,
                  items: bin.map((p) => ({
                    id: p.id,
                    name: p.name,
                    picture: <Photo picture={p} />,
                    deletedAt: p.deleted_at!,
                  })),
                },
                {
                  label: "Timelines",
                  open: showBinnedEvent,
                  items: eventBin.map((e) => ({
                    id: e.id,
                    name: e.title || "Untitled Event",
                    where:
                      timelines.find((t) => t.id === e.timeline_id)?.name ||
                      "Untitled Timeline",
                    deletedAt: e.deleted_at!,
                  })),
                },
                {
                  label: "Bloodlines",
                  open: showBinnedCard,
                  items: cardBin.map((c) => ({
                    id: c.id,
                    name: (() => {
                      const a = c.article_id ? articles.find((x) => x.id === c.article_id) : undefined;
                      return shownCard(c, a && characterOf(a)).name || "Unnamed";
                    })(),
                    where:
                      bloodlines.find((b) => b.id === c.bloodline_id)?.name ||
                      "Untitled Bloodline",
                    deletedAt: c.deleted_at!,
                  })),
                },
              ]}
            />
          ) : (
            <p>Press New article to begin.</p>
          ))
        )}
      </main>
      </div>
      {viewed && viewedPicture && (
        <dialog
          key={viewed.id}
          className="viewer"
          aria-label={viewedPicture.name}
          ref={showAsModal}
          onClose={() => setViewing(null)}
        >
          <div className="large">
            <Photo picture={viewedPicture} />
          </div>
          <div className="about">
            {viewedPicture.caption && (
              <p>General caption: {viewedPicture.caption}</p>
            )}
            {viewedPicture.tags && <p>General tags: {viewedPicture.tags}</p>}
            <label>
              Caption
              <textarea
                rows={2}
                placeholder="For this article only"
                readOnly={inTrash}
                value={viewed.caption}
                onChange={(e) =>
                  describeImage(viewed.id, "caption", e.target.value)
                }
              />
            </label>
            <label>
              Tags
              <input
                placeholder="Separate with commas"
                readOnly={inTrash}
                value={viewed.tags}
                onChange={(e) =>
                  describeImage(viewed.id, "tags", e.target.value)
                }
                {...tidiesTags(viewed.tags, (tidy) =>
                  describeImage(viewed.id, "tags", tidy)
                )}
              />
            </label>
            {alsoIn.length > 0 && (
              <p>
                Also in:{" "}
                {alsoIn.map((a) => (
                  <span key={a.id}>{articleLink(a)}</span>
                ))}
              </p>
            )}
            <div className="choices">
              <button title="Close (Esc)" onClick={() => setViewing(null)}>Close</button>
            </div>
          </div>
        </dialog>
      )}
      {open && picks && (
        <dialog
          className="viewer"
          aria-label="Add from Gallery"
          ref={showAsModal}
          onClose={() => setPicks(null)}
        >
          <div className="images about">
            <p>Tick the images to add:</p>
            <ul>
              {unused.map((picture) => (
                <li key={picture.id}>
                  <label htmlFor={`pick ${picture.id}`} className="thumb">
                    <Photo picture={picture} />
                  </label>
                  <input
                    id={`pick ${picture.id}`}
                    type="checkbox"
                    aria-label={picture.name}
                    // The other boxes here are styled for typing in.
                    style={{ width: "auto" }}
                    checked={picks.includes(picture.id)}
                    onChange={(e) =>
                      setPicks(
                        e.target.checked
                          ? [...picks, picture.id]
                          : picks.filter((id) => id !== picture.id)
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          </div>
          <div className="choices">
            <button onClick={() => setPicks(null)}>Cancel</button>
            <button
              disabled={!picks.length}
              // Added oldest first, whatever order they were ticked in.
              onClick={() =>
                addFromGallery(
                  open,
                  unused
                    .map((p) => p.id)
                    .filter((id) => picks.includes(id))
                    .reverse()
                )
              }
            >
              Add
            </button>
          </div>
        </dialog>
      )}
      {looked && (
        <dialog
          key={looked.id}
          className={lookTall === looked.id ? "viewer tall" : "viewer"}
          aria-label={looked.name}
          ref={showViewer}
          tabIndex={-1}
          onClose={() => setLooking(null)}
          onKeyDown={(e) => {
            // Left and Right step through the Gallery, except while typing.
            if (!inGallery || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
            if ((e.target as HTMLElement).closest("input, textarea, select")) return;
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              stepGallery(looked.id, e.key === "ArrowRight" ? 1 : -1);
            }
          }}
        >
          <div
            className="large"
            onLoadCapture={(e) => {
              const img = e.target as HTMLImageElement;
              if (img.naturalWidth) setLookTall(img.naturalHeight >= img.naturalWidth ? looked.id : null);
            }}
          >
            <Photo picture={looked} />
          </div>
          <div className="about">
            <label>
              Name
              <input
                value={looked.name}
                onFocus={() => (nameAtOpen.current = looked.name)}
                onChange={(e) => describePicture(looked.id, "name", e.target.value)}
                onBlur={(e) => {
                  const name = e.target.value.trim();
                  if (name !== looked.name || !name) {
                    describePicture(looked.id, "name", name || nameAtOpen.current);
                  }
                }}
              />
            </label>
            <label>
              General caption
              <textarea
                rows={2}
                placeholder="Optional"
                value={looked.caption}
                onChange={(e) =>
                  describePicture(looked.id, "caption", e.target.value)
                }
              />
            </label>
            <label>
              General tags
              <input
                placeholder="Separate with commas"
                value={looked.tags}
                onChange={(e) =>
                  describePicture(looked.id, "tags", e.target.value)
                }
                {...tidiesTags(looked.tags, (tidy) =>
                  describePicture(looked.id, "tags", tidy)
                )}
              />
            </label>
            <label>
              Gallery category
              <select
                value={looked.category && picCatIds.has(looked.category) ? looked.category : ""}
                onChange={(e) => setPictureCategory(looked.id, e.target.value)}
              >
                <option value="">Uncategorised</option>
                {categoryTree(myPicCats).map(({ c, depth }) => (
                  <option key={c.id} value={c.id}>
                    {"\u00a0\u00a0".repeat(depth) + c.name}
                  </option>
                ))}
              </select>
            </label>
            {!uses.length && <p>Not used in any article.</p>}
            {uses.map(({ article, entry }) => (
              <div key={entry.id}>
                <p>
                  <strong>{articleLink(article)}</strong>
                </p>
                <div>Caption: {entry.caption || "none"}</div>
                <div>Tags: {entry.tags || "none"}</div>
              </div>
            ))}
            <div className="choices">
              {inGallery && (() => {
                const prev = galleryStep(looked.id, -1);
                const next = galleryStep(looked.id, 1);
                return (
                  <span className="viewer-steps">
                    <button
                      disabled={!prev}
                      title={
                        prev?.name !== undefined
                          ? `Previous: the last image in ${prev.name} (Left arrow)`
                          : "Previous image (Left arrow)"
                      }
                      onClick={() => stepGallery(looked.id, -1)}
                    >
                      {"\u2039"} Previous
                    </button>
                    <button
                      disabled={!next}
                      title={
                        next?.name !== undefined
                          ? `Next: the first image in ${next.name} (Right arrow)`
                          : "Next image (Right arrow)"
                      }
                      onClick={() => stepGallery(looked.id, 1)}
                    >
                      Next {"\u203a"}
                    </button>
                  </span>
                );
              })()}
              <button
                onClick={() => askTrashPictures([looked.id], () => setLooking(null))}
              >
                Delete
              </button>
              <button title="Close (Esc)" onClick={() => setLooking(null)}>Close</button>
            </div>
          </div>
        </dialog>
      )}
      {trashAsk && (() => {
        const used = trashAsk.ids.filter((id) => {
          const n = picturePlaces(id);
          return n.articles + n.cards + n.maps > 0;
        });
        const total = used.reduce(
          (sum, id) => {
            const n = picturePlaces(id);
            return {
              articles: sum.articles + n.articles,
              cards: sum.cards + n.cards,
              maps: sum.maps + n.maps,
            };
          },
          { articles: 0, cards: 0, maps: 0 }
        );
        const one = used.length === 1 && trashAsk.ids.length === 1;
        const where = [
          total.articles && `${total.articles} ${total.articles === 1 ? "article" : "articles"}`,
          total.cards && `${total.cards} Event ${total.cards === 1 ? "Card" : "Cards"}`,
          total.maps && `${total.maps} ${total.maps === 1 ? "map" : "maps"}`,
        ]
          .filter(Boolean)
          .join(", ")
          .replace(/, ([^,]*)$/, " and $1");
        return (
          <dialog ref={showAsModal} onClose={() => setTrashAsk(null)}>
            <p>
              {one
                ? `This image is used in ${where}.`
                : used.length === trashAsk.ids.length
                  ? `These ${used.length} images are used, in ${where}.`
                  : `${used.length} of these ${trashAsk.ids.length} images are used, in ${where}.`}{" "}
              Moving {one ? "it" : "them"} to the Trash hides {one ? "it" : "them"} there too, until restored.
            </p>
            <div className="choices">
              <button
                onClick={() => {
                  trashAsk.ids.forEach(trashPicture);
                  trashAsk.done();
                  setTrashAsk(null);
                }}
              >
                Move to Trash
              </button>
              <button autoFocus onClick={() => setTrashAsk(null)}>
                Cancel
              </button>
            </div>
          </dialog>
        );
      })()}
      {untying && (
        <dialog ref={showAsModal} onClose={() => setUntying(null)}>
          <p>
            {untying.events.length === 1 ? (
              <>
                This date is on a Timeline, as <strong>{untying.events[0].title || "Untitled"}</strong>.
              </>
            ) : (
              <>These dates are on {untying.events.length} Timelines.</>
            )}{" "}
            Keep {untying.events.length === 1 ? "that Event" : "those Events"} there, or move{" "}
            {untying.events.length === 1 ? "it" : "them"} to the Trash?
          </p>
          <div className="choices">
            <button
              onClick={() => {
                const u = untying;
                setUntying(null);
                untie(u.events, false);
                // Kept Events become plain Timeline Events: no link back.
                for (const e of u.events) unlinkEvent(e.id, u.article.id);
                removeField(u.article, u.field, true);
              }}
            >
              Keep on Timeline
            </button>
            <button
              onClick={() => {
                const u = untying;
                setUntying(null);
                untie(u.events, true);
                removeField(u.article, u.field, true);
              }}
            >
              Move to Trash
            </button>
            <button autoFocus onClick={() => setUntying(null)}>
              Cancel
            </button>
          </div>
        </dialog>
      )}
      {tplNaming && (() => {
        const n = tplNaming;
        const clash = !n.id && templates.find((t) => sameName(t.name, n.name.trim()));
        const taken = !!n.id && templates.some((t) => t.id !== n.id && sameName(t.name, n.name.trim()));
        return (
          <dialog ref={showAsModal} onClose={() => setTplNaming(null)}>
            <form
              method="dialog"
              onSubmit={(e) => {
                e.preventDefault();
                if (!taken) finishTplNaming();
              }}
            >
              <p>
                <label>
                  {n.id ? "New name for the template" : "Name this template"}
                  <br />
                  <input
                    autoFocus
                    value={n.name}
                    onChange={(e) => setTplNaming({ ...n, name: e.target.value })}
                  />
                </label>
              </p>
              {clash && (
                <p>
                  There's already a template called <strong>{clash.name}</strong>.
                  Saving replaces it. Articles made from it stay as they are.
                </p>
              )}
              {taken && <p>There's already a template with that name.</p>}
              <div className="choices">
                <button type="button" onClick={() => setTplNaming(null)}>
                  Cancel
                </button>
                <button type="submit" disabled={!n.name.trim() || taken}>
                  {clash ? "Replace" : n.id ? "Rename" : "Save"}
                </button>
              </div>
            </form>
          </dialog>
        );
      })()}
      {tplDeleting && (
        <dialog ref={showAsModal} onClose={() => setTplDeleting(null)}>
          <p>
            Delete the template <strong>{tplDeleting.name}</strong>? Articles
            made from it stay as they are.
          </p>
          <div className="choices">
            <button autoFocus onClick={() => setTplDeleting(null)}>
              Cancel
            </button>
            <button
              onClick={() => {
                const t = tplDeleting;
                setTplDeleting(null);
                storeTemplates(templates.filter((x) => x.id !== t.id));
              }}
            >
              Delete
            </button>
          </div>
        </dialog>
      )}
      {deletingCat && (
        <dialog ref={showAsModal} onClose={() => setDeletingCat(null)}>
          <p>
            Delete the category <strong>{deletingCat.name}</strong>?{" "}
            {(() => {
              const n = mine.filter((a) => a.category === deletingCat.id).length;
              return n === 1
                ? "Its 1 Article will move to Uncategorised. "
                : n
                  ? `Its ${n} Articles will move to Uncategorised. `
                  : "";
            })()}
            {myCats.some((x) => parentOf(x) === deletingCat.id) &&
              "The categories inside it will move up a level."}
          </p>
          <div className="choices">
            <button autoFocus onClick={() => setDeletingCat(null)}>
              Cancel
            </button>
            <button
              onClick={() => {
                const c = deletingCat;
                setDeletingCat(null);
                removeCategory(c.id);
              }}
            >
              Delete
            </button>
          </div>
        </dialog>
      )}
      {forgetting && (
        <dialog ref={showAsModal} onClose={() => setForgetting(null)}>
          <p>
            <strong>{forgetting.name}</strong> is the {forgetting.level} of{" "}
            {forgetting.users.length === 1
              ? "1 Article"
              : `${forgetting.users.length} Articles`}
            . Deleting it also clears it from their articles.
          </p>
          <div className="choices">
            <button autoFocus onClick={() => setForgetting(null)}>
              Cancel
            </button>
            <button
              onClick={() => {
                const f = forgetting;
                setForgetting(null);
                setClashTick((t) => t + 1);
                forgetUsed(f);
              }}
            >
              Delete
            </button>
          </div>
        </dialog>
      )}
      {clash && (
        <dialog
          ref={showAsModal}
          onClose={() => {
            setClash(null);
            setClashTick((t) => t + 1);
          }}
        >
          <p>
            The <strong>{clash.name}</strong> {clash.small} is in the{" "}
            <strong>{clash.already}</strong> {clash.big}. A {clash.small} can
            only be in one {clash.big}.
          </p>
          <div className="choices">
            <button onClick={(e) => e.currentTarget.closest("dialog")!.close()}>
              Cancel
            </button>
            {!(clash.big in clash.change) && (
              <button
                onClick={() => {
                  const c = clash;
                  setClash(null);
                  changeGroups(c.article, { ...c.change, [c.big]: c.already });
                }}
              >
                Use {clash.already} for {clash.article.title || "Untitled"}
              </button>
            )}
            <button
              onClick={() => {
                const c = clash;
                setClash(null);
                moveGroup(c);
              }}
            >
              Move the whole {clash.name} {clash.small} to {clash.wanted}
            </button>
          </div>
        </dialog>
      )}
      {toTrash && (
        <dialog ref={showAsModal} onClose={() => setTrashing(null)}>
          <p>
            <strong>{toTrash.title || "Untitled"}</strong> is linked to{" "}
            {liveLinks(toTrash.id).length === 1
              ? "this article"
              : `these ${liveLinks(toTrash.id).length} articles`}
            :
          </p>
          <ul className="listing">
            {liveLinks(toTrash.id).map((a) => (
              <li key={a.id}>{a.title || "Untitled"}</li>
            ))}
          </ul>
          <label>
            <input
              type="checkbox"
              checked={keepName}
              onChange={(e) => setKeepName(e.target.checked)}
            />{" "}
            Keep <strong>{toTrash.title || "Untitled"}</strong> on linked
            articles
          </label>
          <p className="warning">
            Unticked, the name is removed everywhere. This only happens if it's
            deleted forever; restoring it brings the links back.
          </p>
          <div className="choices">
            <button onClick={() => setTrashing(null)}>Cancel</button>
            <button
              onClick={() => trash(toTrash.id, keepName ? "keep" : "remove")}
            >
              Move to Trash
            </button>
          </div>
        </dialog>
      )}
      {trashingMany && (
        <dialog
          ref={showAsModal}
          onClose={() => {
            setTrashingMany(null);
            setPicking(null);
          }}
        >
          <p>
            {manyLinked.length === 1
              ? "This article is linked to from other articles:"
              : `These ${manyLinked.length} articles are linked to from other articles:`}
          </p>
          <ul className="listing">
            {manyLinked.map((id) => (
              <li key={id}>
                {mine.find((a) => a.id === id)?.title || "Untitled"}
              </li>
            ))}
          </ul>
          <label>
            <input
              type="checkbox"
              checked={keepName}
              onChange={(e) => setKeepName(e.target.checked)}
            />{" "}
            Keep {manyLinked.length === 1 ? "its name" : "their names"} on
            linked articles
          </label>
          <p className="warning">
            Unticked, the names are removed everywhere. This only happens if
            they're deleted forever; restoring them brings the links back.
          </p>
          <div className="choices">
            <button
              onClick={() => {
                setTrashingMany(null);
                setPicking(null);
              }}
            >
              Cancel
            </button>
            <button
              onClick={() =>
                trashMany(trashingMany, keepName ? "keep" : "remove")
              }
            >
              Move {trashingMany.length} to Trash
            </button>
          </div>
        </dialog>
      )}
      {asked && (
        <dialog ref={showAsModal} onClose={() => setAsking(null)}>
          <p>
            <strong>
              {linkCount(
                asked.title || "Untitled",
                askedLinks.length - trashedLinks,
                trashedLinks
              )}
            </strong>
          </p>
          <p>
            Keep the name {asked.title || "Untitled"} where it's linked? This
            action cannot be undone.
          </p>
          <div className="choices">
            <button onClick={() => setAsking(null)}>Cancel</button>
            <button onClick={() => answer(asked.id, "keep")}>Keep name</button>
            <button onClick={() => answer(asked.id, "remove")}>
              Remove everywhere
            </button>
          </div>
        </dialog>
      )}
      {emptying && (
        <dialog
          ref={showAsModal}
          onClose={() => {
            setEmptying(false);
            setEmptyOnly(null);
          }}
        >
          <p>
            {emptyOnly ? "Delete the selected items forever?" : "Delete everything in the Trash forever?"} That is{" "}
            {[
              doomedArticles.length &&
                `${doomedArticles.length} ${doomedArticles.length === 1 ? "article" : "articles"}`,
              doomedImages.length &&
                `${doomedImages.length} ${doomedImages.length === 1 ? "image" : "images"}`,
              doomedEvents.length &&
                `${doomedEvents.length} ${doomedEvents.length === 1 ? "Event" : "Events"}`,
              doomedCards.length &&
                `${doomedCards.length} Bloodlines ${doomedCards.length === 1 ? "Card" : "Cards"}`,
            ]
              .filter(Boolean)
              .join(", ")
              .replace(/, ([^,]*)$/, " and $1")}
            . This action cannot be undone.
          </p>
          {doomedLinked.length > 0 && (
            <>
              <p>Still linked from articles that aren't in the Trash:</p>
              <ul className="listing">
                {doomedLinked.map((a) => {
                  const n = stillLinked(a);
                  return (
                    <li key={a.id}>
                      {a.title || "Untitled"}: {n} {n === 1 ? "link" : "links"}
                      {a.name_choice &&
                        ` (${a.name_choice === "keep" ? "keep name" : "remove everywhere"})`}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {needAnswer && (
            <p>
              Keep their names where they're linked, or remove them everywhere?
              One answer applies to all of them, except those marked above.
            </p>
          )}
          <div className="choices">
            <button
              onClick={() => {
                setEmptying(false);
                setEmptyOnly(null);
              }}
            >
              Cancel
            </button>
            {needAnswer ? (
              <>
                <button onClick={() => emptyTrash("keep")}>Keep names</button>
                <button onClick={() => emptyTrash("remove")}>
                  Remove everywhere
                </button>
              </>
            ) : (
              <button onClick={() => emptyTrash()}>
                {emptyOnly ? "Delete selected" : "Delete everything"}
              </button>
            )}
          </div>
        </dialog>
      )}
      {binnedEventRow && dooming === binnedEventRow.id && (
        <dialog ref={showAsModal} onClose={() => setDooming(null)}>
          <p>
            Delete the Event{" "}
            <strong>{binnedEventRow.title || "Untitled Event"}</strong> forever?
            This action cannot be undone.
          </p>
          <div className="choices">
            <button onClick={() => setDooming(null)}>Cancel</button>
            <button onClick={() => deleteEvent(binnedEventRow.id)}>
              Delete forever
            </button>
          </div>
        </dialog>
      )}
      {binnedCardRow && dooming === binnedCardRow.id && (
        <dialog ref={showAsModal} onClose={() => setDooming(null)}>
          <p>
            Delete the Card{" "}
            <strong>{binnedCardRow.name || "Unnamed"}</strong> forever?
            This action cannot be undone.
          </p>
          <div className="choices">
            <button onClick={() => setDooming(null)}>Cancel</button>
            <button onClick={() => deleteCard(binnedCardRow.id)}>
              Delete forever
            </button>
          </div>
        </dialog>
      )}
      {binnedImage && dooming === binnedImage.id && (
        <dialog ref={showAsModal} onClose={() => setDooming(null)}>
          <p>
            Delete <strong>{binnedImage.name}</strong> forever?{" "}
            {useCount(binnedImage.id)} This action cannot be undone.
          </p>
          <div className="choices">
            <button onClick={() => setDooming(null)}>Cancel</button>
            <button onClick={() => deletePicture(binnedImage)}>
              Delete forever
            </button>
          </div>
        </dialog>
      )}
      {open && restorePicks && (
        <dialog ref={showAsModal} onClose={() => setRestorePicks(null)}>
          <p>Choose the fields to restore:</p>
          {missing.map((name) => (
            <div key={name}>
              <label>
                <input
                  type="checkbox"
                  checked={restorePicks.includes(name)}
                  onChange={(e) =>
                    setRestorePicks(
                      e.target.checked
                        ? [...restorePicks, name]
                        : restorePicks.filter((other) => other !== name)
                    )
                  }
                />{" "}
                {name}
              </label>
            </div>
          ))}
          <div className="choices">
            <button onClick={() => setRestorePicks(null)}>Cancel</button>
            <button
              disabled={!restorePicks.length}
              onClick={() => {
                restoreFields(open, restorePicks);
                setRestorePicks(null);
              }}
            >
              Restore
            </button>
          </div>
        </dialog>
      )}
    </div>
      {erasing && (
        <dialog ref={showAsModal} onClose={() => closeErasing(false)}>
          <p>
            {erasing.length === 1
              ? "The paragraph you erased had a Note attached:"
              : "The paragraphs you erased had Notes attached:"}
          </p>
          <ul className="listing">
            {erasing.map((id) => {
              const text = (pads[projectId] ?? []).find((n) => n.id === id)?.text ?? "";
              const line = text.trim().split("\n")[0];
              return <li key={id}>{line.length > 60 ? line.slice(0, 60) + "…" : line}</li>;
            })}
          </ul>
          <p>
            {erasing.length === 1 ? "It stays" : "They stay"} on the Scratchpad,
            no longer attached.
          </p>
          <label>
            <input
              type="checkbox"
              checked={eraseDelete}
              onChange={(e) => setEraseDelete(e.target.checked)}
            />{" "}
            Delete {erasing.length === 1 ? "Note" : "Notes"}
          </label>
          <div className="choices">
            <button onClick={() => closeErasing(eraseDelete)}>OK</button>
          </div>
        </dialog>
      )}
      {folderPrompt && (
        <dialog ref={showAsModal} onClose={() => setFolderPrompt(null)}>
          <p>
            Choose a folder for the backups of{" "}
            <strong>{projects.find((p) => p.id === folderPrompt)?.name}</strong>.
            You'll only be asked once.
          </p>
          <ul>
            <li>
              Automatic backups: every {backupEvery} minutes if
              anything has changed, and when you close Wyrdwright.
            </li>
            <li>Manual backups: whenever you click "Create a backup".</li>
            <li>
              The newest {keepCount} backups are kept, automatic and manual
              together, and older ones are removed. Your newest manual backup
              is always kept.
            </li>
            <li>Images are copied once, into an "images" folder beside them.</li>
          </ul>
          <div className="choices">
            <button onClick={() => setFolderPrompt(null)}>Later</button>
            <button
              onClick={() => {
                const id = folderPrompt;
                setFolderPrompt(null);
                chooseBackupFolder(id).catch((e) =>
                  setBackupNote(`Couldn't set the backup folder: ${e}`)
                );
              }}
            >
              Choose folder
            </button>
          </div>
        </dialog>
      )}
      {exampleAsk && (
        <dialog ref={showAsModal} onClose={() => setExampleAsk(null)}>
          <p>
            You already have the example Project, <strong>{exampleAsk.name}</strong>.
          </p>
          <p>
            <strong>Start fresh</strong> deletes it, with any changes you made in it, and makes a new copy.
          </p>
          <div className="choices">
            <button onClick={() => setExampleAsk(null)}>Cancel</button>
            <button
              onClick={() => {
                setExampleAsk(null);
                if (exampleAsk.id !== projectId) openProject(exampleAsk.id, articles);
              }}
            >
              Open it
            </button>
            <button onClick={() => makeExample(exampleAsk.id)}>Start fresh</button>
          </div>
        </dialog>
      )}
      {deleting && (
        <dialog ref={showAsModal} onClose={() => setDeleting(null)}>
          <p>
            Delete <strong>{project?.name}</strong> and all its articles,
            including those in the Trash? This action cannot be undone.
          </p>
          {deleting.folder && (
            <label>
              <input
                type="checkbox"
                checked={alsoBackups}
                onChange={(e) => setAlsoBackups(e.target.checked)}
              />{" "}
              Also delete this Project's backups in {deleting.folder}
            </label>
          )}
          <div className="choices">
            <button onClick={() => setDeleting(null)}>Cancel</button>
            <button onClick={() => deleteProject(deleting.folder)}>
              Delete Project
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}