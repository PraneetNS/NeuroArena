# Guide for project admins and mentors

Welcome, and thank you for helping. This is how we run NeuroArena during Winter of Code Social.

## Every day or two

1. **Assign issues.** Give an unassigned issue to the first person whose comment shows a plan. One open issue per person.
2. **Free forgotten issues.** After five quiet days, ask once. After two more, unassign and say it is open again.
3. **Start waiting checks.** GitHub holds the checks of new contributors. Read the changed files first, above all anything in `.github/`, `package.json` or `scripts/`, then press *Approve and run*.
4. **Review.** Say what is good, then what must change and why. Help people get there; do not finish it for them.

## Before you merge

- [ ] Labels: `wocs` **and** exactly one of `level 1`, `level 2`, `level 3`. **After the merge it is too late**, and the contributor gets no points. The check "ready to merge for WOCS" is red until they are there.
- [ ] `check (typecheck)`, `check (test)` and `check (build)` are green.
- [ ] You opened the Vercel preview and tried the change. **Merging releases it to neuroarena.in.**
- [ ] For changes to playing, training or saves: `pnpm build`, then `pnpm test:e2e` and the mode that fits, one at a time. CI does not run these.
- [ ] The author said whether AI helped, and can explain the change.

If a release breaks the game, use *Instant Rollback* under Deployments in Vercel first and look for the cause afterwards.

## Choosing a level

| Level | Typical work |
| --- | --- |
| `level 1` | One or two files, the solution is clear: a text, a style, a small bug |
| `level 2` | Several files or a new piece of interface, with a test |
| `level 3` | A new system, performance work, or a change in training or rendering |

Judge the finished work, not the number of lines. Do not split one task into many to raise points.

## Good issues

Title, why it matters, files to look at, what "done" means, and a level. Only create an issue if the game gets better when it is solved.
