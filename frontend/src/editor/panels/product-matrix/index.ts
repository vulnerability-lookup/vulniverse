import {
  markRaw,
} from "vue";

import {
  ICONS,
} from "../../icons";

import type {
  EditorPanel,
} from "../../contracts";

import ProductMatrixPanel from
  "./ProductMatrixPanel.vue";


export const productMatrixPanel:
  EditorPanel = {
    id: "product-matrix",
    label: "Product matrix",
    icon: ICONS.matrix,

    component:
      markRaw(
        ProductMatrixPanel,
      ),

    isVisible(context) {
      return context.profile === "csaf-2.1";
    },
  };
