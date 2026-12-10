# Issue tracker: GitHub

Issues and specs live in biehlio/lexipace GitHub Issues. Use the gh CLI
from this repo.

## Operations

- Create: gh issue create --title "..." --body "..."
  Use a heredoc for multi-line bodies.
- Read: gh issue view <number> --json number,title,body,labels,comments
- List: gh issue list --state open --json number,title,body,labels,comments
  Add label and state filters as needed.
- Comment: gh issue comment <number> --body "..."
- Label: gh issue edit <number> --add-label "..."
  Use --remove-label to remove a label.
- Close: post the explanation with gh issue comment, then gh issue close.
  Comment separately even when the issue is already closed.

Before the first issue creation in a session, verify the target with
gh repo view --json nameWithOwner. It must be biehlio/lexipace;
confirm with the user if it differs.

## Relationships

Use native GitHub sub-issues and issue dependencies.
With gh 2.94+, use --parent on creation or --add-sub-issue on the parent;
use --blocked-by on creation or --add-blocked-by on the child.

With older gh, use the GitHub REST API:

- POST repos/{owner}/{repo}/issues/<parent>/sub_issues
  with sub_issue_id=<child database ID>.
- POST repos/{owner}/{repo}/issues/<child>/dependencies/blocked_by
  with issue_id=<blocker database ID>.

Get database IDs with gh api repos/{owner}/{repo}/issues/<n> --jq .id.
These are not issue numbers or node IDs.

If native relationships are unavailable, put "Part of #<parent>" and
"Blocked by: #<n>, #<n>" at the top of the child body, and list children
in the parent's task list. Work is unblocked when every blocker is closed.

## Pull requests as a triage surface

**PRs as a request surface: no.**

## Skill conventions

"Publish to the issue tracker" means create a GitHub issue.
"Fetch the relevant ticket" means read the GitHub issue.

## Wayfinding

- Map: one issue labelled wayfinder:map with Notes, Decisions-so-far,
  and Fog sections.
- Children: sub-issues labelled wayfinder:<type>, where type is research,
  prototype, grilling, or task.
- Frontier: the first open child in map order with no assignee and no
  open blockers. Use native issue_dependencies_summary.blocked_by,
  or check fallback "Blocked by" references.
- Claim: gh issue edit <n> --add-assignee @me, as the session's first write.
- Resolve: comment with the answer, close the child, then append a summary
  and link to the map's Decisions-so-far.
