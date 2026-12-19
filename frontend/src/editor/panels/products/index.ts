import {
  markRaw,
} from "vue";

import type {
  EditorPanel,
} from "../../contracts";

import {
  ICONS,
} from "../../icons";

import ProductsPanel from
  "./ProductsPanel.vue";


export const productsPanel:
  EditorPanel = {
    id: "products",
    label: "Products",
    icon: ICONS.structure,

    component:
      markRaw(
        ProductsPanel,
      ),

    isVisible(context) {
      return context.profile === "csaf-2.1";
    },
  };
