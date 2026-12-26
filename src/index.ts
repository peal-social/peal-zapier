import zapier, { defineApp } from "zapier-platform-core";

import { APP_VERSION } from "./version.js";

export default defineApp({
  version: APP_VERSION,
  platformVersion: zapier.version,

  flags: {
    cleanInputData: false,
  },

  triggers: {},
  searches: {},
  creates: {},
  searchOrCreates: {},
});
