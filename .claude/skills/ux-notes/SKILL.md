---
name: ux-notes
description: Process Matt's UX notes, the Notion page where he dumps things he wants changed in Dodger (by hand, or from the in-app Note tool with a screenshot and the screen's details). Use at the start of coordinator work, when Matt says he added notes, or when asked what's in his notes. Turns each new line into a Backlog task and keeps the page in step.
---

# /ux-notes

Matt's inbox for UX changes is the Notion page **Dodger → Matt's UX notes**
(https://app.notion.com/p/43c6a7eccf2181b9b4f5fd530602bd9a). Lines arrive two ways:

- Typed into the page by Matt, sometimes with a pasted screenshot.
- Sent from the app's **Note tool** (`src/ui/NoteTool.tsx`, `api/notes.js`): an unchecked to-do with his words, a
  picture of the screen and a gray block of details: `Screen`, `URL`, `Parked` (place, move time, block id),
  `Build` (commit and build time), `Device`, `Taken`.

## Steps

1. Fetch the page. Work through the unchecked to-dos that have no `→ Backlog:` pointer yet.
2. For each, read the words, look at any picture, and use the details: `Build` says which commit he was on (the
   issue may already be fixed since), `URL` and `Parked` let you open the same screen on the dev server (the
   `?parked=`, `?panel=`, `?first=` and other preview params in CLAUDE.md), and the block id finds the data.
3. Group lines about the same thing. Create one Backlog task per change (Source = Matt, Owner = Agent, Area and
   Priority as fits, Status Next for anything that hurts the beta, else Backlog). In Agent notes: what Matt asked,
   in his words where they matter, the screen, and how to preview it. Flag anything that would break a rule in
   `.claude/product-marketing-context.md` (claims, banned words) rather than copying it in.
4. Write `→ Backlog: <task title>` at the end of each line you filed. Don't check lines off: a line is checked only
   when its fix ships (do that then, with the commit).
5. Tell Matt in two or three lines what you filed and what you'd do first.

## Turning the Note tool on for a phone

Server: `NOTES_KEY` (Matt picks it; he runs `vercel env add NOTES_KEY production` himself) and `NOTION_TOKEN`,
whose integration must be connected to the page. In the app: Settings → hold the word "Settings" for a second →
enter the key. Settings then shows a Note tool row to turn it off. The tab sits on the left edge of every screen.
