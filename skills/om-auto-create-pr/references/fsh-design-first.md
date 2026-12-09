# Design before code (FSH)

A change to a screen's design needs its design agreed before any code exists. Building first
and designing after means the code is redone once the design is settled.

## Check (step 3, before the plan)

The work **changes a screen's design** when it adds a page, panel or dialog, adds or moves a menu
entry, or changes a screen's layout, flow, fields, columns or actions. Fixes and polish within the
existing design (a bug, spacing, an icon, copy, a state that matches the design) do not, and neither
does backend-only, API-only, CLI, CI or docs work.

The screen is **covered** when a signed-off design for it already exists:

- the spec driving the run (`--spec` or `Source doc:`) has an accepted `Prototype:` or `Atlas:`
  line that links the design for the changed screens, or
- the brief or its issue links a design the owner approved, with the approval recorded.

`Atlas: None (no screen)` in the driving spec means the spec's author decided no screen changes;
trust it unless the brief itself asks for a screen change.

## Not covered: stop before code

Stop at step 3 — no branch, no plan, no PR — with `⚠ NEEDS HUMAN CONFIRMATION`:

- name the screens the work adds or changes;
- name the repository's design step from its agent docs (a clickable atlas, a mockup, the SDLC
  Design stage's skill) and say it must be signed off first, at its clickable stage;
- give the exact command to re-run once it is: this skill with the same brief, plus `--spec` when
  the design landed in a spec.

Never write a design yourself in place of the stop, and never start code "while the design is
reviewed".
