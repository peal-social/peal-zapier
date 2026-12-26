import zapier, { defineApp } from "zapier-platform-core";

import authentication from "./authentication.js";
import {
  handlePealErrorResponse,
  includeBearerToken,
  includeDefaultHeaders,
} from "./lib/middleware.js";
import { APP_VERSION } from "./version.js";

export default defineApp({
  version: APP_VERSION,
  platformVersion: zapier.version,

  authentication,

  beforeRequest: [includeBearerToken, includeDefaultHeaders],
  afterResponse: [handlePealErrorResponse],

  flags: {
    cleanInputData: false,
    throwForThrottlingEarly: false,
  },

  triggers: {},
  searches: {},
  creates: {},
  searchOrCreates: {},
});
