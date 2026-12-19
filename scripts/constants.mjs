export const MODULE_ID = "bob-research-manager";
export const BOB_MODULE_ID = "pf2e-bastion-of-blasphemies";
export const BOB_MANAGER_ID = "bastion-campaign-manager";

export const SETTING_KEYS = Object.freeze({
  state: "state",
  overrides: "overrides"
});

export const TEMPLATE_PATHS = Object.freeze({
  panel: `modules/${MODULE_ID}/templates/research-panel.hbs`,
  settings: `modules/${MODULE_ID}/templates/settings.hbs`,
  historyReview: `modules/${MODULE_ID}/templates/history-review.hbs`
});

export const DEFAULT_SETTINGS_STATE = Object.freeze({
  version: 1,
  migrated: false,
  topics: {}
});

export const DEFAULT_OVERRIDES = Object.freeze({
  version: 1,
  topics: {}
});
