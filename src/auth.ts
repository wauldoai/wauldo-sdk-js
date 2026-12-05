/** Authentication rules for Wauldo-managed client keys. */

export const CLIENT_KEY_PREFIX = 'wld_live_';

export function isManagedClientKey(apiKey?: string): boolean {
  return apiKey?.startsWith(CLIENT_KEY_PREFIX) ?? false;
}

/** Managed client keys are bound to one account and must never send a tenant override. */
export function addLegacyTenantHeader(
  headers: Record<string, string>, apiKey?: string, tenant?: string,
): void {
  if (tenant && !isManagedClientKey(apiKey)) headers['x-rapidapi-user'] = tenant;
}
