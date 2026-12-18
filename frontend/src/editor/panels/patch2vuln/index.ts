import {
  ICONS,
} from "../../icons";

import { markRaw } from "vue";

import type {
  EditorPanel,
} from "../../contracts";

import Patch2VulnPanel from "./Patch2VulnPanel.vue";


export const patch2vulnPanel: EditorPanel = {
  id: "patch2vuln",
  label: "Patch2Vuln",
  icon: ICONS.patch,

  component: markRaw(Patch2VulnPanel),

  isVisible(context) {
    return [
      "cve-5.2.0",
      "gcve-bcp-05-1.7",
      "osv-1.9.2",
      "csaf-2.1",
    ].includes(context.profile);
  },
};
