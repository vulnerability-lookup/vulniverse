---
icon: lucide/file-cog
---

# Your own record formats

The editor comes with CVE, GCVE and OSV. A host can add record formats of
its own, next to these, with the element's `profiles` property: a format
only your application uses, which Vulniverse itself doesn't need to know.

A host profile gets the editor's form, Tree, Preview, Advanced JSON and
download, the Templates panel, and the editor's change tracking. It's
built from a JSON Schema and a layout file, which you keep in your own
repository, and Vulniverse's generator turns them into one file you pass
to the editor.

!!! warning "Validate on your server"

    The editor only renders the form. It checks the record against the
    schema while the user types, but the browser can't be trusted: your
    repository's `createRecord`/`updateRecord` (and `validateRecord`) have
    to check every record against the schema on your server.

## An example

[`host-profile/`](host-profile/advisory-note.schema.json) holds a complete
example, a small "advisory note" format:

| File | What it is |
| --- | --- |
| [`advisory-note.schema.json`](host-profile/advisory-note.schema.json) | The record format, a JSON Schema. |
| [`advisory-note.layout.json`](host-profile/advisory-note.layout.json) | How the form shows it: tabs, field order, options. |
| [`advisory-note.profile-source.json`](host-profile/advisory-note.profile-source.json) | The profile file: id, label, the two files above, the empty record. |
| [`advisory-note-1.0.profile.json`](host-profile/advisory-note-1.0.profile.json) | Generated from the three above; this is what the editor gets. |

## 1. Write the schema

A JSON Schema of your record, in draft-07 (the editor's validator speaks
draft-07). `title` gives each field its label, `description` its help
text, and `required`, `enum`, `minLength`, `pattern`, `format` and the like
are checked in the form as the user types. `$ref`s to definitions in the
same file (`$defs`, `definitions`) are inlined by the generator; keep the
schema in one file.

## 2. Write the layout

Which fields go on which tab, in which order:

```json
{
  "sections": [
    { "id": "overview", "label": "Overview", "paths": ["id", "title", "severity", "summary"] },
    { "id": "affected", "label": "Affected products", "paths": ["affected"] }
  ],
  "controlOptions": {
    "id": { "readonly": true, "width": "short" },
    "summary": { "multi": true },
    "affected": { "detail": "GENERATED", "elementLabelProp": "product" }
  }
}
```

- `sections`: one tab each, with the fields (dotted `paths`) it shows. A
  field in no section isn't in the form.
- `controlOptions`, per field:

| Option | Effect |
| --- | --- |
| `label` | Replaces the schema's `title` in the form. |
| `readonly` | Shown but not editable, e.g. an ID your application assigns. |
| `width` | `"short"`, `"medium"` or `"full"`; otherwise guessed from the field's type. |
| `multi` | A multi-line text area instead of a single line. |
| `wrap` | A text field that grows with its content. |
| `detail` | `"GENERATED"`: list items open as cards with a form of their own. |
| `elementLabelProp` | Which property of a list item names its card. |
| `showSortButtons` | Up and down buttons on list items. |

The `renderer` option of Vulniverse's own layouts selects CVE- and
GCVE-specific renderers, which host profiles don't get.

## 3. Write the profile file

```json
{
  "id": "advisory-note-1.0",
  "label": "Advisory note",
  "description": "A short internal note about a vulnerability.",
  "schema": "advisory-note.schema.json",
  "layout": "advisory-note.layout.json",
  "emptyRecord": { "title": "", "severity": "medium", "affected": [], "references": [] }
}
```

- `id`: how records of this format are named, in `profile` and in your
  repository's calls. Letters, digits, `.`, `_` and `-`; it can't be a
  built-in profile's id (`cve-5.2.0`, `gcve-bcp-05-1.7`, `osv-1.9.2`). A
  version in the id, as here, lets a changed format live next to the old
  one.
- `label`, `description` (optional): shown to the user.
- `schema`, `layout`: the two files, relative to this one.
- `emptyRecord`: what a new record starts as.
- `gcveExtensions` (optional): `true` for GCVE entries in your records;
  see [GCVE entries](#gcve-entries-optional).

## 4. Generate the profile

With a checkout of Vulniverse, of the version your application embeds:

```bash
python3 scripts/generate_editor_schemas.py \
  --profile-file path/to/advisory-note.profile-source.json \
  --out path/to/generated \
  --strict
```

This writes `path/to/generated/advisory-note-1.0.profile.json`. `--strict`
stops if the layout names a field that isn't in the schema. The script
needs Python 3 and nothing else.

Generate the file again whenever you change the schema, the layout or the
profile file, and **after every upgrade of the editor**: the file has a
`formatVersion`, and an editor that reads another format refuses it with
an error saying so.

A profile you put together without the generator needs
`formatVersion: 1` as well, the format it follows; without one, the
editor refuses it.

## 5. Register it

Load the generated file and pass it to the element, next to its other
properties. Select it with `profile` for a new record; a record your
repository loads names its own profile.

```js
const response = await fetch("/static/advisory-note-1.0.profile.json");
const advisoryNote = await response.json();

editor.profiles = [advisoryNote];
editor.profile = "advisory-note-1.0";
```

`profiles` is an array, so a host can add several formats. Your
repository's methods get the profile's id as their `profile` argument, as
they do for the built-in ones.

### A preview of your own (optional)

Without one, the Preview section and the HTML/PDF download list the
record's fields. To show it your way, add a `preview` component. Like a
[panel](element.md#panels-and-actions), it gets the `EditorContext` as a
single `context` prop, and can be written with the editor's own
`defineComponent` and `h`, without a build step:

```js
import { defineComponent, h } from "./vulniverse-editor.js";

const AdvisoryNotePreview = defineComponent({
  props: { context: Object },
  setup(props) {
    return () => {
      const note = props.context.record;
      return h("article", [
        h("h2", note.title || "Untitled"),
        h("p", [h("strong", "Severity: "), note.severity]),
        h("p", note.summary ?? ""),
      ]);
    };
  },
});

editor.profiles = [{ ...advisoryNote, preview: AdvisoryNotePreview }];
```

### GCVE entries (optional)

Your format can carry [GCVE-BCP-05](https://gcve.eu/bcp/gcve-bcp-05/)
entries (`x_gcve`), with the same editor for them as Vulniverse's GCVE and
OSV records, including the registered BCP-05 extensions. In the schema,
mark where they go with a placeholder, at any depth:

```json
"x_gcve": { "type": "array", "title": "GCVE entries" }
```

Put its path in a section of the layout (e.g. `"meta.x_gcve"`) and set
`"gcveExtensions": true` in the profile file. The generator then fills in
the entry (`vulnId`, `recordType`, `relationships`, `language`) and the
extensions from Vulniverse's copy of BCP-05, and gives the field the GCVE
entries' editor unless your layout picks another `renderer` for it. As
with the rest of the schema, regenerating picks up Vulniverse's updates.

The form takes entries as permissively as for GCVE records: the strict
rules of GCVE-BCP-05 (identifier formats, required fields per record
type) are for your server to check, with the official GCVE schema.

Without a preview of your own, the generic preview lists the entries with
the record's other fields. If you have one, show the entries in it with
the editor's `GcveEntriesPreview`, as GCVE records do: each entry's ID,
record type, relationships and extensions.

```js
import { defineComponent, h, GcveEntriesPreview } from "./vulniverse-editor.js";

const MyPreview = defineComponent({
  props: { context: Object },
  setup(props) {
    return () => h("article", [
      h("h2", props.context.record.title),
      h(GcveEntriesPreview, { record: props.context.record }),
    ]);
  },
});
```

It finds every `x_gcve` list in the record and shows nothing when there
are none.

## What a host profile gets, and doesn't

- **Panels**: the Templates panel works with any profile (it suggests
  field paths from the generated file). CVE Program, Vulnerability-Lookup,
  Record Quality, Patch2Vuln and ML suggestions are for CVE, GCVE and OSV
  records and hide themselves for a host profile.
- **Renderers**: the editor's common ones (text, numbers, choices, dates,
  lists, cards, tabs), and with `gcveExtensions` the GCVE entries' editor.
  Vulniverse's CVE-specific renderers, such as the CVSS calculator or the
  affected-versions editor, aren't available.
- **Schemas**: one schema and one layout, plus GCVE entries if you ask
  for them. Vulniverse's own profiles can also use schema overlays and
  variants; host profiles can't.

## Errors

The editor reports problems with a host profile through its `error` event
and, where no record can be shown, its error screen:

| Problem | What happens |
| --- | --- |
| A profile is malformed, has no or another `formatVersion`, or reuses a built-in id | `error`; the editor offers only its built-in profiles. |
| `profile`, or a record the repository loads, names a profile the editor doesn't know | `error` and the error screen, instead of a form that doesn't fit. |
| The host removes the profile of the open record | The same; unsaved changes are lost. |

When `profiles` then gets the missing profile, the editor tries again and
opens the record.
