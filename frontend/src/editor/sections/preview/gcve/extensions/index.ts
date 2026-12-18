import type { Component } from "vue";

import AggregatedTimelinePreview from "./AggregatedTimelinePreview.vue";
import AiAnnotationsPreview from "./AiAnnotationsPreview.vue";
import HandlingTimelinePreview from "./HandlingTimelinePreview.vue";
import PatchArtifactsPreview from "./PatchArtifactsPreview.vue";
import Patch2VulnPreview from "./Patch2VulnPreview.vue";
import PublicationStatePreview from "./PublicationStatePreview.vue";

/*
 * Extensions with a preview of their own. Each gets the extension's
 * value, its x_gcve entry and an anchor prefix unique to that entry.
 * A view shows the content an author or tool states, readably, and
 * leaves out technical fields (hashes, raw values, IDs) and members it
 * doesn't know: the Tree and Advanced JSON views show every field.
 */
export const EXTENSION_PREVIEWS: Record<string, Component> = {
  "bcp-05-x-01": AiAnnotationsPreview,
  "bcp-05-x-02": Patch2VulnPreview,
  "bcp-05-x-03": HandlingTimelinePreview,
  "bcp-05-x-04": AggregatedTimelinePreview,
  "bcp-05-x-05": PublicationStatePreview,
  "bcp-05-x-06": PatchArtifactsPreview,
};
