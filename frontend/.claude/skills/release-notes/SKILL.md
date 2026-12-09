---
name: release-notes
description: Writes Vyuham release notes from the commits on main, then publishes them as a GitHub release and adds them to the in-app "What's new" page. Use when asked for release notes, a changelog entry, or to cut a release.
---

Vyuham release notes are for the people who use the product, not for the people who wrote the code. Describe what
changed for them in a few short paragraphs. Do not list commits one by one in the body.

## 1. Work out the scope

Every commit goes straight to `main` (no pull requests, no feature branches), so the scope is a range of commits.

- Releases are tagged `vMAJOR.MINOR.PATCH` (for example `v0.2.0`). The start of the range is the newest such tag.
- If there is no tag yet, the range starts at the first commit: this is the first release.
- The end of the range is `main` (or the version the user names).

List the commits with the attached script, run from the repository root:

```bash
bash frontend/.claude/skills/release-notes/scripts/find-commits.sh          # newest v* tag .. main
bash frontend/.claude/skills/release-notes/scripts/find-commits.sh v0.1.0   # v0.1.0 .. main
```

## 2. Pick what matters

Read each commit's message and, where it is unclear, its diff (`git show --stat <sha>`, then the files). Only
describe what you can confirm in the code. Never claim something the code does not do.

Surface, in this order:

- **Where data lives and who can see it**: self-hosting, storage, encryption, masking, roles, audit, anything a
  cautious customer asks about. Many Vyuham customers choose it because they don't want their data in someone
  else's cloud, so be exact here.
- **Kaveri** (data engineering): connections, pipelines, quality checks, SQL Workbench, dynamic tables.
- **Vyuham** (analytics): Ask, dashboards, metrics, alerts, reports, share links.
- **Optional AI**: what it sees and when it is off.
- **Accounts and security**: sign-in, two-factor, sessions, rate limits.
- **The Windows app**.

Leave out marketing-site changes (homepage, blog, footer, fonts), refactors, tooling and test-only commits.

## 3. Readers

- An **administrator** who runs Vyuham on their own server with Docker Compose.
- A **data engineer** who connects sources and builds pipelines in Kaveri.
- An **analyst or business user** who asks questions and builds dashboards in Vyuham.
- A **workspace owner** who manages the team, roles and sensitive data.

## 4. Write it

Plain English, short sentences, no hype. Format:

```markdown
# Vyuham <version>

<One or two sentences: what this release means for the reader.>

## <Change, named for the reader>
<A short paragraph: what it does and who it is for.>

...

## Upgrading
<Only when an administrator has to do something: new environment variables, a migration, a changed command.>

## Commits in this release
- <short sha> <subject>
```

## 5. Publish

1. Show the draft to the user and let them change it.
2. Add the release to `frontend/src/content/releases.ts` (newest first). The in-app page `/whats-new` reads it.
3. Commit and push to `main` (see the repo's CLAUDE.md), then tag and publish the GitHub release:

```bash
git tag -a v0.2.0 -m "Vyuham 0.2.0" && git push origin v0.2.0
gh release create v0.2.0 --title "Vyuham 0.2.0" --notes-file <notes.md>
```

The Windows app (`desktop/`) updates itself from GitHub releases that carry an installer and `latest.yml`. A release
made with only notes doesn't update it. To ship an app update too, bump `desktop/package.json` and run
`npm run release` in `desktop/` (see `desktop/README.md`).
