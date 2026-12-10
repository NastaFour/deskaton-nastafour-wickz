---
trigger: always_on
description: Enforce concise file-header comments only, ban obvious inline comments, treat code as source of truth over comments, verify live/leftover/ghost wiring, and keep parallel task context scoped.
---

# Code Comments, Code-Over-Comments Truth & Scoped Context

## 1. File-Header Comments Only (Signal, Never Noise)
- Put at most one concise header block (3-6 lines) at the top of each source file: state the file's responsibility, public entrypoints/contracts, and any non-obvious invariants or side effects.
- Do **not** add obvious comments that narrate syntax, variable assignments, imports, types, or self-explanatory function calls.
- Only add an inline comment when a non-obvious **why** cannot be expressed through naming or types (e.g., race conditions, ordering invariants, security constraints, or external quirks).

## 2. Never Assume Comments Are 100% True (Code > Comments)
- Treat existing comments, docstrings, and markdown docs as claims to verify, never as proof.
- Before relying on or editing existing behavior, inspect the actual implementation (`path:line`).
- If a comment and the code disagree, **the code wins**: fix or delete the stale comment in the same change instead of assuming the comment is right.

## 3. Live vs. Leftover vs. Ghost Wiring
- Before building on or calling an existing module, verify its actual state:
  - **live**: wired and executed on the active path (safe to extend).
  - **leftover**: still in the tree, no longer on the main path (do not touch unless in scope).
  - **ghost**: named in docs/types/stubs, not wired (never implement against it as if it worked).
- For non-trivial changes in shared code, explicitly note first-order **Hits** (what actually breaks or moves) and **Does not hit** (adjacent code that stays untouched).

## 4. Scoped Context for Parallel Tasks (Worktrees)
- When handing off or running parallel tasks (e.g., Deska worktrees), list only the exact files to **Load** and explicitly list **Do NOT load** for unrelated modules/tasks to keep context tight and conflict-free.
