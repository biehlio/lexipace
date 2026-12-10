# Domain docs

## Before exploring

Read the root GLOSSARY.md and ADRs in docs/adr/ relevant to the work.

If these do not exist, proceed silently. The domain-modeling skill
creates them lazily when terms or decisions are resolved.

## Layout

This is a single-context repo:

- GLOSSARY.md: domain vocabulary.
- docs/adr/: architecture decisions.

## Vocabulary

Use glossary terms in issue titles, proposals, hypotheses, and test names.
If a concept is missing, reconsider whether it belongs to the domain;
note real gaps for domain-modeling.

## ADR conflicts

Explicitly flag proposals that contradict an existing ADR, identifying
the ADR and explaining why the decision is worth reopening.
