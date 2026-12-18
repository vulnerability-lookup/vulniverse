---
icon: lucide/landmark
---

# Architecture

The Vulniverse editor defines an EditorRepository interface in contracts.ts. This interface specifies the contract that repository adapters must implement to connect the editor to the backend of the application in which it is embedded.

A repository adapter acts as the integration layer between Vulniverse and the host application. It translates generic editor operations, such as loading, creating, updating, validating, or deleting vulnerability records, into calls to the host application's own backend API.

![Architecture diagram](../images/architecture-light.svg#only-light)
![Architecture diagram](../images/architecture-dark.svg#only-dark)

Vulniverse provides a set of built-in panels and actions that can be enabled by the embedding application. In the standalone app, which panels/actions/suggestion-lookup features are enabled is controlled by `config/vulniverse.toml` (see [Configuration](../setup/config.md)) and enforced on both sides: the frontend hides what's disabled, and the backend independently rejects requests to a disabled panel's or feature's routes, so a config change is a real restriction, not just a UI preference. Applications can also extend the editor with custom panels and actions and connect them to host-specific functionality through the repository adapter.

This architecture keeps the editor independent of any specific backend implementation while allowing it to integrate with different vulnerability-management platforms.


## The interfaces

All types live in `frontend/src/editor/contracts.ts`.

`EditorRepository` has four required methods, for loading and saving; everything else is optional and grouped by feature (deleting, templates, CWE/CPE data, CNA publication, record quality, Patch2Vuln), so an adapter implements only what its host supports. Every method and data shape: [The repository](../embedding/repository.md).

An `EditorPanel` is `{ id, label, icon?, component, isVisible? }`: a Vue component shown in the sidebar. An `EditorAction` is `{ id, label, icon?, options?, isVisible?, isEnabled?, run }`: a header button whose `run(context, option?)` does the work.

The standalone app's adapter is `frontend/src/repositories/HttpRepository.ts`, which talks to the Flask API in `backend/src/vulniverse_api/api` under `/api/v1`. The in-browser demo (`/try`) uses `frontend/src/repositories/SandboxRepository.ts` instead, which keeps the record in memory and has no validation.

## Record state

Vulniverse keeps three kinds of state apart. When adding a feature that
changes a record's state, decide which kind it is first.

| Kind | Examples | Handled by |
| --- | --- | --- |
| **Vulniverse's own workflow** | Draft or published (`is_draft` on the record): a draft is visible to its organisation only and may be incomplete; a published record is readable by every user of the instance (by link) and must pass full validation. | The **Publish** and **Revert to draft** buttons (`DEFAULT_LIFECYCLE_TRANSITIONS` in `frontend/src/editor/core/lifecycle.ts`). The backend enforces it in `api/records.py` and `auth/organisations.py`. |
| **State changes of the record format** | CVE/GCVE **Reject**: `cveMetadata.state` becomes `REJECTED`, with a rejected container and a reason. CSAF **Release…/Update…**: a new version with its dates and revision entry. | A profile step: a `LifecycleTransition` in the profile's `lifecycleTransitions` (e.g. `rejectCveTransition` in `profiles/cve-common.ts`), with an optional dialog and an `apply(record, input, now)` that rewrites the document. It sets no `targetIsDraft`, so the record stays a draft or published as it was; with `validate: true` the result must pass full validation even as a draft. |
| **State the author states in the record** | GCVE BCP-05-X-05 (publication status, visibility, maturity, embargo, handling); in CSAF, TLP and the sharing group. | Ordinary form fields. Vulniverse neither writes nor reads them. |

The editor has no separate visibility or maturity control. Vulniverse
can't enforce who sees a record at its target (Vulnerability-Lookup, the
CVE Program), so it doesn't claim to: X-05 in a Vulniverse record states
the *intended* state at the target, filled in by the author. The host
that publishes the record is expected to write the real state there.

Sending a record to the CVE Program or Vulnerability-Lookup is separate
again: the Publication panel (`api/publish.py`), which doesn't change
`is_draft`.

**When is something a profile step?** When the change is more than
setting one field: several fields must change together, values are
generated (dates, revision entries), the structure changes, or the user
must give input. Rejecting a CVE record is one. A value the author
simply picks, like X-05's maturity, stays a form field. The same idea
can be either, depending on the format: CSAF's maturity
(`tracking.status`) needs a version, a revision entry and dates, so it
would be a step there.

An embedding host with its own state (e.g. Vulnerability-Lookup's
private records) changes the buttons with `EditorRepository.lifecycleTransitions`
(see [The repository](../embedding/repository.md#draft-and-publish-buttons));
the profile's steps, such as Reject, are kept.
