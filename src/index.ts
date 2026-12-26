import zapier, { defineApp } from "zapier-platform-core";

import authentication from "./authentication.js";
import cancelPost from "./creates/cancelPost.js";
import createConnectSession from "./creates/createConnectSession.js";
import createPost from "./creates/createPost.js";
import createProfile from "./creates/createProfile.js";
import createReviewBatch from "./creates/createReviewBatch.js";
import proposeAdChange from "./creates/proposeAdChange.js";
import schedulePost from "./creates/schedulePost.js";
import submitPostForReview from "./creates/submitPostForReview.js";
import updatePost from "./creates/updatePost.js";
import uploadMedia from "./creates/uploadMedia.js";
import {
  handlePealErrorResponse,
  includeBearerToken,
  includeDefaultHeaders,
} from "./lib/middleware.js";
import findAdChangeSheet from "./searches/findAdChangeSheet.js";
import findPost from "./searches/findPost.js";
import findProfile from "./searches/findProfile.js";
import findSocialAccount from "./searches/findSocialAccount.js";
import adProposalStatusChanged from "./triggers/adProposalStatusChanged.js";
import listAdAccounts from "./triggers/hidden/listAdAccounts.js";
import listPosts from "./triggers/hidden/listPosts.js";
import listProfiles from "./triggers/hidden/listProfiles.js";
import listReviewBatches from "./triggers/hidden/listReviewBatches.js";
import listSocialAccounts from "./triggers/hidden/listSocialAccounts.js";
import newAnalyticsSnapshot from "./triggers/newAnalyticsSnapshot.js";
import newPost from "./triggers/newPost.js";
import postStatusChanged from "./triggers/postStatusChanged.js";
import reviewBatchUpdated from "./triggers/reviewBatchUpdated.js";
import socialAccountStatusChanged from "./triggers/socialAccountStatusChanged.js";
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

  triggers: {
    [newPost.key]: newPost,
    [postStatusChanged.key]: postStatusChanged,
    [reviewBatchUpdated.key]: reviewBatchUpdated,
    [socialAccountStatusChanged.key]: socialAccountStatusChanged,
    [adProposalStatusChanged.key]: adProposalStatusChanged,
    [newAnalyticsSnapshot.key]: newAnalyticsSnapshot,
    [listSocialAccounts.key]: listSocialAccounts,
    [listProfiles.key]: listProfiles,
    [listPosts.key]: listPosts,
    [listReviewBatches.key]: listReviewBatches,
    [listAdAccounts.key]: listAdAccounts,
  },
  searches: {
    [findPost.key]: findPost,
    [findProfile.key]: findProfile,
    [findSocialAccount.key]: findSocialAccount,
    [findAdChangeSheet.key]: findAdChangeSheet,
  },
  creates: {
    [createPost.key]: createPost,
    [updatePost.key]: updatePost,
    [schedulePost.key]: schedulePost,
    [submitPostForReview.key]: submitPostForReview,
    [cancelPost.key]: cancelPost,
    [uploadMedia.key]: uploadMedia,
    [createReviewBatch.key]: createReviewBatch,
    [createProfile.key]: createProfile,
    [createConnectSession.key]: createConnectSession,
    [proposeAdChange.key]: proposeAdChange,
  },
  searchOrCreates: {
    [findPost.key]: {
      key: findPost.key,
      display: {
        label: "Find or Create Post",
        description: "Finds a post or creates a new post draft if none is found.",
      },
      search: findPost.key,
      create: createPost.key,
    },
    [findProfile.key]: {
      key: findProfile.key,
      display: {
        label: "Find or Create Profile",
        description:
          "Finds a customer profile or creates one if it does not exist.",
      },
      search: findProfile.key,
      create: createProfile.key,
    },
  },
});
