Vendored from https://github.com/alirezarezvani/claude-skills/tree/main/marketing-skill/skills/copywriting at commit b078bb8996405fe980c384136f6ed9226cbf2489. License: MIT, Copyright (c) Alireza Rezvani.

Local changes: Dodger trigger paths added to the description and a pointer to `.claude/product-marketing-context.md` under the heading.

Score headlines with `python3 -I .claude/skills/copywriting/scripts/headline_scorer.py --file <list>` from the repo root. The scorer rewards power words and numbers; treat it as a check, never as permission for hype.

To replace this skill, drop the new files here (or a new folder beside it), keep the Dodger pointer line, and update the copy rule in CLAUDE.md if the name changes.
