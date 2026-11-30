import { StackrLoadingIndicator as ActivityIndicator } from '../../components/StackrLoadingIndicator';
import { getSimplifiedChineseSetLogoSourceForSet } from '../../lib/simplifiedChineseSetLogos';
import { StackrBrowseToolbar, StackrBrowseFilterSheet, StackrBrowseFilterGroup } from '../../components/StackrBrowseControls';
import { STACKR_ICON_OUTLINE, StackrNavigationIcon } from '../../components/StackrNavigationIcon';
import { groupDiscoverSets as groupSetsBySeries, isDiscoverDateGroup } from '../../lib/discoverSetGroups';
import {
  isFuturePokemonSetRelease,
  normalizeDiscoverSetSearch as normalizeSetSearchText,
  selectUpcomingPokemonSets,
  upcomingPokemonSetStatus,
  type UpcomingPokemonSet,
} from '../../lib/upcomingPokemonSets';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  View,
  TouchableOpacity,
  FlatList,
  Image,
  RefreshControl,
} from 'react-native';
import { Text } from '../../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { fetchAllSets, getPokemonSetLogoUrl, getPokemonSetVisualUrl, normalizePokemonCardLanguage, type PokemonSet } from '../../lib/pokemonTcg';
import { getLocalSetArtworkSourceForSet } from '../../lib/localSetArtwork';
import { StackrBackdrop } from '../../components/StackrBackdrop';
import { StackrPageTitle } from '../../components/StackrScreen';
import { supabase } from '../../lib/supabase';
import { stackrTabContentPadding } from '../../lib/stackrSizing';
import { useTheme } from '../../components/theme-context';
import { DEFAULT_EXPANDED_ENGLISH_SERIES } from '../../lib/pokemonSetSeries';
import { APP_CAPABILITIES } from '../../lib/appCapabilities';
import {
  getPokemonLanguageDescriptor,
  POKEMON_CATALOGUE_LANGUAGE_OPTIONS,
  PokemonLanguageFlagIcon,
  type PokemonCatalogueLanguageCode,
} from '../../components/PokemonLanguageBadge';
import {
  getEnglishSetDisplaySupplement,
  getEnglishSupplementalName,
  getPreferredSetDisplayName,
} from '../../lib/pokemonDisplayNames';

// ===============================
// CONSTANTS
// ===============================

const cardShadow = {
  shadowColor: '#000',
  shadowOpacity: 0.05,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 4 },
  elevation: 3,
};

// ===============================
// HELPERS
// ===============================

type DiscoverSetLanguage = PokemonCatalogueLanguageCode;
type DiscoverLanguageFilter = 'all' | DiscoverSetLanguage;

const LANGUAGE_FILTERS: readonly { key: DiscoverLanguageFilter; label: string; language?: DiscoverSetLanguage }[] = [
  { key: 'all', label: 'All' },
  ...POKEMON_CATALOGUE_LANGUAGE_OPTIONS.map(({ key, label }) => ({ key, label, language: key })),
];

function getSeriesKey(language: DiscoverSetLanguage, series: string) {
  return `${language}:${series}`;
}

function getLanguageHeaderCopy(language: Exclude<DiscoverSetLanguage, 'en'>) {
  if (language === 'zh-cn') {
    return {
      title: 'Simplified Chinese Sets',
      subtitle: 'Expand for official Simplified Chinese binders',
      seriesPrefix: 'Simplified Chinese',
    };
  }

  if (language === 'zh-tw') {
    return {
      title: 'Traditional Chinese Sets',
      subtitle: 'Expand for official Traditional Chinese binders',
      seriesPrefix: 'Traditional Chinese',
    };
  }

  if (language === 'ko') return { title: 'Korean Sets', subtitle: 'Expand for official Korean binders', seriesPrefix: 'Korean' };

  return {
    title: 'Japanese Sets',
    subtitle: 'Expand for official Japanese binders',
    seriesPrefix: 'Japan',
  };
}

function getEditDistanceWithin(left: string, right: string, maxDistance: number) {
  if (Math.abs(left.length - right.length) > maxDistance) return maxDistance + 1;
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  const current = Array(right.length + 1).fill(0);

  for (let i = 1; i <= left.length; i += 1) {
    current[0] = i;
    let rowMin = current[0];
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      rowMin = Math.min(rowMin, current[j]);
    }
    if (rowMin > maxDistance) return maxDistance + 1;
    for (let j = 0; j <= right.length; j += 1) previous[j] = current[j];
  }

  return previous[right.length];
}

function getSetSearchText(set: PokemonSet) {
  return normalizeSetSearchText([
    set.name,
    set.localName,
    set.englishDisplayName,
    set.series,
    set.id,
    set.externalIds?.setCode,
    set.externalIds?.tcgdex,
    set.externalIds?.pokedata,
  ].filter(Boolean).join(' '));
}

function matchesSetSearch(set: PokemonSet, query: string) {
  if (!query) return true;
  const search = normalizeSetSearchText(query);
  const haystack = getSetSearchText(set);
  if (haystack.includes(search)) return true;

  const haystackTokens = haystack.split(' ').filter(Boolean);
  return search.split(' ').filter(Boolean).every((token) => (
    haystackTokens.some((candidate) => (
      candidate.includes(token)
      || token.includes(candidate)
      || (token.length >= 5 && getEditDistanceWithin(token, candidate, 2) <= 2)
    ))
  ));
}

type ExistingBinderSummary = {
  id: string;
  name: string | null;
  sourceSetId: string;
  language: string;
};

function normaliseSetKey(setId?: string | null, language?: string | null) {
  return `${normalizePokemonCardLanguage(language)}:${String(setId ?? '').trim().toLowerCase()}`;
}

function mergeSetAssets(facts: PokemonSet[], enriched: PokemonSet[]) {
  const byIdentity = new Map(enriched.map((set) => [normaliseSetKey(set.id, set.language), set]));
  return facts.map((set) => {
    const assetSet = byIdentity.get(normaliseSetKey(set.id, set.language));
    if (!assetSet) return set;
    return {
      ...set,
      images: {
        ...set.images,
        logo: assetSet.images?.logo ?? set.images?.logo,
        symbol: assetSet.images?.symbol ?? set.images?.symbol,
        cover: assetSet.images?.cover ?? set.images?.cover,
        artwork: assetSet.images?.artwork ?? set.images?.artwork,
      },
    };
  });
}

async function fetchExistingSetBinders() {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return {};

  const { data, error } = await supabase
    .from('binders')
    .select('id, name, source_set_id, language')
    .eq('user_id', user.id)
    .not('source_set_id', 'is', null);

  if (error) {
    console.log('Failed to load existing set binders', error.message);
    return {};
  }

  return (data ?? []).reduce<Record<string, ExistingBinderSummary>>((map, binder: any) => {
    const key = normaliseSetKey(binder.source_set_id, binder.language);
    if (!key || map[key]) return map;
    map[key] = {
      id: binder.id,
      name: binder.name ?? null,
      sourceSetId: binder.source_set_id,
      language: normalizePokemonCardLanguage(binder.language),
    };
    return map;
  }, {});
}

// ===============================
// SET CARD COMPONENT
// ===============================

function SetCard({
  item,
  existingBinder,
}: {
  item: PokemonSet;
  existingBinder?: ExistingBinderSummary;
}) {
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);
  const { theme } = useTheme();
  const raw = (item as any).raw_data ?? {};
  const setIdentityInput = {
    id: item.id,
    sourceId: item.externalIds?.tcgdex ?? raw.source_id ?? raw.provider_id ?? null,
    setCode: item.externalIds?.setCode ?? raw.set_code ?? item.id,
    language: item.language ?? raw.language ?? null,
    region: item.region ?? raw.region ?? null,
    localName: item.localName ?? raw.local_name ?? raw.localName ?? item.name ?? null,
    englishDisplayName: item.englishDisplayName ?? raw.english_display_name ?? raw.englishDisplayName ?? null,
    canonicalName: item.name,
    fallbackName: item.id,
    raw,
  };
  const displayName = getPreferredSetDisplayName(setIdentityInput);
  const rawEnglishSupplement = getEnglishSetDisplaySupplement(setIdentityInput);
  const englishValue = getEnglishSupplementalName(displayName, rawEnglishSupplement?.value);
  const englishSupplement = rawEnglishSupplement && englishValue
    ? { ...rawEnglishSupplement, value: englishValue }
    : null;
  const logoSource = getLocalSetArtworkSourceForSet({
    id: item.id,
    language: item.language,
    setCode: item.externalIds?.setCode,
    sourceId: item.externalIds?.tcgdex ?? item.externalIds?.pokedata,
    name: item.name,
    localName: item.localName,
    englishDisplayName: item.englishDisplayName,
    externalIds: item.externalIds,
  }) ?? getSimplifiedChineseSetLogoSourceForSet({
    id: item.id, language: item.language, setCode: item.externalIds?.setCode, externalIds: item.externalIds,
  });
  const logoUrl = logoSource ? null : (getPokemonSetVisualUrl(item) ?? getPokemonSetLogoUrl(item.id, item.language));
  const logoFailed = failedLogoUrl === logoUrl;
  // Owner-supplied Chinese logos: keep set codes as live text.
  const chineseSetDisplayCode = normalizePokemonCardLanguage(item.language) === 'zh-cn'
    ? String(item.externalIds?.setCode ?? raw.set_code ?? '').trim().toUpperCase()
    : '';
  const hasExistingBinder = Boolean(existingBinder);

  return (
    <TouchableOpacity
      onPress={() => router.push({ pathname: '/set/[id]', params: { id: item.id, language: item.language ?? 'en' } })}
      accessibilityRole="button"
      accessibilityLabel={`Open set ${displayName}`}
      style={{
        backgroundColor: theme.colors.card,
        borderRadius: 16,
        padding: 14,
        marginBottom: 10,
        borderWidth: 1,
        borderColor: theme.colors.border,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        ...cardShadow,
      }}
      activeOpacity={0.8}
    >
      {/* Set logo */}
      <View style={{
        width: 88,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'transparent',
        borderRadius: 0,
      }}>
        {logoSource ? (
          <Image
            source={logoSource}
            style={{ width: 84, height: 40 }}
            resizeMode="contain"
          />
        ) : logoUrl && !logoFailed ? (
          <Image
            key={logoUrl}
            source={{ uri: logoUrl }}
            style={{ width: 84, height: 40 }}
            resizeMode="contain"
            onError={() => setFailedLogoUrl(logoUrl)}
          />
        ) : (
          <Ionicons name="albums-outline" size={24} color={theme.colors.textSoft} />
        )}
      </View>

      {/* Set info */}
      <View style={{ flex: 1 }}>
        <Text style={{ color: theme.colors.text, fontWeight: '900', fontSize: 15 }} numberOfLines={1}>
          {displayName}
        </Text>
        {englishSupplement ? (
          <Text style={{ color: theme.colors.textSoft, fontSize: 11, fontWeight: '700', marginTop: 2 }} numberOfLines={1}>
            {englishSupplement.label} {englishSupplement.value}
          </Text>
        ) : null}
        <Text style={{ color: theme.colors.textSoft, fontSize: 12, marginTop: 3 }}>
          {chineseSetDisplayCode ? chineseSetDisplayCode + ' · ' : ''}{getPokemonLanguageDescriptor(item.language)?.label ?? item.language ?? 'English'} · {item.total} cards · {item.releaseDate ?? ''}
        </Text>
        {isFuturePokemonSetRelease(item.releaseDate) ? (
          <Text style={{ color: theme.colors.primary, fontWeight: '800', fontSize: 12, marginTop: 5 }}>Coming soon</Text>
        ) : null}
      </View>

      {/* CTA */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {hasExistingBinder ? (
          <View
            accessibilityRole="text"
            accessibilityLabel={`${item.name} already has a binder in your vault`}
            style={{
              backgroundColor: '#F3F0FF',
              borderRadius: 8,
              paddingHorizontal: 8,
              paddingVertical: 5,
              borderWidth: 1,
              borderColor: '#DED5FF',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <Ionicons name="checkmark-circle" size={13} color={theme.colors.primary} />
            <Text style={{ color: theme.colors.primary, fontSize: 11, fontWeight: '900' }}>
              In Vault
            </Text>
          </View>
        ) : (
          <TouchableOpacity
            onPress={(e) => {
              e.stopPropagation();
              router.push({
                pathname: '/binder/new',
                params: { sourceSetId: item.id, type: 'official', language: item.language ?? 'en' },
              });
            }}
            accessibilityRole="button"
            accessibilityLabel={`Create binder for ${item.name}`}
            style={{
              minHeight: 44,
              justifyContent: 'center',
              backgroundColor: theme.colors.primary + '18',
              borderRadius: 8,
              paddingHorizontal: 8,
              paddingVertical: 5,
              borderWidth: 1,
              borderColor: theme.colors.primary + '40',
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <StackrNavigationIcon name="collection" color={theme.dark ? theme.colors.text : STACKR_ICON_OUTLINE} accentColor={theme.colors.primary} size={20} />
              <Text style={{ color: theme.colors.primary, fontSize: 13, fontWeight: '700' }}>Binder</Text>
            </View>
          </TouchableOpacity>
        )}

        <Ionicons name="chevron-forward" size={16} color={theme.colors.textSoft} />
      </View>
    </TouchableOpacity>
  );
}

function UpcomingSetCard({ item }: { item: UpcomingPokemonSet }) {
  const { theme } = useTheme();
  const status = upcomingPokemonSetStatus(item.releaseDate);
  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={`${item.name}. ${getPokemonLanguageDescriptor(item.language)?.label ?? item.language}. ${status}. Release date ${item.releaseDate}.`}
      style={{ backgroundColor: theme.colors.card, borderRadius: 16, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: theme.colors.border }}
    >
      <Text style={{ color: theme.colors.primary, fontWeight: '800', fontSize: 12, marginBottom: 5 }}>{status}</Text>
      <Text style={{ color: theme.colors.text, fontWeight: '900', fontSize: 15 }}>{item.name}</Text>
      <Text style={{ color: theme.colors.textSoft, fontSize: 12, marginTop: 5 }}>
        {getPokemonLanguageDescriptor(item.language)?.label ?? item.language} · {item.releaseDate}
      </Text>
      <Text style={{ color: theme.colors.textSoft, fontSize: 12, marginTop: 5 }}>Cards will appear when the checklist is available.</Text>
    </View>
  );
}

// ===============================
// MAIN COMPONENT
// ===============================

export default function ExploreScreen() {
  const { theme } = useTheme();
  const [englishSets, setEnglishSets] = useState<PokemonSet[]>([]);
  const [japaneseSets, setJapaneseSets] = useState<PokemonSet[]>([]);
  const [simplifiedChineseSets, setSimplifiedChineseSets] = useState<PokemonSet[]>([]);
  const [traditionalChineseSets, setTraditionalChineseSets] = useState<PokemonSet[]>([]);
  const [koreanSets, setKoreanSets] = useState<PokemonSet[]>([]);
  const [loading, setLoading] = useState(true);
  const loadRequestRef = useRef(0);
  const [pendingLanguages, setPendingLanguages] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasLoadedCatalogue, setHasLoadedCatalogue] = useState(false);
  const [browseFiltersVisible, setBrowseFiltersVisible] = useState(false);
  const [search, setSearch] = useState('');
  const [languageFilter, setLanguageFilter] = useState<DiscoverLanguageFilter>('all');
  const [existingBindersBySet, setExistingBindersBySet] = useState<Record<string, ExistingBinderSummary>>({});
  const [expandedSeries, setExpandedSeries] = useState<Set<string>>(
    new Set(DEFAULT_EXPANDED_ENGLISH_SERIES.map((series) => getSeriesKey('en', series)))
  );
  const [japaneseSetsExpanded, setJapaneseSetsExpanded] = useState(false);
  const [simplifiedChineseSetsExpanded, setSimplifiedChineseSetsExpanded] = useState(false);
  const [traditionalChineseSetsExpanded, setTraditionalChineseSetsExpanded] = useState(false);
  const [koreanSetsExpanded, setKoreanSetsExpanded] = useState(false);

  // ===============================
  // LOAD
  // ===============================

  const load = useCallback(async (isRefresh = false) => {
    const request = ++loadRequestRef.current;
    const current = () => request === loadRequestRef.current;
    let sharedArtwork: Promise<PokemonSet[]> | null = null;
    const languages = [
      { code: 'en', label: 'English', receive: setEnglishSets },
      { code: 'ja', label: 'Japanese', receive: setJapaneseSets },
      { code: 'zh-cn', label: 'Simplified Chinese', receive: setSimplifiedChineseSets },
      { code: 'zh-tw', label: 'Traditional Chinese', receive: setTraditionalChineseSets },
      { code: 'ko', label: 'Korean', receive: setKoreanSets },
    ];
    setRefreshing(isRefresh);
    setLoadError(null);
    setPendingLanguages(languages.map(language => language.label));
    const failed: string[] = [];
    // Ownership is optional and must not hold public catalogue results.
    void fetchExistingSetBinders().then(value => {
      if (current()) setExistingBindersBySet(value);
    }).catch(() => {});
    await Promise.allSettled(languages.map(async language => {
      try {
        const sets = await fetchAllSets({ language: language.code, preferCanonicalApi: true, includeAssets: false });
        if (!current()) return;
        language.receive(sets);
        setHasLoadedCatalogue(true);
        setLoading(false);
        // Each language publishes facts independently; the existing all-language
        // reader requests global asset manifests only once for this load.
        sharedArtwork ??= fetchAllSets({ language: 'all', preferCanonicalApi: true, includeAssets: true });
        void sharedArtwork.then((enriched) => {
          if (current()) language.receive(currentSets => mergeSetAssets(currentSets, enriched));
        }).catch(() => {});
      } catch {
        if (!current()) return;
        failed.push(language.label);
        setLoadError(failed.join(', ') + ' sets could not be loaded. Retry to complete the catalogue.');
      } finally {
        if (current()) setPendingLanguages(previous => previous.filter(label => label !== language.label));
      }
    }));
    if (current()) {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => { loadRequestRef.current += 1; };
    }, [load])
  );

  // ===============================
  // SEARCH + GROUP
  // ===============================

  const searchedEnglishSets = useMemo(() => {
    const q = search.trim();
    return englishSets.filter((set) => matchesSetSearch(set, q));
  }, [englishSets, search]);

  const searchedJapaneseSets = useMemo(() => {
    const q = search.trim();
    return japaneseSets.filter((set) => matchesSetSearch(set, q));
  }, [japaneseSets, search]);

  const searchedSimplifiedChineseSets = useMemo(() => {
    const q = search.trim();
    return simplifiedChineseSets.filter((set) => matchesSetSearch(set, q));
  }, [simplifiedChineseSets, search]);

  const searchedTraditionalChineseSets = useMemo(() => {
    const q = search.trim();
    return traditionalChineseSets.filter((set) => matchesSetSearch(set, q));
  }, [traditionalChineseSets, search]);

  const searchedKoreanSets = useMemo(() => {
    const q = search.trim();
    return koreanSets.filter((set) => matchesSetSearch(set, q));
  }, [koreanSets, search]);

  const filteredEnglishSets = useMemo(
    () => languageFilter === 'all' || languageFilter === 'en' ? searchedEnglishSets : [],
    [languageFilter, searchedEnglishSets]
  );

  const filteredJapaneseSets = useMemo(
    () => languageFilter === 'all' || languageFilter === 'ja' ? searchedJapaneseSets : [],
    [languageFilter, searchedJapaneseSets]
  );

  const filteredSimplifiedChineseSets = useMemo(
    () => languageFilter === 'all' || languageFilter === 'zh-cn' ? searchedSimplifiedChineseSets : [],
    [languageFilter, searchedSimplifiedChineseSets]
  );

  const filteredTraditionalChineseSets = useMemo(
    () => languageFilter === 'all' || languageFilter === 'zh-tw' ? searchedTraditionalChineseSets : [],
    [languageFilter, searchedTraditionalChineseSets]
  );

  const filteredKoreanSets = useMemo(
    () => languageFilter === 'all' || languageFilter === 'ko' ? searchedKoreanSets : [],
    [languageFilter, searchedKoreanSets]
  );

  const filteredSets = useMemo(
    () => [...filteredEnglishSets, ...filteredJapaneseSets, ...filteredSimplifiedChineseSets, ...filteredTraditionalChineseSets, ...filteredKoreanSets],
    [filteredEnglishSets, filteredJapaneseSets, filteredSimplifiedChineseSets, filteredTraditionalChineseSets, filteredKoreanSets]
  );

  const isSearching = search.trim().length > 0;

  const upcomingSets = useMemo(() => selectUpcomingPokemonSets({
    publishedSets: [...englishSets, ...japaneseSets, ...simplifiedChineseSets, ...traditionalChineseSets, ...koreanSets],
    language: languageFilter,
    query: search,
  }), [englishSets, japaneseSets, simplifiedChineseSets, traditionalChineseSets, koreanSets, languageFilter, search]);

  const groupedEnglishSeries = useMemo(
    () => groupSetsBySeries(filteredEnglishSets),
    [filteredEnglishSets]
  );

  const groupedJapaneseSeries = useMemo(
    () => groupSetsBySeries(filteredJapaneseSets),
    [filteredJapaneseSets]
  );

  const groupedSimplifiedChineseSeries = useMemo(
    () => groupSetsBySeries(filteredSimplifiedChineseSets),
    [filteredSimplifiedChineseSets]
  );

  const groupedTraditionalChineseSeries = useMemo(
    () => groupSetsBySeries(filteredTraditionalChineseSets),
    [filteredTraditionalChineseSets]
  );

  const groupedKoreanSeries = useMemo(() => groupSetsBySeries(filteredKoreanSets), [filteredKoreanSets]);

  const toggleSeries = (language: DiscoverSetLanguage, series: string) => {
    const key = getSeriesKey(language, series);
    setExpandedSeries((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const expandAll = () => {
    setJapaneseSetsExpanded(true);
    setSimplifiedChineseSetsExpanded(true);
    setTraditionalChineseSetsExpanded(true);
    setKoreanSetsExpanded(true);
    setExpandedSeries(new Set([
      ...groupedEnglishSeries.map((g) => getSeriesKey('en', g.series)),
      ...groupedJapaneseSeries.map((g) => getSeriesKey('ja', g.series)),
      ...groupedSimplifiedChineseSeries.map((g) => getSeriesKey('zh-cn', g.series)),
      ...groupedTraditionalChineseSeries.map((g) => getSeriesKey('zh-tw', g.series)),
      ...groupedKoreanSeries.map((g) => getSeriesKey('ko', g.series)),
    ]));
  };

  const collapseAll = () => {
    setJapaneseSetsExpanded(false);
    setSimplifiedChineseSetsExpanded(false);
    setTraditionalChineseSetsExpanded(false);
    setKoreanSetsExpanded(false);
    setExpandedSeries(new Set());
  };

  const selectLanguageFilter = (nextFilter: DiscoverLanguageFilter) => {
    setLanguageFilter(nextFilter);
    if (nextFilter === 'all') return;

    if (nextFilter === 'ja') setJapaneseSetsExpanded(true);
    if (nextFilter === 'zh-cn') setSimplifiedChineseSetsExpanded(true);
    if (nextFilter === 'zh-tw') setTraditionalChineseSetsExpanded(true);
    if (nextFilter === 'ko') setKoreanSetsExpanded(true);

    // The previous language filter hides the next language's grouped rows.
    // Expand from its searched facts so changing flags works on the first tap.
    const selectedSets = nextFilter === 'en'
      ? searchedEnglishSets
      : nextFilter === 'ja'
        ? searchedJapaneseSets
        : nextFilter === 'zh-cn'
          ? searchedSimplifiedChineseSets
          : nextFilter === 'zh-tw' ? searchedTraditionalChineseSets : searchedKoreanSets;
    const groups = groupSetsBySeries(selectedSets);
    setExpandedSeries((prev) => {
      const next = new Set(prev);
      groups.forEach((group) => next.add(getSeriesKey(nextFilter, group.series)));
      return next;
    });
  };

  // ===============================
  // RENDER
  // ===============================

  type ListItem =
    | { type: 'upcoming'; set: UpcomingPokemonSet }
    | { type: 'languageHeader'; language: Exclude<DiscoverSetLanguage, 'en'>; count: number; expanded: boolean }
    | { type: 'header'; language: DiscoverSetLanguage; series: string; count: number }
    | { type: 'set'; set: PokemonSet; series: string };

  const flatData = useMemo((): ListItem[] => {
    const items: ListItem[] = upcomingSets.map((set) => ({ type: 'upcoming', set }));
    if (isSearching) {
      // No grouping during search — just flat list
      return [...items, ...filteredSets.map((set) => ({
        type: 'set' as const,
        set,
        series: set.series ?? 'Other',
      }))];
    }

    if (languageFilter === 'all' || languageFilter === 'en') {
      for (const group of groupedEnglishSeries) {
        items.push({ type: 'header', language: 'en', series: group.series, count: group.sets.length });
        if ((isDiscoverDateGroup(group.series) || expandedSeries.has(getSeriesKey('en', group.series)))) {
          for (const set of group.sets) {
            items.push({ type: 'set', set, series: group.series });
          }
        }
      }
    }

    if (languageFilter === 'all') {
      items.push({
        type: 'languageHeader',
        language: 'ja',
        count: filteredJapaneseSets.length,
        expanded: japaneseSetsExpanded,
      });
    }

    if (languageFilter === 'ja' || (languageFilter === 'all' && japaneseSetsExpanded)) {
      for (const group of groupedJapaneseSeries) {
        items.push({ type: 'header', language: 'ja', series: group.series, count: group.sets.length });
        if ((isDiscoverDateGroup(group.series) || expandedSeries.has(getSeriesKey('ja', group.series)))) {
          for (const set of group.sets) {
            items.push({ type: 'set', set, series: group.series });
          }
        }
      }
    }

    if (languageFilter === 'all') {
      items.push({
        type: 'languageHeader',
        language: 'zh-cn',
        count: filteredSimplifiedChineseSets.length,
        expanded: simplifiedChineseSetsExpanded,
      });
    }

    if (languageFilter === 'zh-cn' || (languageFilter === 'all' && simplifiedChineseSetsExpanded)) {
      for (const group of groupedSimplifiedChineseSeries) {
        items.push({ type: 'header', language: 'zh-cn', series: group.series, count: group.sets.length });
        if ((isDiscoverDateGroup(group.series) || expandedSeries.has(getSeriesKey('zh-cn', group.series)))) {
          for (const set of group.sets) {
            items.push({ type: 'set', set, series: group.series });
          }
        }
      }
    }

    if (languageFilter === 'all') {
      items.push({
        type: 'languageHeader',
        language: 'zh-tw',
        count: filteredTraditionalChineseSets.length,
        expanded: traditionalChineseSetsExpanded,
      });
    }

    if (languageFilter === 'zh-tw' || (languageFilter === 'all' && traditionalChineseSetsExpanded)) {
      for (const group of groupedTraditionalChineseSeries) {
        items.push({ type: 'header', language: 'zh-tw', series: group.series, count: group.sets.length });
        if ((isDiscoverDateGroup(group.series) || expandedSeries.has(getSeriesKey('zh-tw', group.series)))) {
          for (const set of group.sets) {
            items.push({ type: 'set', set, series: group.series });
          }
        }
      }
    }

    if (languageFilter === 'all') items.push({ type: 'languageHeader', language: 'ko', count: filteredKoreanSets.length, expanded: koreanSetsExpanded });
    if (languageFilter === 'ko' || (languageFilter === 'all' && koreanSetsExpanded)) {
      for (const group of groupedKoreanSeries) {
        items.push({ type: 'header', language: 'ko', series: group.series, count: group.sets.length });
        if (isDiscoverDateGroup(group.series) || expandedSeries.has(getSeriesKey('ko', group.series))) {
          for (const set of group.sets) items.push({ type: 'set', set, series: group.series });
        }
      }
    }

    return items;
  }, [
    upcomingSets,
    expandedSeries,
    filteredJapaneseSets.length,
    filteredSimplifiedChineseSets.length,
    filteredTraditionalChineseSets.length,
    filteredKoreanSets.length,
    filteredSets,
    groupedEnglishSeries,
    groupedJapaneseSeries,
    groupedSimplifiedChineseSeries,
    groupedTraditionalChineseSeries,
    groupedKoreanSeries,
    isSearching,
    japaneseSetsExpanded,
    languageFilter,
    simplifiedChineseSetsExpanded,
    traditionalChineseSetsExpanded,
    koreanSetsExpanded,
  ]);

  const corocoroEntry = APP_CAPABILITIES.corocoroCollections ? <TouchableOpacity
    accessibilityRole="button"
    accessibilityLabel="Browse CoroCoro magazine editions and their cards"
    onPress={() => router.push('/corocoro')}
    style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, marginBottom: 8 }}
  >
    <Ionicons name="book-outline" size={22} color={theme.colors.primary} />
    <Text style={{ color: theme.colors.primary, fontWeight: '800' }}>CoroCoro magazine library</Text>
    <Ionicons name="chevron-forward" size={16} color={theme.colors.primary} />
  </TouchableOpacity> : null;

  if (loading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.bg, overflow: 'hidden' }}>
        <StackrBackdrop />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={theme.colors.primary} size="large" />
          <Text style={{ color: theme.colors.textSoft, marginTop: 12 }}>
            Loading sets...
          </Text>
          {corocoroEntry}
        </View>
      </SafeAreaView>
    );
  }

  if (loadError && !hasLoadedCatalogue) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.bg, overflow: 'hidden' }}>
        <StackrBackdrop />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <Ionicons name="cloud-offline-outline" size={32} color={theme.colors.textSoft} />
          <Text accessibilityRole="alert" style={{ color: theme.colors.text, fontWeight: '900', fontSize: 17, marginTop: 14, textAlign: 'center' }}>
            Couldn’t load sets
          </Text>
          <Text style={{ color: theme.colors.textSoft, marginTop: 8, textAlign: 'center' }}>
            {loadError}
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Retry loading sets"
            onPress={() => load()}
            style={{ minHeight: 48, marginTop: 18, paddingHorizontal: 18, borderRadius: 12, backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '900' }}>Try again</Text>
          </TouchableOpacity>
          {corocoroEntry}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: theme.colors.bg, overflow: 'hidden' }}>
      <StackrBackdrop />
      <View style={{ flex: 1, paddingHorizontal: 16, paddingTop: 18 }}>

        <StackrPageTitle title="Discover Sets" accentText="Sets" style={{ marginBottom: 8 }} />
        <View accessibilityRole="radiogroup" accessibilityLabel="Set language" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          {LANGUAGE_FILTERS.map((filter) => {
            const selected = languageFilter === filter.key;
            return <TouchableOpacity key={filter.key} accessibilityRole="radio" accessibilityLabel={`${filter.label} sets`} accessibilityState={{ selected }} onPress={() => selectLanguageFilter(filter.key)} style={{ width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: selected ? theme.colors.primary + '18' : 'transparent' }}>
              {filter.key === 'all' ? <Ionicons name="globe-outline" size={22} color={selected ? theme.colors.primary : theme.colors.textSoft} /> : <PokemonLanguageFlagIcon language={filter.key} size={24} decorative />}
            </TouchableOpacity>;
          })}
        </View>
        {corocoroEntry}
        {pendingLanguages.length ? <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.textSoft, marginBottom: 8 }}>Loading {pendingLanguages.join(', ')} sets…</Text> : null}
        {loadError ? (
          <View accessibilityRole="alert" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, paddingLeft: 12, marginBottom: 12 }}>
            <Text style={{ color: theme.colors.textSoft, fontSize: 12, lineHeight: 16, flex: 1 }}>{loadError}</Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Retry loading sets"
              onPress={() => load(true)}
              style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={{ color: theme.colors.primary, fontWeight: '900', fontSize: 12 }}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <StackrBrowseToolbar
          horizontalInset={0}
          search={search}
          onSearchChange={setSearch}
          placeholder="Search sets by name or series"
          onOpenFilters={() => setBrowseFiltersVisible(true)}
          activeFilterCount={Number(languageFilter !== 'all')}
          resultLabel={`${filteredSets.length} sets${upcomingSets.length ? ` · ${upcomingSets.length} announcement${upcomingSets.length === 1 ? '' : 's'}` : ''} · ${LANGUAGE_FILTERS.find((item) => item.key === languageFilter)?.label ?? 'All languages'}`}
        />
        <StackrBrowseFilterSheet visible={browseFiltersVisible} onClose={() => setBrowseFiltersVisible(false)} onClear={() => selectLanguageFilter('all')}>
          <StackrBrowseFilterGroup title="Language" choices={[...LANGUAGE_FILTERS]} selected={languageFilter} onSelect={(key) => selectLanguageFilter(key as DiscoverLanguageFilter)} />
          {!isSearching ? (
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <TouchableOpacity accessibilityRole="button" onPress={() => { expandAll(); setBrowseFiltersVisible(false); }} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}><Text style={{ color: theme.colors.primary }}>Expand all</Text></TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" onPress={() => { collapseAll(); setBrowseFiltersVisible(false); }} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}><Text style={{ color: theme.colors.primary }}>Collapse all</Text></TouchableOpacity>
            </View>
          ) : null}
        </StackrBrowseFilterSheet>

        {/* Set list */}
        <FlatList
          data={flatData}
          keyExtractor={(item) =>
            item.type === 'upcoming'
              ? `upcoming-${item.set.language}-${item.set.id}`
              : item.type === 'languageHeader'
                ? `language-${item.language}`
                : item.type === 'header'
                  ? `header-${item.language}-${item.series}`
                  : `set-${item.set.language ?? 'en'}-${item.set.id}`
          }
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: stackrTabContentPadding.standard }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => load(true)}
              tintColor={theme.colors.primary}
            />
          }
          renderItem={({ item }) => {
            if (item.type === 'upcoming') return <UpcomingSetCard item={item.set} />;
            if (item.type === 'languageHeader') {
              const copy = getLanguageHeaderCopy(item.language);
              return (
                <TouchableOpacity
                  onPress={() => {
                    if (item.language === 'ja') {
                      setJapaneseSetsExpanded((current) => !current);
                    } else if (item.language === 'zh-cn') {
                      setSimplifiedChineseSetsExpanded((current) => !current);
                    } else if (item.language === 'zh-tw') {
                      setTraditionalChineseSetsExpanded((current) => !current);
                    } else {
                      setKoreanSetsExpanded((current) => !current);
                    }
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 13,
                    paddingHorizontal: 12,
                    marginTop: 6,
                    marginBottom: 8,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: theme.colors.primary + '28',
                    backgroundColor: theme.colors.primary + '0D',
                  }}
                  activeOpacity={0.76}
                >
                  <PokemonLanguageFlagIcon language={item.language} size={28} decorative style={{ marginRight: 10 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: theme.colors.text, fontWeight: '900', fontSize: 16 }}>
                      {copy.title}
                    </Text>
                    <Text style={{ color: theme.colors.textSoft, fontSize: 12, marginTop: 2 }}>
                      {copy.subtitle}
                    </Text>
                  </View>
                  <Text style={{ color: theme.colors.textSoft, fontSize: 13, marginRight: 8 }}>
                    {item.count} sets
                  </Text>
                  <Ionicons
                    name={item.expanded ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={theme.colors.textSoft}
                  />
                </TouchableOpacity>
              );
            }

            if (item.type === 'header') {
              const expanded = isDiscoverDateGroup(item.series) || expandedSeries.has(getSeriesKey(item.language, item.series));
              const copy = item.language === 'en' ? null : getLanguageHeaderCopy(item.language);
              return (
                <TouchableOpacity
                  onPress={() => toggleSeries(item.language, item.series)}
                  disabled={isDiscoverDateGroup(item.series)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 12,
                    paddingHorizontal: item.language !== 'en' ? 10 : 4,
                    marginBottom: 4,
                    borderBottomWidth: 1,
                    borderBottomColor: theme.colors.border,
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={{ color: theme.colors.text, fontWeight: '900', fontSize: 16, flex: 1 }}>
                    {copy ? `${copy.seriesPrefix} · ${item.series}` : item.series}
                  </Text>
                  <Text style={{ color: theme.colors.textSoft, fontSize: 13, marginRight: 8 }}>
                    {item.count} sets
                  </Text>
                  <Ionicons
                    name={expanded ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={theme.colors.textSoft}
                  />
                </TouchableOpacity>
              );
            }

            return (
              <SetCard
                item={item.set}
                existingBinder={existingBindersBySet[normaliseSetKey(item.set.id, item.set.language)]}
              />
            );
          }}
          ListEmptyComponent={
            <View style={{ alignItems: 'center', paddingVertical: 40 }}>
              <Text style={{ color: theme.colors.text, fontWeight: '900', fontSize: 16 }}>
                {pendingLanguages.length ? 'More sets are loading…' : loadError ? 'Catalogue loading is incomplete. Please retry.' : 'No sets match your filters.'}
              </Text>
              <Text style={{ color: theme.colors.textSoft, marginTop: 8, textAlign: 'center' }}>
                Try a different search term.
              </Text>
            </View>
          }
        />
      </View>
    </SafeAreaView>
  );
}
