<p align="center"><img src="public/splash-logo.png" alt="Wyrdwright" width="480"></p>

# Wyrdwright

A free, open-source workshop for writers and worldbuilders, for Windows.

Wyrdwright is designed and tested by me, but the code is written with AI help (Claude Code). See AI_POLICY.md for details.

> **Alpha:** this is an early version. Expect bugs, and keep automatic backups switched on.

## What it does

- **Writer's Desk:** one continuous writing page with spelling, a word list, a thesaurus and dictionary, bookmarks and an outline.
- **Articles:** entries for the people, places and things of your world, with links between them.
- **Calendars:** your world's own calendars, with Ages, months and named days.
- **Timelines:** Events on a zoomable timeline, linked to your Articles.
- **Bloodlines:** family trees, with families, lineages and dynasties.
- **Maps:** your own maps with pins and labels.
- **Gallery** and **Scratchpad** for pictures and loose notes.
- Automatic backups to a folder you choose. Everything stays on your computer.

Press **F1** in the app for help and guided tours.

## Install

1. Download `Wyrdwright_x.x.x_x64-setup.exe` from the [Releases](../../releases) page.
2. Run it. Windows may show "Windows protected your PC", because the installer isn't paid-signed. Click **More info**, then **Run anyway**.
3. No admin password is needed. Updating: run the newer installer; your Projects are kept.

## Feedback

Report bugs or ideas through **Issues** here, or the **Contact and feedback** page in the app (F1 › Contact).

## Building it yourself

Needs [Node.js](https://nodejs.org/) and [Rust](https://www.rust-lang.org/tools/install) (see the [Tauri prerequisites](https://tauri.app/start/prerequisites/)).

```
npm install
npm run tauri dev      # run while developing
npm run tauri build    # make the installer
```

Built with Tauri 2, React, TypeScript and SQLite.

The thesaurus and dictionary use [WordNet 3.1](https://wordnet.princeton.edu/) (Princeton University) and the Moby Thesaurus by Grady Ward (public domain). See `public/words/LICENCE.txt`.

## AI disclosure

I (Donaghue) design, test and release Wyrdwright on my own, and I'm not a programmer. The code is written with AI help (Claude Code, by Anthropic). Every feature is planned, tried out and approved by me before it goes in, but I don't review the code line by line. The app icon was also made with AI help. See [AI_POLICY.md](AI_POLICY.md) for more, including what to do if you use AI in a contribution.

## Licence

Copyright © 2026 Donaghue. Released under the [GNU General Public License v3.0](LICENSE): you may use, change and share it, but shared versions must stay open under the same licence.
