// The guided tours. A tour only points at things: nothing in your Project
// changes. Change the words here. Put **two stars** round a button's name to
// show it in bold.

import type { HelpTopicId } from "./helpContent";

export type TourStep = {
  // CSS selector of what to point at (the first one showing).
  target: string;
  title: string;
  text: string;
  // The Feature Panel is opened for this step (it is closed otherwise).
  panel?: boolean;
  // The Scratchpad is opened (true) or closed (false) for this step.
  pad?: boolean;
  // Left out of the tour when there's nothing to point at as it starts
  // (an empty month, a Note that isn't there).
  optional?: boolean;
};

export type Tour = {
  id: string;
  name: string;
  // The page it runs on: the tour takes you there first.
  page: HelpTopicId;
  steps: TourStep[];
  // When nothing matching `when` is showing as the tour starts (no articles,
  // no maps yet), these steps are shown instead: they point at the New button.
  empty?: { when: string; steps: TourStep[] };
};

export const TOURS: Tour[] = [
  {
    id: "start",
    name: "Getting started",
    page: "desk",
    steps: [
      {
        target: ".desk-page .sheet",
        title: "The Writer's Desk",
        text: "This is where you write. It is one continuous page for each Project, and it saves as you type. Nothing else gets in its way.",
      },
      {
        target: ".desk-toggle",
        title: "Worldbuilding",
        text: "**Worldbuilding** switches to your world: Articles, Calendars, Timelines and more. Ctrl+Tab does the same, and brings you back.",
      },
      {
        target: ".desk-back",
        title: "Back",
        text: "**Back** retraces your steps, wherever you have been. Ctrl+Backspace or your mouse's back button does the same.",
      },
      {
        target: ".scratch-tab",
        title: "The Scratchpad",
        text: "Quick notes that sit beside whatever you are doing. Click the **Scratchpad** tab, or press Ctrl+].",
      },
      {
        target: ".feature-tab",
        title: "The Features tab",
        text: "Click the **Features** tab, or press Ctrl+[, to open the Feature Panel. It is the way to every other part of Wyrdwright.",
      },
      {
        target: ".feature-list",
        title: "Every module is here",
        text: "Writer's Desk, Articles, Calendars, Timelines, Bloodlines, Maps and Gallery. At the top are your Project and backup buttons.",
        panel: true,
      },
      {
        target: '.feature-list [title^="Search the whole Project"]',
        title: "Search Project",
        text: "Looks through everything at once. Ctrl+Shift+F from anywhere.",
        panel: true,
      },
      {
        target: '.feature-list [title^="Settings"]',
        title: "Settings",
        text: "Appearance, writing options, templates and backups. Ctrl+, opens it.",
        panel: true,
      },
      {
        target: '.feature-list [title="Help (F1)"]',
        title: "Help",
        text: "Help for the page you are on, a list of every shortcut, and tips.",
        panel: true,
      },
      {
        target: ".help-tab",
        title: "F1 any time",
        text: "Press F1, or click the **Help** tab, whenever you want help. That is the tour. Happy writing!",
      },
    ],
  },

  {
    id: "desk",
    name: "Writer's Desk",
    page: "desk",
    steps: [
      {
        target: ".desk-page .sheet",
        title: "Your page",
        text: "One continuous page for each Project. Click and type: it saves as you go. Ctrl+F finds and replaces.",
      },
      {
        target: ".desk-tools",
        title: "Formatting",
        text: "Bold, italic, headings, quotes, lists and scene breaks. Hover over a button to see its shortcut.",
      },
      {
        target: '.desk-tools [title="Spelling and grammar"]',
        title: "Spelling and grammar",
        text: "Turns the underlining on or off and keeps the list of words this Project never underlines. Right-click an underlined word for suggestions.",
      },
      {
        target: '.desk-tools [title^="Special characters"]',
        title: "Special characters",
        text: "Accented and unusual letters for the names in your world. Ctrl+Shift+C.",
      },
      {
        target: ".desk-outline",
        title: "The Outline",
        text: "Your headings and bookmarks. Click one to jump there. Select some words and press Ctrl+D to bookmark them.",
        optional: true,
      },
      {
        target: ".scratch-tab",
        title: "Notes beside the page",
        text: "Open the **Scratchpad** and drag a Note onto a paragraph to attach it there.",
      },
      {
        target: ".desk-toggle",
        title: "Worldbuilding",
        text: "**Worldbuilding** (Ctrl+Tab) takes you to your Articles, Calendars and the rest, and back again.",
      },
    ],
  },

  {
    id: "articles",
    name: "Articles",
    page: "articles",
    empty: {
      when: ".world-side input.title",
      steps: [
        {
          target: "nav .new-split",
          title: "New article",
          text: "No article is open yet. Press **New article** to make one: only the title is needed. The ▾ beside it chooses a template. Take this tour again once you have one.",
        },
        {
          target: 'nav [title="Add a category to the article list"]',
          title: "New category",
          text: "**New category** adds your own category to the list, to keep your articles in order.",
        },
      ],
    },
    steps: [
      {
        target: "nav .new-split",
        title: "New article",
        text: "**New article** starts a new article: only the title is needed. The ▾ beside it chooses a template.",
      },
      {
        target: "nav .article-list",
        title: "The article list",
        text: "Your five most recent articles at the top, then your own categories. **New category** adds one; drag an article onto a category to file it.",
      },
      {
        target: ".world-side input.title",
        title: "The article",
        text: "The title, then the Summary and fields. Click any field to type in it. Typing a name offers matching articles to link to.",
      },
      {
        target: ".world-side .head [aria-pressed]",
        title: "Edit layout",
        text: "**Edit layout** lets you add and move fields, add sections and columns, switch to another template and save the result as a template.",
      },
      {
        target: '.world-side .head input[title^="Search articles"]',
        title: "Search articles",
        text: "Finds an article by its title, other names or tags. Ctrl+F.",
      },
      {
        target: ".world-side section.images",
        title: "Images",
        text: "Add pictures from your computer, or ones already in the Gallery.",
        optional: true,
      },
      {
        target: ".world-side section.related",
        title: "Further down",
        text: "Links to other articles, Events, Bloodlines Cards, maps, and **Appears in**: every place on the Writer's Desk where this article's name is written. Hover over a link to see its Summary.",
        optional: true,
      },
      {
        target: 'nav [title="Choose articles to move to the Trash"]',
        title: "Delete",
        text: "Tick several articles to move them to the Trash together. **Delete article** at the top moves just the one that is open.",
      },
    ],
  },

  {
    id: "calendars",
    name: "Calendars",
    page: "calendars",
    steps: [
      {
        target: ".cal-list",
        title: "Your calendars",
        text: "Every calendar in this Project. The one marked “in use” is the one that dates across the Project follow.",
      },
      {
        target: '.cal-list [title="Make a new calendar"]',
        title: "New calendar",
        text: "**New calendar** makes one from nothing, or from a copy of the real-world calendar.",
      },
      {
        target: ".cal-modes",
        title: "View and Edit",
        text: "**View** shows the calendar month by month. **Edit** changes its days, months, Ages, seasons and cycles.",
      },
      {
        target: ".cal-today",
        title: "The present day",
        text: "Where “now” is in your story. Click the date to change it.",
        optional: true,
      },
      {
        target: ".mv-bar",
        title: "Getting about",
        text: "Step from month to month, jump to the **Present day**, or pick an Age, year and month.",
        optional: true,
      },
      {
        target: ".mv-grid",
        title: "The month",
        text: "Click a day to see it on the right. Dots mark days with notes, Events or Article dates.",
        optional: true,
      },
      {
        target: "aside.cal-day",
        title: "The day picked",
        text: "Click a day and it shows here: its date, season and cycles, what happens that day, and your notes for it. **Make present day** is here too.",
        optional: true,
      },
      {
        target: 'input[title^="Search Ages"]',
        title: "Search",
        text: "Finds Ages, cycles and day notes. Ctrl+F.",
      },
    ],
  },

  {
    id: "timelines",
    name: "Timelines",
    page: "timelines",
    empty: {
      when: ".tl-canvas",
      steps: [
        {
          target: '[title="Start a new, empty Timeline"]',
          title: "New Timeline",
          text: "There are no Timelines yet. Press **New Timeline** to make one, then take this tour again.",
        },
      ],
    },
    steps: [
      {
        target: ".tl-list",
        title: "Your Timelines",
        text: "Every Timeline in this Project: click one to open it. **New Timeline**, **Rename Timeline** and **Duplicate Timeline** are at the top.",
      },
      {
        target: ".tl-canvas",
        title: "The Timeline",
        text: "Time runs down the page, with the dates on the left. Double-click an empty space to add an Event. Click to select, double-click to edit, drag to change its date.",
      },
      {
        target: '.tl-bar [title^="Add an Event"]',
        title: "New Event",
        text: "**New Event** adds an Event, just like double-clicking an empty space.",
      },
      {
        target: ".tl-heads",
        title: "Columns",
        text: "Events sit in columns. **+ Column** adds one, the 📌 keeps a column beside the dates, and dragging a column's edge makes it wider or narrower.",
      },
      {
        target: ".tl-all-links",
        title: "Links between Events",
        text: "Drag from an Event's link handle onto another Event to link them. Tick **Show all links** to see every link, not just the ones you hover over.",
      },
      {
        target: '.tl-bar [title^="Zoom out"]',
        title: "Zoom",
        text: "**−** and **+** zoom out and in (Ctrl and the mouse wheel do the same). **Go to start** slides back to the beginning.",
      },
      {
        target: 'input[title^="Search Events"]',
        title: "Search",
        text: "Finds Events by their words. Ctrl+F.",
      },
    ],
  },

  {
    id: "bloodlines",
    name: "Bloodlines",
    page: "bloodlines",
    empty: {
      when: ".bl-canvas",
      steps: [
        {
          target: '[title="Start a new, empty Bloodline"]',
          title: "New Bloodline",
          text: "There are no Bloodlines yet. Press **New Bloodline** to make one, then take this tour again.",
        },
      ],
    },
    steps: [
      {
        target: ".bl-list",
        title: "Your Bloodlines",
        text: "Every Bloodline in this Project: click one to open it. **New Bloodline**, **Rename Bloodline** and **Duplicate Bloodline** are at the top.",
      },
      {
        target: ".bl-canvas",
        title: "The family tree",
        text: "Double-click an empty space to add a Card, and double-click a Card to edit it. Drag from one Card's link point onto another to link them.",
      },
      {
        target: ".bl-card",
        title: "A Card",
        text: "One person, who can be linked to an Article. Drag a Card's top strip to move it with its descendants. The padlock keeps it in place when you Shuffle.",
        optional: true,
      },
      {
        target: '.bl-tools [title^="Slide back"]',
        title: "Centre",
        text: "**Centre** slides back to the + at the centre of this Bloodline.",
      },
      {
        target: ".bl-nav-name",
        title: "Families",
        text: "Step through the Families with ◀ and ▶, or pick one to go to. Zoom out far enough and Cards gather into their Family, Lineage or Dynasty.",
      },
      {
        target: '.bl-tools [title^="Tidy the whole"]',
        title: "Shuffle",
        text: "**Shuffle** tidies the whole Bloodline into a family tree. The ▾ chooses how.",
      },
      {
        target: ".bl-grid-tick",
        title: "Snap to grid",
        text: "Cards snap into columns, with one row for each generation.",
      },
      {
        target: 'input[title^="Search Cards"]',
        title: "Search",
        text: "Finds Cards by name. Ctrl+F.",
      },
    ],
  },

  {
    id: "maps",
    name: "Maps",
    page: "maps",
    empty: {
      when: ".map-view",
      steps: [
        {
          target: '[title="Add a new map"]',
          title: "New Map",
          text: "There are no maps yet. Press **New Map** and choose a picture of your map, then take this tour again.",
        },
      ],
    },
    steps: [
      {
        target: ".map-list",
        title: "Your maps",
        text: "Every map in this Project: click one to open it. **New Map** adds one from a picture file. **Rename Map** and **Delete Map** are here too.",
      },
      {
        target: ".map-view",
        title: "The map",
        text: "Drag to move about and use the mouse wheel to zoom. Double-click to drop a pin. Click a pin to name it or link it to an Article or another map.",
      },
      {
        target: ".map-types-bar [aria-expanded]",
        title: "Pin types",
        text: "**Pin types** sets the colour and symbol for each kind of pin, and adds your own kinds.",
      },
      {
        target: ".map-types-bar [aria-pressed]",
        title: "Hide names",
        text: "**Hide names** shows pin names only when you hover over a pin.",
      },
      {
        target: '.map-types-bar [title^="Put a text label"]',
        title: "Labels",
        text: "**Add label** puts a text label in the middle of the screen. Untick **Labels** to hide them all.",
      },
      {
        target: '.map-types-bar [title="Show the whole map"]',
        title: "Finding your way back",
        text: "**Centre map** puts the middle of the map in the middle. **Fit to window** shows the whole map.",
      },
      {
        target: '.map-types-bar [title^="Save the map"]',
        title: "Export picture",
        text: "**Export picture** saves the map as a picture, with its pins and labels.",
      },
      {
        target: 'input[title^="Search pins"]',
        title: "Search",
        text: "Finds pins and labels. Ctrl+F.",
      },
    ],
  },

  {
    id: "gallery",
    name: "Gallery",
    page: "gallery",
    empty: {
      when: ".gallery ul li",
      steps: [
        {
          target: ".gallery-drop",
          title: "Add images",
          text: "There are no pictures yet. Press **Add images**, or drag picture files onto this box. Then take this tour again.",
        },
        {
          target: '[title="Add a category to the Gallery"]',
          title: "New category",
          text: "**New category** adds your own category, to keep pictures in order.",
        },
      ],
    },
    steps: [
      {
        target: ".gallery ul",
        title: "Your pictures",
        text: "Every picture in the Project, stored once and usable anywhere. Click one to see it large with its name, caption and tags. The arrow keys step through them.",
      },
      {
        target: ".gallery-head",
        title: "Sort, filter and size",
        text: "Sort by date or name. Tick **Not used** to see only pictures that nothing uses yet. **Size** makes the pictures bigger or smaller. Ctrl+F finds pictures by name, caption or tags.",
      },
      {
        target: ".gallery-cats",
        title: "Categories",
        text: "**New category** adds one. Drag pictures onto a category to file them.",
      },
      {
        target: ".gallery-drop",
        title: "Add images",
        text: "**Add images** brings in pictures from your computer. You can also drag files onto this box.",
      },
      {
        target: 'nav [title^="Choose images to move"]',
        title: "Delete",
        text: "Tick pictures (Shift-click for a run) to move several to the Trash.",
      },
    ],
  },

  {
    id: "scratchpad",
    name: "Scratchpad",
    page: "desk",
    steps: [
      {
        target: ".scratch-tab",
        title: "The Scratchpad tab",
        text: "Opens and closes the Scratchpad, on any page. Ctrl+] does the same.",
        pad: true,
      },
      {
        target: ".scratch-list",
        title: "Your Notes",
        text: "Double-click an empty space to start a Note. Click a Note to select it, double-click to edit it, and drag it to move it.",
        pad: true,
      },
      {
        target: ".scratch-search",
        title: "Find Notes",
        text: "Finds words in your Notes. Ctrl+F while you are in the Scratchpad.",
        pad: true,
      },
      {
        target: ".desk-page .sheet",
        title: "Notes on paragraphs",
        text: "Drag a Note onto a paragraph to attach it there. It then stays beside that paragraph as you scroll.",
        pad: true,
      },
      {
        target: ".scratch-marks",
        title: "Markers",
        text: "Show where your Notes are on the page. Click one to jump there.",
        pad: true,
        optional: true,
      },
      {
        target: ".scratch-list",
        title: "Deleting",
        text: "Select a Note and press Delete. Ctrl+Z brings it back until Wyrdwright is closed.",
        pad: true,
      },
    ],
  },

  {
    id: "search",
    name: "Search Project",
    page: "search",
    steps: [
      {
        target: ".psearch input",
        title: "Search the whole Project",
        text: "Type a word or two. Ctrl+Shift+F brings you here from anywhere.",
      },
      {
        target: ".psearch",
        title: "Results",
        text: "Articles, Desk, Events, Cards, Calendars, maps and more, grouped by where they are. Click a result to go straight to it.",
      },
      {
        target: ".world-side .desk-back",
        title: "Back",
        text: "After you jump to a result, **Back** (Ctrl+Backspace) brings you here again.",
      },
    ],
  },

  {
    id: "settings",
    name: "Settings",
    page: "settings",
    steps: [
      {
        target: ".settings-list",
        title: "Sections",
        text: "**Appearance**, **Writing**, **Articles** and **Backups**. Click one to see its options.",
      },
      {
        target: ".settings-body",
        title: "Options",
        text: "Appearance: Light, Dark or Windows mode, and your accent colour. Writing: spelling, your word list and the Worldbuilding nudge. Articles: your templates. Backups: how often, how many and where.",
      },
      {
        target: ".settings-reset",
        title: "Reset to defaults",
        text: "**Reset to defaults** puts just this section back as it started. It asks first.",
      },
      {
        target: '.feature-list [title^="Settings"]',
        title: "Getting here",
        text: "**Settings** is at the bottom of the Feature Panel. Ctrl+, opens it from anywhere.",
        panel: true,
      },
    ],
  },

  {
    id: "trash",
    name: "Trash",
    page: "trash",
    empty: {
      when: ".trash-group",
      steps: [
        {
          target: ".trash-page",
          title: "The Trash is empty",
          text: "Deleted Articles, Events, Cards, pictures and more wait here until you restore them or delete them for good.",
        },
      ],
    },
    steps: [
      {
        target: ".trash-group",
        title: "What's in the Trash",
        text: "Grouped by kind. Click something to look at it, or tick boxes to choose several.",
      },
      {
        target: '.trash-head [title^="Take the ticked"]',
        title: "Restore selected",
        text: "**Restore selected** puts the ticked things back where they were.",
      },
      {
        target: '.trash-head [title^="Delete the ticked"]',
        title: "Delete selected",
        text: "**Delete selected** deletes the ticked things for good. It asks first.",
      },
      {
        target: '.trash-head [title^="Delete everything"]',
        title: "Delete all",
        text: "**Delete all** empties the Trash for good. It asks first.",
      },
      {
        target: '.trash-head [title^="Go back"]',
        title: "Return",
        text: "Takes you back to the page you came from.",
      },
    ],
  },
];