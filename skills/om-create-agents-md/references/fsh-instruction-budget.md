# Instruction budget: 32 KiB per AGENTS.md chain (FSH fork)

A coding agent loads the `AGENTS.md` files from the repository root down to its working
directory and stops once their combined size reaches its project-instruction budget. Codex's
default `project_doc_max_bytes` is 32 KiB: 32,768 bytes, a byte budget, not characters or
tokens. Everything past it is dropped from the prompt without a warning, so a rule at the end of
a long chain is not lower priority; it is absent.

- Keep every root-to-leaf chain within 32,768 bytes. The root file is part of every chain, so
  keep it well under the budget and leave room for the nested files.
- Check after every change to any `AGENTS.md`, in step 6 and again on the final draft: every
  chain through the target, which for the root file means every chain in the repository. When
  the repository has its own budget check (a script or a CI job), run it as well.
- Codex reads `AGENTS.override.md` in place of `AGENTS.md` in a directory that has one; measure
  that file there instead.
- Over budget: move long procedure, option tables and worked examples into a document the file
  points to and the agent reads on demand. Hard rules, boundaries and routing stay in the file.

Run from the repository root. It prints the largest chain through the target, in bytes, with the
draft standing in for the target file:

```sh
# agents_chain_max <target AGENTS.md, repo-relative> <draft file>
agents_chain_max() {
  set -- "${1#./}" "$2"
  case "$1" in */*) shadow="${1%/AGENTS.md}/AGENTS.override.md" ;; *) shadow=AGENTS.override.md ;; esac
  [ -f "$shadow" ] && echo "warning: $shadow shadows $1; measuring the override" >&2
  target_dir=$(dirname "$1")
  { printf '%s\n' "$1"; git -c core.quotePath=false ls-files -co --exclude-standard | grep -E '(^|/)AGENTS(\.override)?\.md$' | sed 's/\.override\.md$/.md/'; } | sort -u |
  while IFS= read -r leaf; do
    dir=$(dirname "$leaf")
    if [ "$target_dir" != . ]; then
      case "$dir/" in "$target_dir"/*) ;; *) continue ;; esac
    fi
    total=0
    while :; do
      if [ "$dir" = . ]; then file=AGENTS.md; else file="$dir/AGENTS.md"; fi
      [ -f "${file%.md}.override.md" ] && file="${file%.md}.override.md"
      if [ "$file" = "$1" ]; then total=$((total + $(wc -c < "$2")))
      elif [ -f "$file" ]; then total=$((total + $(wc -c < "$file"))); fi
      [ "$dir" = . ] && break
      dir=$(dirname "$dir")
    done
    printf '%s %s\n' "$total" "$leaf"
  done | sort -rn | head -n 1
}
agents_chain_max packages/api/AGENTS.md /tmp/agents-draft.md   # e.g. "29874 packages/api/AGENTS.md"
```

Report the largest chain and its leaf in the step 9 handover; over 32,768 is a verification
failure.
