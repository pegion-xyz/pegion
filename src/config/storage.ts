/* Browser storage names. Neutral on purpose, so a rename never orphans credits people already hold. */
const PREFIX = "cr1";
export const storageKey = (...parts: string[]) => [PREFIX, ...parts].join(".");
export const VAULT_DB = "cr1-vault";
