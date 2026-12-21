// The words in the Help panel (F1). Change the text here, nothing else.
// Put **two stars** round a button's name to show it in bold.

export type HelpTopicId =
  | "desk"
  | "articles"
  | "calendars"
  | "timelines"
  | "bloodlines"
  | "maps"
  | "gallery"
  | "scratchpad"
  | "search"
  | "settings"
  | "trash";

export type HelpPageId = HelpTopicId | "start" | "shortcuts" | "tips" | "contact" | "about";

export type HelpTopic = {
  id: HelpTopicId;
  name: string;
  // What it's for.
  about: string;
  // Common jobs, in short.
  how: string[];
  // Shortcuts that belong to this page: [keys, what it does].
  keys: [string, string][];
};

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: "desk",
    name: "Writer's Desk",
    about:
      "Your story, on one continuous page for each Project. Nothing else gets in the way of the words.",
    how: [
      "Click on the page and type. It saves as you go.",
      "The Outline on the left lists your headings and bookmarks. Click one to jump there.",
      "Select some words and press Ctrl+D to bookmark them. Double-click a bookmark in the Outline to rename it.",
      "Press Ctrl+F to find and replace. F3 goes to the next match.",
      "Right-click for Cut, Copy, Paste and spelling suggestions. Spelling choices are also in Settings, under Writing.",
      "Right-click a word and pick **Look up**, or press Shift+F7, to see its meanings and synonyms. Click a synonym to put it in place of the word (Ctrl+Z undoes it). This works in Article text too.",
      "Use the **Worldbuilding** button (top of the page) to leave the Desk. Ctrl+Tab does the same.",
      "Press Ctrl+[ or click the **Features** tab on the left edge to see all the other modules.",
    ],
    keys: [
      ["Ctrl+F", "Find and replace"],
      ["F3 / Shift+F3", "Next / previous match"],
      ["Ctrl+D", "Add a bookmark"],
      ["Ctrl+B / Ctrl+I", "Bold / italic"],
      ["Ctrl+Alt+1, 2, 3", "Heading 1, 2, 3"],
      ["Ctrl+Shift+8 / Ctrl+Shift+7", "Bulleted / numbered list"],
      ["Ctrl+Shift+B", "Block quote"],
      ["Ctrl+Shift+C", "Special characters"],
      ["Shift+F7", "Look up a word (thesaurus and dictionary)"],
      ["Ctrl+Tab", "Switch between the Desk and Worldbuilding"],
    ],
  },
  {
    id: "articles",
    name: "Articles",
    about:
      "One page for each person, place, thing or idea in your world, with a Summary, fields, pictures and links.",
    how: [
      "Press **New article**. Only the title is needed. The ▾ beside it chooses a template.",
      "Type into any field and a list of matching articles appears to pick from. If you pick none, you can create an article for the name you typed.",
      "**Edit layout** lets you add and move fields, add sections and columns, switch to another template (Change template) and save the result as a template.",
      "**Connections** shows what links to this article. **Appears in** lists the places on the Writer's Desk where this article's name is written. Click one to jump there. To make a link read differently, such as \"Avalonian\" for Avalon, click the pencil beside it.",
      "Hover over a link to see the article's Summary.",
      "Your own categories organise the list on the left.",
      "Deleting an article moves it to the Trash.",
    ],
    keys: [["Ctrl+F", "Find in the article list"]],
  },
  {
    id: "calendars",
    name: "Calendars",
    about:
      "Make the calendar your world uses, with its months, Ages, seasons and cycles. One calendar is in use at a time, and dates across the Project follow it.",
    how: [
      "Make a new calendar from nothing, or start from a copy of the real-world one.",
      "**Edit** changes the days, months, Ages, periods and cycles. **Undo** takes back your last change.",
      "If you have more than one calendar, open the one you want and press **Use this calendar**. Dates across the Project then follow it. (This button only appears for a calendar that is not already in use.)",
      "Look at the calendar month by month. Click a day for its details, to add a note, or to make it the present day.",
    ],
    keys: [["Ctrl+F", "Search Ages, cycles and notes"]],
  },
  {
    id: "timelines",
    name: "Timelines",
    about:
      "Lay out Events along time to visualise your history, with their length, links to Articles, and links to each other. Make as many Timelines as you like.",
    how: [
      "Double-click an empty space to add an Event, or press **Add an Event**.",
      "Single-click to select, double-click to edit, Delete to remove (it goes to the Trash).",
      "Drag an Event up or down to change its date. Drag its top or bottom edge to change its start or end.",
      "Drag from the link handle on one Event to another to link them.",
      "Shrink Events to titles, or bundle several together, when it gets crowded.",
      "Zoom with Ctrl and the mouse wheel.",
    ],
    keys: [
      ["Ctrl+F", "Search Events"],
      ["Ctrl+wheel", "Zoom in and out"],
      ["Delete", "Move the selected Event to the Trash"],
    ],
  },
  {
    id: "bloodlines",
    name: "Bloodlines",
    about:
      "Family trees and other relationships, drawn as Cards joined by lines. A Card can be linked to an Article.",
    how: [
      "Double-click an empty space to add a Card. Double-click a Card to edit it.",
      "Drag from one Card's link point onto another Card to link them as parent, partner and so on.",
      "**Snap to grid** keeps Cards in tidy columns and one row for each generation.",
      "**Shuffle** rearranges all Bloodlines into organised family trees.",
      "Zoom out far enough and Cards gather into their Family, Lineage or Dynasty.",
      "Drag a Card's top strip to move it with its descendants.",
    ],
    keys: [
      ["Ctrl+F", "Search Cards"],
      ["Delete", "Move the selected Card to the Trash"],
    ],
  },
  {
    id: "maps",
    name: "Maps",
    about:
      "Your own map pictures, with pins and text labels. Pins can link to Articles.",
    how: [
      "Press **New Map** and choose a picture file.",
      "Double-click the map to drop a pin. Pick its type, colour and symbol, and link it to an Article if you like.",
      "Add a text label with the **Add label** button.",
      "**Export picture** saves the map with its pins and labels.",
      "**Centre map** and **Fit to window** help you find your way back.",
    ],
    keys: [["Ctrl+F", "Search pins and labels"]],
  },
  {
    id: "gallery",
    name: "Gallery",
    about:
      "Every picture in the Project in one place. A picture is stored once and can be used by any Article, Timeline Event or map.",
    how: [
      "**Add images** brings in files from your computer.",
      "Click a picture to see it large, with its name, caption and tags.",
      "Left and Right arrows step through the pictures while one is open.",
      "Sort, find and filter at the top. Categories are down the left.",
      "Tick pictures (Shift-click for a run) to move several to the Trash.",
    ],
    keys: [
      ["Ctrl+F", "Find images"],
      ["Left / Right arrow", "Previous / next picture"],
      ["Esc", "Close the large picture"],
    ],
  },
  {
    id: "scratchpad",
    name: "Scratchpad",
    about:
      "A quick place for notes that sits beside whatever you are doing. Never in the way of the page.",
    how: [
      "Open it with its tab on the right edge, or Ctrl+].",
      "Double-click an empty space to start a Note. Click a Note to select it, double-click to edit.",
      "Drag Notes about, or bundle several together.",
      "On the Desk, drag a Note onto a paragraph to attach it. A coloured marker on the scroll bar shows where Notes are, and clicking one jumps to the Note.",
      "Delete removes a Note. Undo (Ctrl+Z) can bring it back until Wyrdwright is closed.",
    ],
    keys: [
      ["Ctrl+]", "Open and close the Scratchpad"],
      ["Ctrl+F", "Find Notes (while in the Scratchpad)"],
      ["Ctrl+C / Ctrl+V", "Copy a Note, paste it where the pointer is"],
      ["Ctrl+Z", "Bring back a deleted Note"],
    ],
  },
  {
    id: "search",
    name: "Search Project",
    about: "Looks everywhere at once: Articles, Desk, Events, Cards, Calendars, maps and more, grouped by page.",
    how: [
      "Type what you want. Results are grouped by where they are.",
      "Click a result to go straight to it.",
      "**Back** (Ctrl+Backspace) returns you to where you were.",
    ],
    keys: [["Ctrl+Shift+F", "Search the whole Project"]],
  },
  {
    id: "settings",
    name: "Settings",
    about: "Options gathered in one place: Appearance, Writing, Articles and Backups.",
    how: [
      "Appearance: Light, Dark or Windows mode, and your accent colour.",
      "Writing: spelling and grammar for this Project, your word list, and the Worldbuilding nudge.",
      "Articles: your templates, and which one New article uses.",
      "Backups: how often, how many to keep, and where this Project's backups go.",
      "Each section has its own **Reset to defaults**.",
    ],
    keys: [["Ctrl+,", "Open Settings"]],
  },
  {
    id: "trash",
    name: "Trash",
    about: "Deleted things wait here until you restore them or delete them for good.",
    how: [
      "Tick things, then press **Restore selected** or **Delete selected**.",
      "**Delete all** empties the Trash for good (it asks first).",
      "Restoring an Article restores its links.",
    ],
    keys: [],
  },
];

// What the Getting started page says, before its tour button.
export const TOURS_BLURB: string[] = [
  "A short tour points out the things you will use all the time: the Writer's Desk, **Worldbuilding**, **Back**, the Scratchpad, the **Features** tab (or Ctrl+[) with every module in it, Search, Settings and Help.",
  "A tour only points. Nothing in your Project changes, and **Esc** ends it at any time.",
];

// What the Getting started page says about the example Project, before its button.
export const EXAMPLE_BLURB =
  "A small made-up world with a bit of everything in it: a story, Articles, a calendar, Timelines, Bloodlines and a map. Each press makes a fresh copy called Example Project, so it is safe to experiment. Your own Projects are not touched.";

// The About Wyrdwright page: how the app is made (AI disclosure).
export const ABOUT_TEXT: string[] = [
  "Wyrdwright is made by one person, me (Donaghue), with AI help.",
  "**Design and testing are human.** I decide what the app does and how it looks, and I try out every change in the app before it goes in.",
  "**The code is AI-written.** I'm not a programmer. The code is written by Claude Code (by Anthropic) to my designs. I don't review it line by line, so bugs are possible: please report them on the Contact and feedback page.",
  "**Artwork:** the app icon was made with AI help.",
];

// Keys that work everywhere.
export const GENERAL_KEYS: [string, string][] = [
  ["F1", "Open and close Help"],
  ["Ctrl+[", "Open and close the Feature Panel"],
  ["Ctrl+]", "Open and close the Scratchpad"],
  ["Ctrl+Shift+F", "Search the whole Project"],
  ["Ctrl+,", "Settings"],
  ["Ctrl+Tab", "Switch between the Desk and Worldbuilding"],
  ["Ctrl+Backspace", "Back to where you were (not while typing in a box)"],
  ["Mouse back button", "Back to where you were"],
  ["Esc", "Close the panel or find bar you are in"],
];

export const TIPS: { head: string; text: string }[] = [
  {
    head: "Talk instead of typing",
    text: "Press Win+H in any text box to dictate with Windows voice typing.",
  },
  {
    head: "Finding the modules",
    text: "Press Ctrl+[ or click the **Features** tab on the left edge to see every module.",
  },
  {
    head: "Going back",
    text: "Ctrl+Backspace, or your mouse's back button, retraces your steps through Articles and pages. In a text box, Ctrl+Backspace deletes a word as usual.",
  },
  {
    head: "Click, double-click",
    text: "On canvases (Scratchpad, Timelines, Bloodlines) a single click selects, a double-click edits, and a double-click on empty space makes something new.",
  },
  {
    head: "Two kinds of search",
    text: "Ctrl+F searches the page you are on. Ctrl+Shift+F searches the whole Project.",
  },
  {
    head: "Backups",
    text: "Wyrdwright backs up as you work and when you close. **Settings**, then **Backups**, says where they go and how many are kept.",
  },
  {
    head: "Thesaurus and dictionary",
    text: "Press Shift+F7 in any text box, or right-click a word and pick **Look up**. It works without the internet. Meanings and opposites come from WordNet 3.1 (Copyright 2011 Princeton University). Extra synonyms come from the Moby Thesaurus by Grady Ward (public domain).",
  },
  {
    head: "Nothing is lost at once",
    text: "Deleted Articles, Events, Cards and pictures go to the Trash first.",
  },
];