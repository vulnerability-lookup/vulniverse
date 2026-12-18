import {
  createAjv,
} from "@jsonforms/core";


export const editorAjv =
  createAjv();


editorAjv.addFormat(
  "long-text",
  {
    type: "string",
    validate: () => true,
  },
);


// BCP-05-X-06 patchSha256: the editor offers to compute it from a file.
editorAjv.addFormat(
  "patch-file-sha256",
  {
    type: "string",
    validate: () => true,
  },
);
