/** Compact collection presentation. Route availability is controlled separately below. */
export const CORE_COLLECTION_MODE = true;

export type AppCapabilities = Readonly<{
  commerce: boolean;
  community: boolean;
  collectorScanning: boolean;
  cardValuation: boolean;
  corocoroCollections: boolean;
}>;

/**
 * Release readiness, not account authorization or an environment override.
 * The collector test revision exposes the reviewed camera/OCR path. Dedicated
 * valuation routes remain held. A reviewed single-scan price check belongs to
 * collectorScanning; neither requires the legacy commerce surface.
 */
export const APP_CAPABILITIES: AppCapabilities = Object.freeze({
  commerce: false,
  community: false,
  collectorScanning: true,
  cardValuation: false,
  corocoroCollections: true,
});

/** Detail, editing and account-support screens needed by the three enabled areas. */
export const CORE_STACK_ROUTES: readonly string[] = [
  "index",
  "(tabs)",
  "search",
  "card/[id]",
  "set/[id]",
  "pokemon/[id]",
  "binder/new",
  "binder/[id]",
  "binder/add-cards",
  "binder/index",
  "binder-legacy",
  "collection",
  "collection/add-card",
  "(auth)/login",
  "(auth)/callback",
  "(auth)/reset-password",
  "callback",
  "reset-password",
  "auth/callback",
  "auth/reset-password",
  "profile/setup",
  "settings",
  "help",
  "legal",
  "about",
  "--/index"
];

export const CORE_TAB_ROUTES: readonly string[] = ['index', 'search', 'binder', 'explore', 'pokedex'];
export const CORE_SEARCH_CATEGORIES: readonly string[] = ['all', 'cards', 'sets'];

export function isCoreStackRoute(name: string): boolean {
  return CORE_STACK_ROUTES.includes(name);
}

const CAPABILITY_STACK_ROUTES: Readonly<Record<keyof AppCapabilities, readonly string[]>> = {
  collectorScanning: [
    'scan', 'scan/index', 'scan/camera', 'scan/card-camera', 'scan/result',
    'scan/binder-page-result', 'camera',
  ],
  cardValuation: ['prices/index', 'value-history'],
  corocoroCollections: ['corocoro'],
  commerce: [
    'product/[id]', 'offer/new', 'offer/index', 'offer/[id]', 'offer/review',
    'offers', 'orders', 'watchlist', 'listing/new', 'listing/[id]',
    'listing/index', 'listing/camera', 'seller/index', 'seller/onboarding',
    'seller/orders', 'price-builder/index', 'trade/index', 'trade/[userId]',
    '(tabs)/trade', 'marketplace', 'market-place', 'list', 'coin-shop',
  ],
  community: [
    'community/profile/[userId]', 'community/index', 'user/[id]',
    'notifications', 'friends/index', 'achievements',
  ],
};

/** Unknown, diagnostic and owner-only routes stay outside the collector release. */
export function isStackRouteEnabled(name: string, capabilities: AppCapabilities = APP_CAPABILITIES): boolean {
  if (isCoreStackRoute(name)) return true;
  return (Object.keys(CAPABILITY_STACK_ROUTES) as (keyof AppCapabilities)[])
    .some((capability) => capabilities[capability] && CAPABILITY_STACK_ROUTES[capability].includes(name));
}

export function isTabRouteEnabled(name: string, capabilities: AppCapabilities = APP_CAPABILITIES): boolean {
  if (CORE_TAB_ROUTES.includes(name)) return true;
  if (name === 'scan-hub') return capabilities.collectorScanning;
  if (['market', 'inventory', 'trade'].includes(name)) return capabilities.commerce;
  if (['community/index', 'profile'].includes(name)) return capabilities.community;
  return false;
}

export function isCollectorTabEnabled(key: string, capabilities: AppCapabilities = APP_CAPABILITIES): boolean {
  if (['collection', 'search'].includes(key)) return true;
  if (key === 'scan') return capabilities.collectorScanning;
  if (key === 'market') return capabilities.commerce;
  return false;
}
