/**
 * DSH Connect 商汤小浣熊 — plugin entry.
 *
 * Host orchestration (QR login, account vault, credits, catalog/settings routes)
 * lives in lib/host.js; the in-process LLM request framework lives in
 * lib/request-adapter.js and the pure modules under lib/.
 */

export { name, inject, Config, apply } from './lib/host.js'
export { RACCOON_PROVIDER, RACCOON_PROVIDER_NAME } from './lib/request-adapter.js'
export { RACCOON_AUTH_FILE_ENV, readRaccoonCredentials, resolveRaccoonAuthFile, defaultRaccoonAuthFile } from './lib/auth.js'
export { RACCOON_API_BASE, RACCOON_CATALOG_ENDPOINT, fetchRaccoonCatalog } from './lib/gateway.js'
export { toPiModel, toPiCatalogModel } from './lib/model.js'
export { RESTRICTION_COOLDOWN_MS, isAccountRestrictionText, createAccountRestrictionGuard } from './lib/restrictions.js'
export { adaptRaccoonPayload } from './lib/transport.js'
export { RACCOON_CREDENTIAL_KEY } from './lib/account-store.js'
export { RACCOON_DATA_DIR_NAME, RACCOON_DATA_DIR_ENV, raccoonStateDir } from './lib/paths.js'
