# Changelog

All notable changes to Vulniverse. Versions follow
[Semantic Versioning](https://semver.org/): from 1.0.0 on, the editor's
public API (the `<vulniverse-editor>` element, `EditorRepository` and the
exports of the npm package) and the configuration file only change
incompatibly in a new major version.

## [Unreleased]

### Added

- GCVE extensions BCP-05-X-04 (security vulnerability and advisory timeline, draft 1.0) and BCP-05-X-05 (vulnerability handling and advisory publication state, draft 0.2). X-04 is machine-generated, so the editor shows it read-only and doesn't offer it under "Add extension"; it can still be removed. X-05 is edited like the other extensions, and validation checks its rules: publication status against visibility, no active embargo with public visibility, and when a planned release (`nextTransition`) is required or allowed.
- Record formats can bring their own lifecycle steps, shown in the header after Publish / Revert to draft. A step can ask for input in a dialog (`TransitionDialog`), change the document before it is saved (`apply`), and have a message, a colour and an icon (`notice`, `tone`, `icon` on `LifecycleTransition`). The changed document only replaces the editor's one once the save succeeded.
- The GCVE preview shows the BCP-05 extensions in a readable form instead of as a list of fields, showing their content and leaving technical fields to the Tree and Advanced JSON views:
  - X-03 handling events as a timeline, top to bottom in time order (the form keeps the order they were entered in), with the time since the event before, the entities involved, links to the events referred to (flagging one that is later or missing) and the references; below it the regulatory assessments (e.g. EU-CRA) with their notifications, deadlines and late submissions, and the entities with their descriptions and links.
  - X-04 durations as a table (approximate ones with their range), the unavailable ones in one line, and its events on the same timeline.
  - X-05 as a status line (status, visibility, maturity, as of), with embargo, handling, planned change and links to its related X-03 events.
  - X-02 Patch2Vuln provenance in sections (Summary, Scoring, Weaknesses and attack patterns, Provenance): confidence, generator and model, the fix and patch summaries, the CVSS rationale and SSVC decision points, the CWE/CAPEC rationales, each patch analysed (subject, commit, link), the CPE review and the credits. The assumptions to verify are highlighted in a box of their own.
  - X-01 AI annotations: AI level, review status, the field or record annotated, and the models.
- `EditorRepository.lifecycleTransitions` also accepts a function: it gets the default Publish / Revert pair plus the profile's steps and returns the list to show, to remove, reorder or add steps.

### Changed

- The preview reads more like a record and less like its JSON:
  - CVE metrics: SSVC decision points as badges (as in the X-02 view), a CISA KEV entry as "In CISA's Known Exploited Vulnerabilities catalog since …" with a link, other metric types as "key: value" text instead of raw JSON.
  - CVE references show their complete URL, with the reference's name after it; the name used to replace the URL.
  - Colour where a value is a signal, always next to its text: CVSS scores as severity badges (critical red, high light red, medium yellow, low blue), KEV in red, SSVC values that raise priority (exploitation active in red; PoC, automatable, total impact in orange-yellow), version status and CPE matches (affected / vulnerable red, unaffected green), and a rejected record's state in red.
  - CWE and CAPEC IDs aren't repeated when the description starts with them ("CWE-502: Deserialization of Untrusted Data").
  - Version ranges in words: "before 4.1.0", "from 2.0, before 2.15.0" (CVE); "from the first version, fixed in 2.15.0" (OSV).
  - OSV details are rendered as Markdown (sanitized like supporting media), and OSV severities show the CVSS score computed from the vector.
  - The GCVE card is titled "Identifiers and extensions" with where it sits ("in the CNA container") instead of its JSON path, and X-01's card names the extension.
- **Reject** (CVE and GCVE) is now a step of those profiles: it sits after Publish / Revert to draft instead of at the end of the header, with its icon. A host that sets `lifecycleTransitions = []` still gets it; the function form can remove it. A reject the server refuses no longer leaves the editor's record rejected.

## [1.1.0] - 2026-12-07

### Fixed

- The GCVE BCP-05-X-02 (Patch2Vuln provenance) schema follows the extension's current text in the Patch2Vuln repository, which extends the version on gcve.eu without a new version number. Patch2Vuln output no longer fails validation for empty `credits`, `weaknessRationale` or `capecRationale` lists (the spec's own example has them), or for a missing `draft`, which the spec says to omit once the output has been reviewed; `draft` is now `true` or absent, as the spec requires, and in the form "Not set" removes it (a true-only field no longer offers "False"). The new optional members `patches` (with `retrievedAt`) and `cpeReview` are checked and editable in the form.

### Upgrading from 1.0.0

- **Servers:** back up the database and run the migrations (`flask --app vulniverse_api db upgrade`) for the Patch2Vuln batches.
- **Hosts implementing `scoreRecordQuality`:** the Record Quality panel no longer calls it and scores the record itself, with Vulnerability-Lookup's assigner-scorecard methodology v1. Nothing breaks: the method still type-checks and can be removed, together with the endpoint behind it, whenever convenient. If your method used its own rules or weights, the panel now shows a different score; leave `recordQualityPanel` out and add your own panel with your scorer instead.

### Added

- The editor shows its version at the bottom of the sidebar, linking to its release notes, also when embedded. The npm package exports it as `version`.
- Patch2Vuln batches in the standalone app: analyse up to 50 vulnerabilities at once, each from one commit or several related ones, with the panel's optional context (vendor, product, versions, instructions) for the whole batch, then review each generated record in the editor and save it, or dismiss it. A batch belongs to the organisation. Needs the database migration (`flask --app vulniverse_api db upgrade`).
- **ML suggestions** panel: severity and MITRE ATT&CK technique suggestions for the record's English description from an [ML-Gateway](https://github.com/vulnerability-lookup/ML-Gateway). The severity is shown as a hint only; the techniques the user ticks are added to `containers.cna.taxonomyMappings`. In the standalone app, set `[panels.ml-gateway]` with the gateway's `api_url` (off by default); the backend calls the gateway, never the browser. Embedding hosts implement `classifySeverity` and `classifyAttackTechniques` and add `mlGatewayPanel`.
- CVE and GCVE records name the editor that saved them: `containers.cna.x_generator` is set to `{"engine": "Vulniverse v<version>"}` when a new or changed record is saved, also when embedded, replacing any earlier value. OSV records are left as they are.
- `initialRecord` on `<vulniverse-editor>`: in create mode, the editor starts from a given record instead of an empty one, for example a draft generated by Patch2Vuln. It's saved as a new record only when the user saves.
- **Record formats of a host's own**: an embedding host can add formats next to CVE, GCVE and OSV with the element's new `profiles` property, each with an optional preview component. `scripts/generate_editor_schemas.py --profile-file <file> --out <dir>` builds one from the host's JSON Schema, layout and profile file; with `gcveExtensions`, the host's format can carry GCVE-BCP-05 entries (`x_gcve`) with the same editor as GCVE records, and the package's `GcveEntriesPreview` shows them in the host's own preview. The built-in panels that only fit CVE, GCVE or OSV hide themselves for these, and an unknown profile is reported through the `error` event instead of failing. See [Your own record formats](docs/docs/embedding/profiles.md).
- GCVE validation warns about records that break GCVE-BCP-05 1.8's identifier rules: more than one advisory entry, an entry whose `vulnId` differs from the advisory's, or several entries without an advisory.
- The Patch2Vuln panel shows when a job was submitted, in the browser's time zone, and how long it has been running, updated every second; once the job ends, the final duration. Embedding hosts can pass Patch2Vuln's timestamps as `createdAt` and `finishedAt` on `Patch2VulnJob` and on job events (both optional ISO 8601 strings); without them, the line is not shown.

### Changed

- The Patch2Vuln panel checks the commit URLs as you type: it names the lines that aren't GitHub commit URLs and counts the patches against the limit of 5, instead of failing after **Analyze patches**.
- Record Quality scores the record in the browser, updating with every edit, so it works in every host without a repository method. The scores are the same as before. The Recalculate button is gone.
- A GCVE record without an advisory entry takes its identifier from its only entry, as GCVE-BCP-05 1.8 allows for standalone `update` and other non-advisory records. Before, such a record had no identifier.

### Deprecated

- `scoreRecordQuality` in the repository interface: no longer called, removed in 2.0.

### Removed

- The backend's `/api/v1/record-quality` endpoint; the panel no longer uses it.
- The `deprecation` record type, which GCVE-BCP-05 1.9 no longer lists, is no longer suggested and no longer requires relationships.

### Fixed

- A local deployment whose backend couldn't load the session, for example with a database that hadn't been migrated, showed the landing page with Log in and Register, as if it were a multi-user one. It now says that the server isn't responding properly, with the error and a Try again button. The frontend learns the mode from the new `GET /api/v1/auth/mode`, which needs no login and no database.
- The repository gets a plain copy of the record to validate or save, not the editor's live state. A host that copied it with `structuredClone`, sent it with `postMessage` or stored it in IndexedDB failed with "Proxy object could not be cloned".
- Setting `profile` after the editor started now opens the new record in that profile; before, it stayed in the profile the editor started with. Records already saved keep their own profile.
- The HTML and PDF downloads work for a record edited in the form; they failed with "could not be cloned".

## [1.0.0] - 2026-11-24

The first stable release, after 0.1.0-alpha.2.

### Upgrading from 0.1.0-alpha.2

1. **Back up the database** before upgrading.
2. **Run the migrations**: `flask --app vulniverse_api db upgrade`
   (with Docker: `docker compose exec backend flask --app vulniverse_api db upgrade`).
   They add organisations, invitations, two-factor authentication and
   session tokens, address records by an internal ID, uppercase the
   `cve`/`gcve` prefix of stored IDs (as Vulnerability-Lookup returned
   them lowercased) and make record IDs unique regardless of case.
3. **If the migrations stop** at `e7a3c1d5b9f2`, two records have IDs that
   differ only in case. Find them, then rename or delete one of each pair
   and run the migrations again:
   ```sql
   SELECT lower(identifier), count(*) FROM vulnerability_record
   GROUP BY lower(identifier) HAVING count(*) > 1;
   ```
4. **Update `config/vulniverse.toml`** if you have one:
    - The download action is now `"download"` (it offers JSON, an HTML
      page and PDF); rename `"download-json"` under `[actions]`.
    - New, optional: `"tutorial"` under `[actions]`; `registration` and
      `two_factor` under `[server]` for multi-user mode.
    - Publishing to Vulnerability-Lookup or the CVE Program now needs the
      servers listed by the operator under `[[panels.vl.instances]]` /
      `[[panels.cve-program.instances]]`; users pick one of them for their
      CNA credentials.
5. **PostgreSQL users**: `DATABASE_URL` must start with
   `postgresql+psycopg://` (the old `.env.example` showed `postgresql://`,
   which doesn't work).

### Added

- **Multi-user mode** is ready for production: accounts, organisations
  with roles, invitation links, open/invite-only/closed registration, and
  optional two-factor authentication (authenticator app) for every
  account. Admins can deactivate accounts and reset passwords or 2FA;
  `create-admin` and `reset-two-factor` CLI commands. Instance admins see
  every organisation's records, with a filter by organisation.
- **OSV 1.9.2** records, alongside CVE 5.2.0 and GCVE BCP-05 1.7, including
  the CVSS calculator and GCVE extensions.
- **Change tracking**: edited fields are marked in the form, closed cards
  say how many fields changed, new entries say "New", removed entries stay
  visible with a Restore button, and a list in the header shows every
  unsaved change with its old and new value, to show or undo one by one.
  Advanced JSON has a line-by-line comparison with the last save.
- **Versions editor** for affected products: single version or range,
  `<` / `≤` upper bounds, status changes within a range, and version-type
  suggestions.
- **Record tree** with search, zoom, missing required fields, and jumping
  to any field in the form.
- **Vulnerability-Lookup / CNA publication**: a timeline of the record's
  state, pulling records and reservations from upstream, a field-by-field
  comparison with the published version, and taking over upstream values.
- **Patch2Vuln**: additional instructions for the analysis, vendor and
  product filled in from the commit URL's owner and repository, and a
  notification when an analysis finishes while the panel is closed.
- **Templates**: export and import single templates as files.
- **Actions**: download as JSON, HTML page or PDF; a guided tutorial.
- Dark mode, a collapsible sidebar, "Expand all" / "Collapse all" and entry
  counts on card lists, and a better layout on small screens.
- Backend validation of CVSS vectors and scores.
- **npm package** of the editor, with TypeScript declarations.
- **For embedders:** the bundle exports `EditorRepositoryError`, so a
  repository can tell the publishing panels about missing CNA credentials
  or a concurrent save, and the editor waits for a `repository` set after
  the element is in the page (as frameworks do) instead of failing.
- Documentation with quick starts for a single user, a team server and
  embedding, published with the demo on GitHub Pages.

### Changed

- Records are addressed by an internal ID, separate from their CVE/GCVE/OSV
  ID; CVE and GCVE IDs are stored with an uppercase prefix.
- GCVE records are validated without the CVE-only required fields that
  the GCVE standard doesn't need.
- The publish action saves the record first and refuses to publish a
  record whose ID doesn't match the reserved one.
- Reloading a saved record that was created in the same session reloads
  it instead of showing an empty record.
- The editor opens a single card on load and keeps several closed.

### Fixed

- Saving and publishing after a concurrent edit no longer overwrites the
  other edit silently.
- Sessions end on password or 2FA reset and on deactivation.
- A Patch2Vuln job started before a new record's first save is no longer
  lost.
- Saving works with a repository that returns the record it was given
  (it failed with a `structuredClone` error).
- When the backend doesn't answer, logging in and saving say so ("is the
  backend running?") instead of showing a `JSON.parse` error, and work
  again once it's back, without reloading the page.
- The Docker setup can read `config/` on systems with SELinux, such as
  Fedora and RHEL.
- Read-only fields look disabled; the record tree jumps to GCVE
  extensions correctly.

## [0.1.0-alpha.4]

A preview of 1.0 for testing, with everything listed under
1.0.0 at the time of its release:

```bash
npm install @nmd03/vulniverse@alpha
```

Upgrading from 0.1.0-alpha.2 works as described under
[Upgrading from 0.1.0-alpha.2](#upgrading-from-010-alpha2).

## [0.1.0-alpha.3]

The first release of the editor on npm. Saving fails with a repository
that returns the record it was given; use 0.1.0-alpha.4.

## [0.1.0-alpha.2] - 2026-11-06

## [0.1.0-alpha.1]

[Unreleased]: https://github.com/vulnerability-lookup/vulniverse/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/vulnerability-lookup/vulniverse/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/vulnerability-lookup/vulniverse/compare/v0.1.0-alpha.2...v1.0.0
[0.1.0-alpha.4]: https://github.com/vulnerability-lookup/vulniverse/compare/v0.1.0-alpha.2...v0.1.0-alpha.4
[0.1.0-alpha.2]: https://github.com/vulnerability-lookup/vulniverse/compare/v0.1.0-alpha.1...v0.1.0-alpha.2
[0.1.0-alpha.1]: https://github.com/vulnerability-lookup/vulniverse/releases/tag/v0.1.0-alpha.1
