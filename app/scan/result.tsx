import { StackrFunctionalIcon } from '../../components/StackrFunctionalIcon';
import { useCardInspection } from '../../components/CardInspectionProvider';
import { showcaseVariantId } from '../../lib/cardInspection';
import { getEditionVariantImageUrl } from '../../lib/editionImages';
import { StackrCardArtworkFallback } from '../../components/StackrArtworkFallback';
import { stackrCardImageSizes } from '../../lib/stackrSizing';
import { useTheme } from '../../components/theme-context';
import { useAuth } from '../../components/auth-context';
import { useIsFocused } from '@react-navigation/native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StackrLoadingIndicator as ActivityIndicator } from '../../components/StackrLoadingIndicator';
import {
  View,
  TouchableOpacity,
  ScrollView,
  Alert,
  FlatList,
  } from 'react-native';
import { Text } from '../../components/Text';
import { StackrBackButton } from '../../components/StackrBackButton';
import { StackrCardIdentity } from '../../components/StackrCardIdentity';
import { StackrCardActionIcon } from '../../components/StackrScreen';
import { useProfile } from '../../components/profile-context';
import { useOptionalTrade } from '../../components/trade-context';
import { APP_CAPABILITIES } from '../../lib/appCapabilities';
import { COLLECTOR_OCR_PROVIDER, COLLECTOR_SCAN_LANGUAGES } from '../../lib/collectorOcrSearch';
import { ScanCardValuation } from '../../components/ScanCardValuation';
import { useAppMode } from '../../components/app-mode-context';
import EditionAwareCardImage from '../../components/EditionAwareCardImage';
import PokeTraceMarketInsights from '../../components/PokeTraceMarketInsights';
import { RARITY_SYMBOL_CARD_OVERLAY, RaritySymbol } from '../../components/RaritySymbol';
import {
  PremiumCard,
  ProgressBadge,
  TrustBadge,
} from '../../components/PremiumUI';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, router, Stack, useLocalSearchParams } from 'expo-router';
import { supabase } from '../../lib/supabase';
import { fetchBinderById, fetchBinders } from '../../lib/binders';
import { saveScanCollectionVariant } from '../../lib/scanCollectionVariantSave';
import { createManualCollectionDraft } from '../../lib/manualCollectionDraft';
import { fetchStackrPrice } from '../../lib/stackrDomainAdapter';
import { hydrateScanCardRowsWithLiveTcgdexReferences } from '../../lib/scanCardReferenceHydration';
import { attachLiveTcgdexCardReferences, normalizePokemonCardLanguage } from '../../lib/pokemonTcg';
import { getScanAttemptDiagnostics } from '../../lib/scanDiagnostics';
import { logScanLearningEvent } from '../../lib/scanLearning';
import { getScannerClientContext } from '../../lib/scannerClientContext';
import {
  buildScannerAnalyticsMetadata,
  getScannerFeatureFlags,
  SCANNER_RULESET_VERSION,
  type ScannerTimingMetrics,
} from '../../lib/scannerAnalytics';
import { getRecognitionFeatureFlags } from '../../lib/recognition/featureFlags';
import {
  buildLocalQuickScanCandidateSummaries,
  getDiscreetConfidenceStatus,
  getLocalQuickScanCandidateDifferenceLabels,
} from '../../lib/localQuickScanExperience';
import {
  createDeviceRecognitionFeedbackRecord,
  explainRecognitionFeedbackImageUpload,
  saveRecognitionFeedbackRecord,
  uploadRecognitionFeedbackRecord,
} from '../../lib/recognitionFeedbackLoop';
import {
  grantRecognitionFeedbackImageConsent,
  type RecognitionFeedbackAction,
  type RecognitionFeedbackRecord,
} from '../../lib/recognitionFeedbackCore';
import {
  buildShadowModePilotRecordFromDiagnostics,
  submitShadowModePilotRecord,
} from '../../lib/recognitionShadowModePilot';
import {
  getScanIntentConfig,
  isListingScanRequest,
  isListingScanIntent,
  resolveScanIntent,
} from '../../lib/scanIntent';
import { stackrIcons } from '../../lib/stackrIcons';
import type { ScanEditionHint } from '../../types/scan';

type TCGCard = {
  id: string;
  name: string;
  number: string;
  set_id: string;
  set_name: string;
  set_printed_total?: number | null;
  series: string;
  rarity: string;
  image_small: string;
  image_large?: string | null;
  raw_data?: any;
  external_ids?: Record<string, unknown> | null;
  language?: string | null;
  release_date: string;
  editionHint?: '1st_edition' | 'unlimited' | 'shadowless' | null;
  scan_provider?: string | null;
  scan_confidence?: number | null;
  scan_visual_similarity?: number | null;
  scan_final_score?: number | null;
};

const EDITION_LABELS: Record<NonNullable<TCGCard['editionHint']>, string> = {
  '1st_edition': '1st Edition',
  unlimited: 'Unlimited',
  shadowless: 'Shadowless',
};

type TcgPriceVariant = {
  key: string;
  label: string;
  priceUsd: number | null;
  editionHint?: ScanEditionHint | null;
};

function getEditionHintForVariantKey(key?: string | null): ScanEditionHint | null {
  if (!key) return null;
  if (key.startsWith('1stEdition')) return '1st_edition';
  if (key.startsWith('unlimited')) return 'unlimited';
  return null;
}

function getMatchConfidence(card?: TCGCard | null) {
  if (!card) return null;
  const score = card.scan_confidence
    ?? (card.scan_final_score != null ? Math.round(card.scan_final_score * 100) : null)
    ?? (card.scan_visual_similarity != null ? Math.round(card.scan_visual_similarity * 100) : null);
  return typeof score === 'number' && Number.isFinite(score)
    ? Math.max(0, Math.min(99, Math.round(score)))
    : null;
}

function buildLearningCandidates(cards: TCGCard[]) {
  return cards.slice(0, 5).map((card) => ({
    id: card.id,
    name: card.name,
    set_id: card.set_id,
    set_name: card.set_name,
    number: card.number,
    provider: card.scan_provider ?? null,
    confidence: getMatchConfidence(card),
    visualSimilarity: card.scan_visual_similarity ?? null,
    finalScore: card.scan_final_score ?? null,
  }));
}

function getDiagnosticRemoteRequestMs(diagnostics: ReturnType<typeof getScanAttemptDiagnostics>) {
  return (diagnostics?.providers ?? []).reduce((sum, provider: any) => {
    const providerName = String(provider?.provider ?? '').toLowerCase();
    const stage = String(provider?.stage ?? '').toLowerCase();
    const remote = providerName.includes('ximilar')
      || stage.includes('remote')
      || stage.includes('fallback')
      || stage.includes('visual');
    return remote ? sum + Math.max(0, Number(provider?.durationMs) || 0) : sum;
  }, 0) || null;
}

function getDiagnosticRemoteEndpoint(diagnostics: ReturnType<typeof getScanAttemptDiagnostics>) {
  const provider = (diagnostics?.providers ?? []).find((entry: any) => String(entry?.provider ?? '').toLowerCase().includes('ximilar'));
  const signals = (provider as any)?.signals;
  return signals?.endpoint ?? signals?.requestedEndpoint ?? signals?.recognitionReason ?? (provider as any)?.stage ?? null;
}

function getDiagnosticQualityFailureReasons(diagnostics: ReturnType<typeof getScanAttemptDiagnostics>) {
  const failures = (diagnostics?.image?.quality as any)?.failures;
  return Array.isArray(failures)
    ? failures.map((failure) => String(failure?.code ?? failure?.instruction ?? 'quality')).slice(0, 8)
    : [];
}

function getDiagnosticOcrValues(diagnostics: ReturnType<typeof getScanAttemptDiagnostics>) {
  const localProvider = (diagnostics?.providers ?? []).find((provider: any) => String(provider?.provider ?? '').toLowerCase().includes('local-ocr'));
  return (localProvider as any)?.signals ?? null;
}

function getDiagnosticLanguage(diagnostics: ReturnType<typeof getScanAttemptDiagnostics>) {
  const signals = getDiagnosticOcrValues(diagnostics) as any;
  const language = signals?.language;
  return typeof language === 'string' && language !== 'unknown' ? language : null;
}

function getDiagnosticMatchReasons(diagnostics: ReturnType<typeof getScanAttemptDiagnostics>, card?: TCGCard | null) {
  if (!card) return [];
  for (const provider of diagnostics?.providers ?? []) {
    const candidates = Array.isArray((provider as any)?.candidates) ? (provider as any).candidates : [];
    const match = candidates.find((candidate: any) => candidate?.id === card.id);
    if (Array.isArray(match?.reasons)) return match.reasons.map(String).slice(0, 10);
  }
  return diagnostics?.candidates
    ?.filter((candidate) => candidate.id === card.id)
    .map((candidate) => `${candidate.provider ?? 'unknown'}:${candidate.confidence ?? 'no-confidence'}`)
    .slice(0, 10) ?? [];
}

function getDiagnosticTimings(
  diagnostics: ReturnType<typeof getScanAttemptDiagnostics>,
  databaseSaveMs: number | null = null
): ScannerTimingMetrics {
  return {
    camera_initialisation_ms: null,
    first_card_detection_ms: null,
    quality_gate_ms: diagnostics?.timings?.qualityMs ?? null,
    stable_capture_ms: null,
    photo_capture_ms: diagnostics?.timings?.captureMs ?? null,
    perspective_crop_ms: diagnostics?.timings?.recognitionImageMs ?? null,
    ocr_ms: diagnostics?.timings?.ocrMs ?? null,
    local_candidate_match_ms: diagnostics?.timings?.localOcrMatchMs ?? null,
    remote_request_ms: getDiagnosticRemoteRequestMs(diagnostics),
    database_save_ms: databaseSaveMs,
    total_scan_ms: diagnostics?.timings?.totalMs ?? null,
  };
}

function ResultStatusPill({
  label,
  tone = 'purple',
}: {
  label: string;
  tone?: 'purple' | 'gold' | 'green';
}) {
  const { theme } = useTheme();
  const color = tone === 'green'
    ? '#10B981'
    : tone === 'gold'
      ? theme.colors.secondary
      : theme.colors.primary;

  return (
    <View
      style={{
        alignSelf: 'flex-start',
        borderRadius: 999,
        paddingHorizontal: 11,
        paddingVertical: 6,
        backgroundColor: color + '13',
        borderWidth: 1,
        borderColor: color + '35',
      }}
    >
      <Text style={{ color, fontSize: 12, lineHeight: 15, fontWeight: '900' }}>
        {label}
      </Text>
    </View>
  );
}

function pickDefaultVariantKey(options: TcgPriceVariant[], editionHint?: TCGCard['editionHint']) {
  if (!options.length) return null;
  if (editionHint === '1st_edition') {
    return options.find((option) => option.key === '1stEditionHolofoil')?.key
      ?? options.find((option) => option.key === '1stEditionNormal')?.key
      ?? options[0].key;
  }
  if (editionHint === 'unlimited') {
    return options.find((option) => option.key === 'unlimitedHolofoil')?.key
      ?? options.find((option) => option.key === 'unlimited')?.key
      ?? options.find((option) => option.key === 'holofoil')?.key
      ?? options.find((option) => option.key === 'normal')?.key
      ?? options[0].key;
  }
  return options.find((option) => option.key === 'holofoil')?.key
    ?? options.find((option) => option.key === 'normal')?.key
    ?? options[0].key;
}

function formatTcgGbp(priceUsd?: number | null) {
  if (priceUsd == null || Number.isNaN(priceUsd)) return '--';
  return `£${priceUsd.toFixed(2)}`;
}

type BinderOption = {
  id: string;
  name: string;
  color: string;
  cover_key: string | null;
};

export default function ScanResultRoute() {
  const params = useLocalSearchParams<{
    intent?: string | string[];
    mode?: string | string[];
    flow?: string | string[];
    type?: string | string[];
    binderId?: string | string[];
  }>();
  const { hydrated, premiumSellerAccess } = useAppMode();
  const requestedListingMode = isListingScanRequest(params);

  if (requestedListingMode && !APP_CAPABILITIES.commerce) return <Redirect href="/(tabs)/scan-hub" />;
  if (requestedListingMode && !hydrated) return null;
  if (requestedListingMode && !premiumSellerAccess.allowed) {
    return <Redirect href="/(tabs)/market" />;
  }
  return <ScanResultScreen />;
}

function ScanResultScreen() {
  const { inspectCard } = useCardInspection();
  const { theme } = useTheme();
  const { profile } = useProfile();
  const { user: activeUser, loading: authLoading, error: authError } = useAuth();
  const isFocused = useIsFocused();
  const trade = useOptionalTrade();
  const params = useLocalSearchParams<{
    imageUrl?: string;
    cardName?: string;
    cardsJson?: string;
    intent?: string;
    mode?: string;
    flow?: string;
    type?: string;
    q?: string;
    binderId?: string;
    scanSessionId?: string;
    rectifiedImageUri?: string;
    rectifiedImageWidth?: string;
    rectifiedImageHeight?: string;
  }>();

  const serializedCards = useMemo<TCGCard[]>(() => {
    if (!params.cardsJson) return [];
    try {
      const parsed = JSON.parse(params.cardsJson);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, [params.cardsJson]);
  const [cards, setCards] = useState<TCGCard[]>(serializedCards);
  const textReviewOnly = serializedCards.length > 0 && serializedCards.every((card) => card.scan_provider === COLLECTOR_OCR_PROVIDER);
  const incomingMode = typeof params.mode === 'string' ? params.mode : undefined;
  const incomingFlow = typeof params.flow === 'string' ? params.flow : undefined;
  const incomingQuery = typeof params.q === 'string' ? params.q : undefined;
  const incomingBinderId = typeof params.binderId === 'string' ? params.binderId : null;
  const incomingRectifiedImageUri = typeof params.rectifiedImageUri === 'string' ? params.rectifiedImageUri : null;
  const incomingRectifiedImageWidth = Number(params.rectifiedImageWidth);
  const incomingRectifiedImageHeight = Number(params.rectifiedImageHeight);
  const scanIntent = resolveScanIntent({
    intent: params.intent,
    mode: incomingMode,
    flow: incomingFlow,
    type: params.type,
    binderId: incomingBinderId,
  });
  const scanIntentConfig = getScanIntentConfig(scanIntent);
  const isListingMode = APP_CAPABILITIES.commerce && (isListingScanIntent(scanIntent) || incomingMode === 'listing' || incomingFlow === 'listing');
  const generatedScanSessionIdRef = useRef(`scan-result-${Date.now()}`);
  const scanSessionId = typeof params.scanSessionId === 'string' ? params.scanSessionId : generatedScanSessionIdRef.current;
  const scanDiagnostics = useMemo(() => getScanAttemptDiagnostics(scanSessionId), [scanSessionId]);
  const scannerClientContext = useMemo(() => getScannerClientContext(), []);
  const scannerFeatureFlags = useMemo(() => getScannerFeatureFlags(), []);
  const recognitionFeatureFlags = useMemo(() => getRecognitionFeatureFlags(), []);
  const localQuickScanExperienceEnabled = recognitionFeatureFlags.localRecognitionEnabled;
  const internalShadowModePilotEnabled = recognitionFeatureFlags.localRecognitionShadowMode
    && profile?.role === 'admin';
  const localQuickScanCandidateSummaries = useMemo(() => buildLocalQuickScanCandidateSummaries({
    candidates: cards,
    outcome: 'review_required',
    limit: 3,
  }), [cards]);
  const localQuickScanDifferences = useMemo(
    () => getLocalQuickScanCandidateDifferenceLabels(cards),
    [cards]
  );

  const getEditionLabel = (card?: TCGCard | null) =>
    card?.editionHint ? EDITION_LABELS[card.editionHint] : null;

  const [selectedCard, setSelectedCard] = useState<TCGCard | null>(
    serializedCards.length === 1 && !textReviewOnly ? serializedCards[0] : null
  );
  const [binders, setBinders] = useState<BinderOption[]>([]);
  const [selectedBinderId, setSelectedBinderId] = useState<string | null>(null);
  const [bindersLoading, setBindersLoading] = useState(false);
  const [bindersError, setBindersError] = useState<string | null>(null);
  const [bindersReloadToken, setBindersReloadToken] = useState(0);
  const [ebayPrice, setEbayPrice] = useState<{
    low: number | null;
    average: number | null;
    high: number | null;
  } | null>(null);
  const [ebayLoading, setEbayLoading] = useState(false);
  const [tcgPrice, setTcgPrice] = useState<number | null>(null);
  const [tcgPriceSource, setTcgPriceSource] = useState<string | null>(null);
  const [tcgVariants, setTcgVariants] = useState<TcgPriceVariant[]>([]);
  const [selectedVariantKey, setSelectedVariantKey] = useState<string | null>(null);
  const [tcgLoading, setTcgLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);
  const [chaseSaving, setChaseSaving] = useState(false);
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  const [feedbackUploadRetry, setFeedbackUploadRetry] = useState<{ record: RecognitionFeedbackRecord; message: string; retainedLocally: boolean } | null>(null);
  const [feedbackUploadConfirmed, setFeedbackUploadConfirmed] = useState(false);
  const [feedbackUploadRetrying, setFeedbackUploadRetrying] = useState(false);
  const feedbackUploadInFlightRef = useRef(false);
  const priceRequestRef = useRef(0);
  const bindersRequestRef = useRef(0);
  const [rejectedPrediction, setRejectedPrediction] = useState<TCGCard | null>(null);
  const collectionReviewInFlight = useRef(false);
  const reviewContext = useRef({ userId: activeUser?.id ?? null, cardId: selectedCard?.id ?? null, focused: isFocused, generation: 0, mounted: true });
  if (reviewContext.current.userId !== (activeUser?.id ?? null)
    || reviewContext.current.cardId !== (selectedCard?.id ?? null)
    || reviewContext.current.focused !== isFocused) {
    reviewContext.current = { ...reviewContext.current, userId: activeUser?.id ?? null, cardId: selectedCard?.id ?? null,
      focused: isFocused, generation: reviewContext.current.generation + 1 };
  }
  useEffect(() => {
    reviewContext.current.mounted = true;
    return () => { reviewContext.current.mounted = false; reviewContext.current.generation += 1; };
  }, []);
  useEffect(() => {
    let disposed = false;
    setCards(serializedCards);

    void hydrateScanCardRowsWithLiveTcgdexReferences(
      serializedCards,
      attachLiveTcgdexCardReferences,
    ).then((hydratedCards) => {
      if (disposed) return;
      // The hydrator defines a non-enumerable overlay only after exact live
      // identity validation. `cardsJson` remains the sanitized source of truth.
      setCards(hydratedCards);
      setSelectedCard((current) => {
        if (!current) return hydratedCards.length === 1 && hydratedCards[0]?.scan_provider !== COLLECTOR_OCR_PROVIDER ? hydratedCards[0] ?? null : null;
        return hydratedCards.find((card) => card.id === current.id) ?? current;
      });
    }).catch(() => {
      // A provider lookup failure must not make the serialized result unusable.
    });

    return () => { disposed = true; };
  }, [serializedCards]);
  const selectedIsChase = APP_CAPABILITIES.commerce && selectedCard && trade ? trade.isWanted(selectedCard.id, selectedCard.set_id) : false;
  const selectedNeedsTextReview = selectedCard?.scan_provider === COLLECTOR_OCR_PROVIDER;
  const openCardDetailsReview = () => {
    if (!selectedCard) return;
    const editionHint = selectedNeedsTextReview ? null : selectedTcgVariant?.editionHint ?? selectedCard.editionHint;
    router.push({ pathname: '/card/[id]', params: {
      id: selectedCard.id, setId: selectedCard.set_id,
      ...(selectedCard.language ? { language: selectedCard.language } : {}),
      ...(editionHint ? { editionHint } : {}),
    } } as any);
  };
  const openCollectionReview = async () => {
    if (!selectedCard || !selectedNeedsTextReview || collectionReviewInFlight.current) return;
    collectionReviewInFlight.current = true;
    setAdding(true);
    const generation = reviewContext.current.generation;
    const stillActive = () => reviewContext.current.mounted && reviewContext.current.focused && reviewContext.current.generation === generation;
    try {
      const { data, error } = await supabase.auth.getUser();
      if (!stillActive()) return;
      if (error && error.name !== 'AuthSessionMissingError') throw error;
      if (!data.user) {
        Alert.alert('Sign in to add cards', 'Sign in, then return to this match to start a collection review.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Sign in', onPress: () => router.push('/(auth)/login' as any) },
        ]);
        return;
      }
      const ownerId = data.user.id;
      if (reviewContext.current.userId && reviewContext.current.userId !== ownerId) throw new Error('Account changed. Reopen this match under your current account.');
      const draft = await createManualCollectionDraft(ownerId, {
        cardId: selectedCard.id, setId: selectedCard.set_id, language: selectedCard.language,
        cardName: selectedCard.name, cardNumber: selectedCard.number, setName: selectedCard.set_name,
        imageUrl: selectedCard.image_large ?? selectedCard.image_small,
      });
      if (!stillActive()) return;
      const current = await supabase.auth.getUser();
      if (!stillActive()) return;
      if (current.error) throw current.error;
      if (current.data.user?.id !== ownerId) throw new Error('Account changed. Your saved review belongs to the account that started it.');
      router.push({ pathname: '/collection/add-card', params: { draftId: draft.id } } as any);
    } catch (error: any) {
      if (stillActive()) Alert.alert('Could not open collection review', error?.message ?? 'Please try again.');
    } finally {
      collectionReviewInFlight.current = false;
      if (reviewContext.current.mounted) setAdding(false);
    }
  };
  const selectedMatchConfidence = selectedCard ? getMatchConfidence(selectedCard) : null;
  const selectedLocalQuickScanStatus = localQuickScanExperienceEnabled
    ? getDiscreetConfidenceStatus({
        outcome: 'review_required',
        confidence: selectedMatchConfidence == null ? null : selectedMatchConfidence / 100,
        candidateCount: cards.length,
      })
    : null;
  const selectedTcgVariant = useMemo(
    () => tcgVariants.find((variant) => variant.key === selectedVariantKey) ?? null,
    [selectedVariantKey, tcgVariants]
  );

  const buildResultAnalytics = (
    options: {
      card?: TCGCard | null;
      databaseSaveMs?: number | null;
      manualCorrection?: boolean;
      rescan?: boolean;
      matchSource?: 'local' | 'remote' | 'hybrid' | 'manual' | 'none' | 'unknown';
      errorCategory?: string | null;
      alternatives?: number | null;
    } = {}
  ) => buildScannerAnalyticsMetadata({
    timings: getDiagnosticTimings(scanDiagnostics, options.databaseSaveMs ?? null),
    scanIntent,
    scanMode: incomingMode ?? null,
    language: options.card?.language ?? getDiagnosticLanguage(scanDiagnostics),
    matchSource: options.matchSource ?? (getDiagnosticRemoteRequestMs(scanDiagnostics) ? 'hybrid' : 'manual'),
    confidence: getMatchConfidence(options.card ?? selectedCard),
    alternatives: options.alternatives ?? cards.length,
    qualityFailureReasons: getDiagnosticQualityFailureReasons(scanDiagnostics),
    manualCorrection: options.manualCorrection ?? false,
    rescan: options.rescan ?? false,
    cancellation: false,
    duplicatePrevention: false,
    remoteEndpoint: getDiagnosticRemoteEndpoint(scanDiagnostics),
    errorCategory: options.errorCategory ?? null,
    client: scannerClientContext,
    featureFlags: scannerFeatureFlags,
  });

  const buildCorrectionContext = (predicted?: TCGCard | null, correct?: TCGCard | null) => ({
    predictedStackrCardId: predicted?.id ?? null,
    predictedSetId: predicted?.set_id ?? null,
    predictedCardName: predicted?.name ?? null,
    correctStackrCardId: correct?.id ?? null,
    correctSetId: correct?.set_id ?? null,
    correctCardName: correct?.name ?? null,
    predictionConfidence: getMatchConfidence(predicted),
    ocrValues: getDiagnosticOcrValues(scanDiagnostics),
    matchReasons: getDiagnosticMatchReasons(scanDiagnostics, predicted),
    scanMode: incomingMode ?? null,
    qualityScores: scanDiagnostics?.image?.quality ?? null,
    rulesetVersion: SCANNER_RULESET_VERSION,
    rawImageTrainingConsent: false,
  });

  const logResultFeedback = async (
    eventType: 'candidate_selected' | 'match_incorrect' | 'none_correct' | 'manual_search' | 'added_to_binder' | 'rescan',
    card?: TCGCard | null,
    notes?: string,
    routeContext?: Record<string, unknown>
  ) => {
    void logScanLearningEvent({
      scanSessionId,
      eventType,
      scanMode: null,
      routeContext: {
        screen: 'scan-result',
        intent: scanIntent,
        mode: incomingMode ?? null,
        flow: incomingFlow ?? null,
        binderId: incomingBinderId,
        ...routeContext,
      },
      candidates: buildLearningCandidates(cards),
      selectedCardId: card?.id ?? null,
      selectedSetId: card?.set_id ?? null,
      selectedCardName: card?.name ?? null,
      outcome: eventType,
      notes: notes ?? null,
    });
  };

  const cardToFeedbackIdentity = (card?: TCGCard | null) => card ? {
    stackrCardId: card.id,
    cardName: card.name,
    setId: card.set_id,
    collectorNumber: card.number,
    language: card.language ?? card.raw_data?.language ?? null,
    variant: card.scan_provider === COLLECTOR_OCR_PROVIDER ? null : selectedTcgVariant?.key ?? card.editionHint ?? card.rarity ?? null,
  } : null;

  const submitShadowPilotOutcome = async (
    action: RecognitionFeedbackAction | 'added_to_collection' | 'manual_search' | 'rescan',
    confirmedCard: TCGCard | null,
    source: 'scan_result' | 'feedback_panel' | 'manual_search' | 'collection_add'
  ) => {
    if (!internalShadowModePilotEnabled) return;
    const confirmedIdentity = cardToFeedbackIdentity(confirmedCard);
    const record = buildShadowModePilotRecordFromDiagnostics({
      diagnostics: scanDiagnostics,
      confirmedIdentity,
      userOutcome: {
        action,
        confirmedIdentity,
        confirmedAt: new Date().toISOString(),
        source,
      },
      appContext: {
        scanIntent,
        mode: incomingMode ?? null,
        flow: incomingFlow ?? null,
        listingMode: isListingMode,
        candidateCount: cards.length,
        client: scannerClientContext,
      },
    });
    if (!record) return;

    try {
      await submitShadowModePilotRecord(record);
    } catch (error) {
      console.warn(
        'Shadow-mode pilot record failed:',
        error instanceof Error ? error.message : String(error)
      );
    }
  };

  const getFeedbackVersions = () => {
    const providers = scanDiagnostics?.providers ?? [];
    const modelVersion = providers
      .map((provider: any) => provider?.modelVersion ?? provider?.signals?.modelVersion ?? provider?.topCandidate?.modelVersion)
      .find(Boolean) ?? null;
    const catalogueVersion = providers
      .map((provider: any) => provider?.catalogueVersion ?? provider?.signals?.catalogueVersion)
      .find(Boolean) ?? null;
    return {
      modelVersion: modelVersion ? String(modelVersion) : null,
      catalogueVersion: catalogueVersion ? String(catalogueVersion) : null,
    };
  };

  const buildFeedbackRecord = (
    action: RecognitionFeedbackAction,
    options: {
      predicted?: TCGCard | null;
      corrected?: TCGCard | null;
      correctedVariant?: string | null;
      missingCardDescription?: string | null;
    } = {}
  ) => {
    const versions = getFeedbackVersions();
    return createDeviceRecognitionFeedbackRecord({
      anonymousScanId: scanSessionId,
      action,
      predictedIdentity: cardToFeedbackIdentity(options.predicted ?? cards[0] ?? selectedCard),
      correctedIdentity: cardToFeedbackIdentity(options.corrected ?? null),
      correctedVariant: options.correctedVariant ?? null,
      missingCardDescription: options.missingCardDescription ?? null,
      topCandidateScores: cards.slice(0, 5).map((card, index) => ({
        canonicalCardId: card.id,
        rank: index + 1,
        confidence: getMatchConfidence(card),
        visualSimilarity: card.scan_visual_similarity ?? null,
        finalScore: card.scan_final_score ?? null,
        setId: card.set_id,
        collectorNumber: card.number,
      })),
      captureQuality: (scanDiagnostics?.image?.quality as Record<string, unknown>) ?? {},
      ocrEvidenceSummary: (getDiagnosticOcrValues(scanDiagnostics) as Record<string, unknown>) ?? {},
      modelVersion: versions.modelVersion,
      catalogueVersion: versions.catalogueVersion,
      physicalCardSessionId: scanSessionId,
      rectifiedImageUri: incomingRectifiedImageUri,
      rectifiedImageWidth: Number.isFinite(incomingRectifiedImageWidth) ? incomingRectifiedImageWidth : null,
      rectifiedImageHeight: Number.isFinite(incomingRectifiedImageHeight) ? incomingRectifiedImageHeight : null,
    });
  };

  const uploadFeedbackImage = async (record: RecognitionFeedbackRecord) => {
    if (feedbackUploadInFlightRef.current) return false;
    feedbackUploadInFlightRef.current = true;
    setFeedbackUploadRetrying(true);
    let retryRecord = record;
    let retainedLocally = false;
    try {
      const consented = grantRecognitionFeedbackImageConsent(record);
      const saved = await saveRecognitionFeedbackRecord(consented);
      retryRecord = saved.find((item) => item.localId === consented.localId) ?? consented;
      retainedLocally = Boolean(
        retryRecord.rectifiedImageUri?.includes(`/recognition-feedback/${retryRecord.localId}/`)
        || retryRecord.rectifiedImageUri?.startsWith('data:image/'),
      );
      const uploaded = await uploadRecognitionFeedbackRecord(retryRecord);
      if (uploaded.imageUploadStatus !== 'uploaded') {
        throw new Error('The card crop upload was not confirmed.');
      }
      setFeedbackUploadRetry(null);
      setFeedbackUploadConfirmed(true);
      return true;
    } catch (error: any) {
      setFeedbackUploadRetry({
        record: retryRecord,
        retainedLocally,
        message: error?.message ?? 'The image could not be uploaded right now.',
      });
      return false;
    } finally {
      feedbackUploadInFlightRef.current = false;
      setFeedbackUploadRetrying(false);
    }
  };

  const promptImageContribution = (record: RecognitionFeedbackRecord) => {
    if (!incomingRectifiedImageUri) return;
    const explanation = explainRecognitionFeedbackImageUpload();
    Alert.alert(
      explanation.title,
      explanation.body.join('\n\n'),
      [
        { text: explanation.declineLabel, style: 'cancel' },
        {
          text: explanation.uploadLabel,
          onPress: async () => {
            if (await uploadFeedbackImage(record)) {
              Alert.alert('Thanks', 'The rectified card crop was uploaded for internal review.');
            }
          },
        },
      ]
    );
  };

  const saveRecognitionFeedback = async (
    action: RecognitionFeedbackAction,
    options: {
      predicted?: TCGCard | null;
      corrected?: TCGCard | null;
      correctedVariant?: string | null;
      missingCardDescription?: string | null;
      promptForImage?: boolean;
      silent?: boolean;
    } = {}
  ) => {
    try {
      setFeedbackSaving(true);
      const record = buildFeedbackRecord(action, options);
      await saveRecognitionFeedbackRecord(record);
      void submitShadowPilotOutcome(
        action,
        options.corrected ?? (
          action === 'confirm_result' || action === 'variant_correction'
            ? options.predicted ?? selectedCard
            : null
        ),
        'feedback_panel'
      );
      if (options.promptForImage) {
        promptImageContribution(record);
      } else if (!options.silent) {
        Alert.alert('Feedback saved on this device', 'Your feedback is queued for review. It does not change scan matching automatically.');
      }
      return true;
    } catch (error: any) {
      if (!options.silent) Alert.alert('Could not save feedback', error?.message ?? 'Please try again.');
      return false;
    } finally {
      setFeedbackSaving(false);
    }
  };

  useEffect(() => {
    if (isListingMode || textReviewOnly) {
      bindersRequestRef.current += 1;
      setBinders([]);
      setSelectedBinderId(null);
      setBindersLoading(false);
      setBindersError(null);
      return;
    }

    const requestId = ++bindersRequestRef.current;
    setBindersLoading(true);
    setBindersError(null);
    fetchBinders().then((data) => {
      if (requestId !== bindersRequestRef.current) return;
      setBinders(
        data.map((b) => ({
          id: b.id,
          name: b.name,
          color: b.color,
          cover_key: b.cover_key ?? null,
        }))
      );
      if (incomingBinderId && data.some((binder) => binder.id === incomingBinderId)) {
        setSelectedBinderId(incomingBinderId);
      }
    }).catch((error) => {
      if (requestId !== bindersRequestRef.current) return;
      setBinders([]);
      setBindersError(error instanceof Error ? error.message : 'Binders could not be loaded.');
    }).finally(() => {
      if (requestId === bindersRequestRef.current) setBindersLoading(false);
    });
    return () => {
      if (bindersRequestRef.current === requestId) bindersRequestRef.current += 1;
    };
  }, [bindersReloadToken, incomingBinderId, isListingMode, textReviewOnly]);

  useEffect(() => {
    priceRequestRef.current += 1;
    setSelectedVariantKey(null);
    setTcgVariants([]);
    setEbayPrice(null);
    setTcgPrice(null);
    setTcgPriceSource(null);
  }, [selectedCard?.id]);

  useEffect(() => {
    if (!selectedCard || !APP_CAPABILITIES.cardValuation || selectedNeedsTextReview) {
      priceRequestRef.current += 1;
      setEbayPrice(null);
      setTcgPrice(null);
      setTcgPriceSource(null);
      setEbayLoading(false);
      setTcgLoading(false);
      return undefined;
    }
    const requestId = ++priceRequestRef.current;

    const run = async () => {
      try {
        setEbayLoading(true);
        setTcgLoading(true);
        setEbayPrice(null);
        setTcgPrice(null);
        setTcgPriceSource(null);

        const result = await fetchStackrPrice(selectedCard.id, {
          productType: 'raw_card',
          currency: 'GBP',
        });
        if (requestId !== priceRequestRef.current) return;
        if (!result) return;
        const { price, resolved } = result;
        const variants = resolved.card.variants.map((variant) => ({
          key: variant.variantCode,
          label: variant.variantLabel ?? variant.variantCode,
          // cardPrice is resolved for one exact variant. Do not imply its
          // estimate applies to the other finish chips.
          priceUsd: variant.variantId === resolved.variantId ? price.estimates.central : null,
          editionHint: getEditionHintForVariantKey(variant.variantCode),
        }));
        setTcgVariants(variants);

        const resolvedVariantKey = resolved.card.variants.find((variant) => variant.variantId === resolved.variantId)?.variantCode ?? null;
        const selectedVariantMatchesResponse = !selectedVariantKey || selectedVariantKey === resolvedVariantKey;
        setEbayPrice(selectedVariantMatchesResponse ? {
          low: price.estimates.low,
          average: price.estimates.central,
          high: price.estimates.high,
        } : null);
        setTcgPrice(selectedVariantMatchesResponse ? price.estimates.central : null);
        setTcgPriceSource(selectedVariantMatchesResponse
          ? `Stackr market - ${price.status.replace(/_/g, ' ')}${price.fallbackEstimate != null || price.quoteScope === 'printing_level' ? ' · General estimate' : ''}`
          : null);

        const nextVariantKey = selectedVariantKey && variants.some((variant) => variant.key === selectedVariantKey)
          ? selectedVariantKey
          : resolved.card.variants.find((variant) => variant.variantId === resolved.variantId)?.variantCode
            ?? pickDefaultVariantKey(variants, selectedCard.editionHint);
        if (nextVariantKey !== selectedVariantKey) setSelectedVariantKey(nextVariantKey);
      } catch (error) {
        if (requestId !== priceRequestRef.current) return;
        console.log('Stackr market lookup failed:', error);
        setEbayPrice(null);
        setTcgPrice(null);
        setTcgPriceSource(null);
      } finally {
        if (requestId !== priceRequestRef.current) return;
        setEbayLoading(false);
        setTcgLoading(false);
      }
    };

    void run();
    return () => { priceRequestRef.current += 1; };
  }, [selectedCard, selectedNeedsTextReview, selectedTcgVariant?.label, selectedTcgVariant?.editionHint, selectedVariantKey]);

  const handleAddToBinder = async () => {
    if (selectedCard?.scan_provider === COLLECTOR_OCR_PROVIDER) {
      await openCollectionReview();
      return;
    }
    if (!selectedBinderId || !selectedCard || adding || added) return;

    try {
      setAdding(true);
      const databaseStartedAt = Date.now();
      const cards = [{
        cardId: selectedCard.id,
        setId: selectedCard.set_id,
        quantity: 1,
        cardName: selectedCard.name,
        cardNumber: selectedCard.number,
        imageUrl: selectedCard.image_small,
        setName: selectedCard.set_name,
        language: selectedCard.language ?? selectedCard.raw_data?.language ?? null,
      }];
      const sourceSessionId = `${scanSessionId}:add:${selectedTcgVariant?.key ?? 'default'}`;
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error('Sign in before adding this card to your binder.');
      const selectedBinder = await fetchBinderById(selectedBinderId);
      const selectedLanguage = normalizePokemonCardLanguage(selectedCard.language ?? selectedCard.raw_data?.language ?? selectedBinder?.language ?? 'en');
      const { data: sameCardRows, error: sameCardRowsError } = await supabase.from('binder_cards')
        .select('set_id, language, condition').eq('binder_id', selectedBinderId).eq('card_id', selectedCard.id);
      if (sameCardRowsError) throw sameCardRowsError;
      const existingCard = sameCardRows?.find((row) => (
        row.set_id === selectedCard.set_id
        && normalizePokemonCardLanguage(row.language ?? selectedBinder?.language ?? 'en') === selectedLanguage
      ));
      const saved = await saveScanCollectionVariant({
        ownerUserId: user.id,
        sourceSessionId,
        binderId: selectedBinderId,
        cards,
        variant: selectedTcgVariant?.key ? {
          userId: user.id,
          cardId: selectedCard.id,
          setId: selectedCard.set_id,
          variant: selectedTcgVariant.key,
          condition: existingCard?.condition || selectedBinder?.default_condition || 'Near Mint',
          gradeCompany: '',
          grade: '',
        } : null,
      });
      const databaseSaveMs = Date.now() - databaseStartedAt;
      setAdded(true);
      await logResultFeedback('added_to_binder', selectedCard, undefined, {
        analytics: buildResultAnalytics({
          card: selectedCard,
          databaseSaveMs,
          matchSource: 'manual',
        }),
      });
      await submitShadowPilotOutcome('added_to_collection', selectedCard, 'collection_add');
      Alert.alert('✅ Added!', `${selectedCard.name} has been added to your binder.${saved.batch.activityFailures ? ' Its history entry could not be recorded. Open saved work in Scan to finish history without adding another copy.' : ''}`, [{ text: 'OK' }]);
    } catch (error: any) {
      Alert.alert('Error', error?.message ?? 'Could not add card.');
    } finally {
      setAdding(false);
    }
  };

  const openManualFallback = () => {
    const predicted = rejectedPrediction ?? selectedCard ?? cards[0] ?? null;
    void logResultFeedback('manual_search', predicted, 'User opened manual search from scan result.', {
      correction: buildCorrectionContext(predicted, null),
      analytics: buildResultAnalytics({
        card: predicted,
        manualCorrection: Boolean(predicted),
        matchSource: 'manual',
      }),
    });
    void submitShadowPilotOutcome('manual_search', null, 'manual_search');

    if (isListingMode) {
      router.replace({
        pathname: '/listing/new',
        params: {
          listingAction: 'manual',
          type: scanIntentConfig.itemType,
          ...(incomingQuery ? { q: incomingQuery } : {}),
        },
      } as any);
      return;
    }

    router.replace('/(tabs)/search' as any);
  };

  const handleSelectForListing = async () => {
    if (!selectedCard || adding) return;

    try {
      setAdding(true);
      await logResultFeedback(
        'candidate_selected',
        selectedCard,
        'User selected the scan match for a listing.',
        {
          listingAction: 'selected_for_listing',
          analytics: buildResultAnalytics({
            card: selectedCard,
            matchSource: 'manual',
          }),
        }
      );
      await submitShadowPilotOutcome('added_to_collection', selectedCard, 'scan_result');

      const editionHint = selectedTcgVariant?.editionHint ?? selectedCard.editionHint ?? null;
      router.replace({
        pathname: '/listing/new',
        params: {
          cardId: selectedCard.id,
          setId: selectedCard.set_id,
          type: scanIntentConfig.itemType,
          ...(editionHint ? { editionHint } : {}),
        },
      } as any);
    } finally {
      setAdding(false);
    }
  };

  const handleNoneCorrect = async () => {
    const predicted = rejectedPrediction ?? selectedCard ?? cards[0] ?? null;
    await logResultFeedback('none_correct', null, 'User rejected all scan candidates.', {
      correction: buildCorrectionContext(predicted, null),
      analytics: buildResultAnalytics({
        card: predicted,
        manualCorrection: true,
        matchSource: 'manual',
      }),
    });
    await saveRecognitionFeedback('missing_card', {
      predicted,
      missingCardDescription: incomingQuery ?? predicted?.name ?? null,
      silent: true,
    });
    router.replace({
      pathname: '/scan',
      params: {
        reason: 'none_correct',
        scanMode: 'manual',
        intent: scanIntent,
        ...(incomingMode ? { mode: incomingMode } : {}),
        ...(incomingFlow ? { flow: incomingFlow } : {}),
        ...(incomingQuery ? { q: incomingQuery } : {}),
        ...(incomingBinderId ? { binderId: incomingBinderId } : {}),
        type: scanIntentConfig.itemType,
      },
    } as any);
  };

  const handleIncorrectMatch = async () => {
    if (!selectedCard) return;

    const candidateRank = cards.findIndex((card) => card.id === selectedCard.id);
    setRejectedPrediction(selectedCard);
    setSelectedCard(null);
    void logResultFeedback(
      'match_incorrect',
      selectedCard,
      'User marked the selected scan match as incorrect.',
      {
        feedbackAction: 'selected_match_incorrect',
        rejectedCardId: selectedCard.id,
        rejectedSetId: selectedCard.set_id,
        rejectedCardName: selectedCard.name,
        rejectedConfidence: getMatchConfidence(selectedCard),
        candidateRank: candidateRank >= 0 ? candidateRank + 1 : null,
        correction: buildCorrectionContext(selectedCard, null),
        analytics: buildResultAnalytics({
          card: selectedCard,
          manualCorrection: true,
          matchSource: 'manual',
        }),
      }
    );
    const saved = await saveRecognitionFeedback('manual_correction', {
      predicted: selectedCard,
      corrected: null,
      silent: true,
    });

    Alert.alert(
      saved ? 'Feedback saved on this device' : 'Match rejected',
      saved
        ? 'Your rejection is queued for review. It does not change scan matching automatically.'
        : 'The match is no longer selected. Feedback could not be saved on this device; you can still search for the correct card.',
      [
        cards.length > 1
          ? { text: 'Choose another match', onPress: () => setSelectedCard(null) }
          : { text: isListingMode ? 'Add manually' : 'Search manually', onPress: openManualFallback },
        { text: 'Stay here', style: 'cancel' },
      ]
    );
  };

  const handleToggleChase = async () => {
    if (!APP_CAPABILITIES.commerce || !trade || !selectedCard || chaseSaving) return;

    try {
      setChaseSaving(true);
      await trade.toggleWishlistCard(selectedCard.id, selectedCard.set_id);
    } catch (error: any) {
      Alert.alert('Could not update Chase', error?.message ?? 'Please try again.');
    } finally {
      setChaseSaving(false);
    }
  };

  const handleManualCorrectionFeedback = async () => {
    const predicted = rejectedPrediction ?? selectedCard ?? cards[0] ?? null;
    await saveRecognitionFeedback('manual_correction', {
      predicted,
      silent: true,
    });
    openManualFallback();
  };

  const handleConfirmRecognitionFeedback = async () => {
    if (!selectedCard) return;
    await saveRecognitionFeedback('confirm_result', {
      predicted: selectedCard,
      corrected: selectedCard,
      promptForImage: Boolean(incomingRectifiedImageUri),
    });
  };

  const handleVariantCorrectionFeedback = async () => {
    if (!selectedCard) return;
    if (selectedNeedsTextReview) { openCardDetailsReview(); return; }
    const variant = selectedTcgVariant?.key
      ?? selectedCard.editionHint
      ?? selectedCard.rarity
      ?? null;
    await saveRecognitionFeedback('variant_correction', {
      predicted: selectedCard,
      corrected: selectedCard,
      correctedVariant: variant,
      promptForImage: Boolean(incomingRectifiedImageUri),
    });
  };

  const handleMissingCardFeedback = async () => {
    await saveRecognitionFeedback('missing_card', {
      predicted: selectedCard ?? cards[0] ?? null,
      missingCardDescription: incomingQuery ?? selectedCard?.name ?? cards[0]?.name ?? null,
      promptForImage: Boolean(incomingRectifiedImageUri),
    });
  };

  const handleBadScanFeedback = async () => {
    await saveRecognitionFeedback('bad_scan', {
      predicted: selectedCard ?? cards[0] ?? null,
      promptForImage: Boolean(incomingRectifiedImageUri),
    });
  };

  const handleScanAnother = () => {
    void logResultFeedback('rescan', selectedCard, 'User started another scan from scan result.', {
      analytics: buildResultAnalytics({
        card: selectedCard,
        matchSource: 'manual',
        rescan: true,
      }),
    });
    void submitShadowPilotOutcome('rescan', null, 'scan_result');
    router.replace({
      pathname: '/scan',
      params: {
        mode: incomingMode ?? (isListingMode ? 'listing' : 'market'),
        intent: scanIntent,
        ...(incomingFlow ? { flow: incomingFlow } : {}),
        ...(incomingQuery ? { q: incomingQuery } : {}),
        ...(incomingBinderId ? { binderId: incomingBinderId } : {}),
        type: scanIntentConfig.itemType,
      },
    } as any);
  };

  // ===============================
  // RENDER CARD OPTION
  // ===============================

  const renderCardOption = ({ item }: { item: TCGCard }) => {
    const selected = selectedCard?.id === item.id;

    return (
      <TouchableOpacity
        onPress={() => {
          const predicted = rejectedPrediction;
          const isCorrection = Boolean(predicted && predicted.id !== item.id);
          setSelectedCard(item);
          setAdded(false);
          if (isCorrection) setRejectedPrediction(null);
          void logResultFeedback(
            'candidate_selected',
            item,
            isCorrection ? 'User selected a corrected scan match.' : undefined,
            {
              ...(isCorrection ? { correction: buildCorrectionContext(predicted, item) } : {}),
              analytics: buildResultAnalytics({
                card: item,
                manualCorrection: isCorrection,
                matchSource: 'manual',
              }),
            }
          );
          if (cards.length > 1) {
            void saveRecognitionFeedback('choose_candidate', {
              predicted: predicted ?? cards[0] ?? null,
              corrected: item,
              silent: true,
            });
          }
        }}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={`Select ${item.name}, ${item.set_name}, number ${item.number}`}
      >
        <PremiumCard selected={selected} style={{ marginBottom: 8, padding: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 52, height: 72, borderRadius: 8, overflow: 'hidden', backgroundColor: theme.colors.surface }}>
              {item.image_small ? (
                <EditionAwareCardImage
                  uri={item.image_small}
                  cardId={item.id}
                  rawData={item.raw_data}
                  editionHint={item.editionHint}
                  sourceSize="small"
                  style={{ width: '100%', height: '100%', borderRadius: 8 }}
                  resizeMode="contain"
                />
              ) : null}
              <RaritySymbol
                rarity={item.rarity}
                size={12}
                style={RARITY_SYMBOL_CARD_OVERLAY}
              />
            </View>

            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                <Text style={{ color: theme.colors.text, fontWeight: '900', fontSize: 14, flex: 1 }} numberOfLines={1}>
                  {item.name}
                </Text>
                {selected ? <TrustBadge label="Selected" icon="checkmark-circle-outline" tone="green" /> : null}
              </View>
              <Text style={{ color: theme.colors.textSoft, fontSize: 12, marginTop: 3, fontWeight: '700' }}>
                {item.set_name} - #{item.number}{getEditionLabel(item) ? ` - ${getEditionLabel(item)}` : ''}
              </Text>
              {localQuickScanExperienceEnabled ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                  {(localQuickScanDifferences[item.id] ?? []).slice(0, 3).map((label) => (
                    <TrustBadge key={`${item.id}-${label}`} label={label} icon="layers-outline" tone="neutral" />
                  ))}
                </View>
              ) : null}
              <Text style={{ color: theme.colors.textSoft, fontSize: 10, marginTop: 2 }}>
                {item.release_date}
              </Text>
            </View>
          </View>
        </PremiumCard>
      </TouchableOpacity>
    );
  };

  // ===============================
  // MAIN RENDER
  // ===============================

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: theme.colors.bg }}>
      <Stack.Screen
        options={{
          headerShown: false,
        }}
      />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingTop: 16, paddingBottom: 60 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 }}>
          <StackrBackButton onPress={() => router.back()} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: '900' }}>
              Scan result
            </Text>
            <Text style={{ color: theme.colors.textSoft, fontSize: 12, fontWeight: '700', marginTop: 1 }}>
              {isListingMode ? scanIntentConfig.resultHelp : 'Check the card, language, and number before choosing a binder.'}
            </Text>
          </View>
        </View>

        <PremiumCard style={{ marginBottom: 2, padding: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
            <StackrCardActionIcon
              source={cards.length === 1 ? stackrIcons.scanCard : stackrIcons.searchCard}
              frameSize={48}
              artworkSize={38}
              accessibilityLabel={cards.length === 1 ? 'Scan result' : 'Scan match choices'}
              style={{
                borderRadius: 16,
                backgroundColor: theme.colors.surface,
                borderWidth: 1,
                borderColor: theme.colors.border,
              }}
            />
            <View style={{ flex: 1 }}>
              <Text variant="pageTitle" style={{ color: theme.colors.text, fontSize: 22, lineHeight: 27 }}>
                {textReviewOnly ? 'Review possible matches' : cards.length === 1 ? scanIntentConfig.resultTitle : `${cards.length} matches`}
              </Text>
              <Text variant="support" style={{ color: theme.colors.textSoft, fontSize: 12, lineHeight: 16, marginTop: 3 }}>
                {cards.length === 1
                  ? isListingMode
                    ? scanIntentConfig.resultHelp
                    : 'Review the details before saving it.'
                  : 'Choose the version that matches your physical card.'}
              </Text>
            </View>
          </View>

          {selectedCard ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 10 }}>
            <ResultStatusPill
              label={selectedLocalQuickScanStatus
                ? selectedLocalQuickScanStatus.confidenceLabel
                : selectedMatchConfidence != null
                  ? `${selectedMatchConfidence}% confidence`
                  : 'Review match'}
              tone={selectedLocalQuickScanStatus?.confidenceStatus === 'ready' || (!selectedLocalQuickScanStatus && (selectedMatchConfidence ?? 0) >= 82) ? 'green' : 'purple'}
            />
            {getEditionLabel(selectedCard) ? <TrustBadge label={getEditionLabel(selectedCard) ?? ''} icon="layers-outline" tone="purple" /> : null}
            <TouchableOpacity
              onPress={handleIncorrectMatch}
              accessibilityRole="button"
              accessibilityLabel="Reject selected match"
              style={{
                alignSelf: 'flex-start',
                minHeight: 28,
                borderRadius: 999,
                paddingHorizontal: 11,
                paddingVertical: 6,
                backgroundColor: theme.colors.surface,
                borderWidth: 1,
                borderColor: theme.colors.border,
              }}
            >
              <Text style={{ color: theme.colors.textSoft, fontSize: 12, lineHeight: 15, fontWeight: '900' }}>
                This match is not correct
              </Text>
            </TouchableOpacity>
          </View>
          ) : null}
        </PremiumCard>

        {/* If multiple results — show list to pick from */}
        {typeof __DEV__ !== 'undefined' && __DEV__ && scanDiagnostics ? (
          <TouchableOpacity
            onPress={() => router.push({
              pathname: '/scan/diagnostics',
              params: { scanSessionId },
            } as any)}
            style={{
              marginTop: 10,
              minHeight: 42,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ color: theme.colors.primary, fontSize: 13, fontWeight: '900' }}>
              View recognition diagnostics
            </Text>
          </TouchableOpacity>
        ) : null}

        {(cards.length > 1 || textReviewOnly) && (
          <PremiumCard style={{ marginTop: 16, marginBottom: 16 }}>
            <Text style={{ color: theme.colors.text, fontWeight: '900', fontSize: 16, marginBottom: 12 }}>
              {localQuickScanExperienceEnabled
                ? `Review ${localQuickScanCandidateSummaries.length} closest matches`
                : 'Likely matches'}
            </Text>
            <Text style={{ color: theme.colors.textSoft, fontWeight: '700', fontSize: 12, lineHeight: 17, marginTop: -6, marginBottom: 12 }}>
              Pick the exact printing, or tell Stackr none of these are right.
            </Text>

            <FlatList
              data={cards}
              keyExtractor={(item) => item.id}
              renderItem={renderCardOption}
              scrollEnabled={false}
            />
            <TouchableOpacity
              onPress={handleNoneCorrect}
              style={{
                marginTop: 4,
                minHeight: 46,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: theme.colors.primary, fontSize: 13, fontWeight: '900' }}>
                None of these are right
              </Text>
            </TouchableOpacity>
          </PremiumCard>
        )}

        {/* Selected card details */}
        {selectedCard && (
          <>
            {/* Card image */}
            <PremiumCard style={{ alignItems: 'center', marginTop: 16, marginBottom: 16, paddingVertical: 18 }}>
              <TouchableOpacity
                  activeOpacity={0.9}
                  disabled={!selectedCard.image_large && !selectedCard.image_small}
                  onPress={() => inspectCard({
                    source: 'catalogue',
                    card: { id: selectedCard.raw_data?.stackr?.cardId ?? selectedCard.id,
                      name: selectedCard.name, setId: selectedCard.set_id,
                      language: selectedCard.language, raw_data: selectedCard.raw_data },
                    imageUri: getEditionVariantImageUrl(selectedCard.raw_data, selectedTcgVariant?.editionHint ?? selectedCard.editionHint, 'small') ?? selectedCard.image_small ?? selectedCard.image_large ?? '',
                    fullImageUri: getEditionVariantImageUrl(selectedCard.raw_data, selectedTcgVariant?.editionHint ?? selectedCard.editionHint, 'large') ?? selectedCard.image_large ?? selectedCard.image_small ?? '',
                    selectedVariantId: showcaseVariantId(selectedCard.raw_data, { variant: selectedVariantKey, edition: selectedTcgVariant?.editionHint ?? selectedCard.editionHint }),
                    subtitle: [selectedCard.set_name, selectedTcgVariant?.label,
                      (selectedTcgVariant?.editionHint ?? selectedCard.editionHint) && !getEditionVariantImageUrl(selectedCard.raw_data, selectedTcgVariant?.editionHint ?? selectedCard.editionHint, 'large') ? 'Reference artwork' : null].filter(Boolean).join(' · '),
                  })}
                  style={{ width: 220, height: 220 / stackrCardImageSizes.cardAspectRatio }}
                  accessibilityLabel={`Open ${selectedCard.name} in Showcase`}
                >
                  <View style={{ width: '100%', height: '100%' }}>
                    <EditionAwareCardImage
                      uri={selectedCard.image_small}
                      fullUri={selectedCard.image_large}
                      cardId={selectedCard.id}
                      rawData={selectedCard.raw_data}
                      editionHint={selectedTcgVariant?.editionHint ?? selectedCard.editionHint}
                      sourceSize="large"
                      cropToCard
                      style={{ width: '100%', height: '100%' }}
                      resizeMode="contain"
                      fallback={(
                        <StackrCardArtworkFallback
                          name={selectedCard.name}
                          setName={selectedCard.set_name}
                          number={selectedCard.number}
                          language={selectedCard.language}
                        />
                      )}
                    />
                    <RaritySymbol
                      rarity={selectedCard.rarity}
                      size={18}
                      style={RARITY_SYMBOL_CARD_OVERLAY}
                    />
                  </View>
                </TouchableOpacity>
              <Text variant="support" style={{ color: theme.colors.textSoft, marginTop: 13, fontSize: 12, lineHeight: 16, fontWeight: '700' }}>
                Tap the card to open Showcase.
              </Text>
              <View style={{ marginTop: 14, width: '100%' }}>
                {selectedLocalQuickScanStatus ? (
                  <ResultStatusPill
                    label={selectedLocalQuickScanStatus.confidenceLabel}
                    tone={selectedLocalQuickScanStatus.confidenceStatus === 'ready' ? 'green' : 'purple'}
                  />
                ) : selectedMatchConfidence != null ? (
                  <ProgressBadge value={selectedMatchConfidence} label="Match confidence" />
                ) : (
                  <Text style={{ color: theme.colors.textSoft, fontSize: 12, fontWeight: '800', textAlign: 'center' }}>
                    Review this match before saving.
                  </Text>
                )}
              </View>
            </PremiumCard>

            {/* Card info */}
            <PremiumCard style={{ marginBottom: 14 }}>
              <StackrCardIdentity
                name={selectedCard.name}
                setName={selectedCard.set_name}
                number={selectedCard.number}
                edition={getEditionLabel(selectedCard)}
                size="compact"
                style={{ marginBottom: 8 }}
              />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 8 }}>
                <TrustBadge label={`No. ${selectedCard.number}`} icon="pricetag-outline" tone="purple" />
                <TrustBadge label={COLLECTOR_SCAN_LANGUAGES.find((entry) => entry.code === normalizePokemonCardLanguage(selectedCard.language))?.label ?? 'Language unknown'} icon="language-outline" tone="neutral" />
                <TrustBadge label={selectedCard.release_date || 'Release unknown'} icon="calendar-outline" tone="neutral" />
              </View>
              {selectedNeedsTextReview ? (
                <Text style={{ color: theme.colors.textSoft, fontSize: 13, lineHeight: 18, marginTop: 12 }}>
                  Text found this possible match. Check its artwork and printed number. Finish, edition, condition, and grade have not been identified. Collection review lets you confirm the printing, binder, and quantity before adding anything.
                </Text>
              ) : null}

              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                <TouchableOpacity
                  onPress={openCardDetailsReview}
                  accessibilityRole="button"
                  accessibilityLabel="Open selected card details"
                  style={{
                    flex: 1,
                    minHeight: 46,
                    backgroundColor: theme.colors.surface,
                    borderRadius: 12,
                    paddingVertical: 10,
                    paddingHorizontal: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                  }}
                >
                  <Text style={{ color: theme.colors.primary, fontWeight: '900', fontSize: 13 }} numberOfLines={1}>
                    Card details
                  </Text>
                </TouchableOpacity>
                {APP_CAPABILITIES.commerce && trade ? <TouchableOpacity
                  onPress={handleToggleChase}
                  disabled={chaseSaving}
                  style={{
                    flex: 1,
                    minHeight: 46,
                    backgroundColor: selectedIsChase ? theme.colors.primary + '14' : theme.colors.surface,
                    borderRadius: 12,
                    paddingVertical: 10,
                    paddingHorizontal: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexDirection: 'row',
                    gap: 7,
                    borderWidth: 1,
                    borderColor: selectedIsChase ? theme.colors.primary : theme.colors.border,
                    opacity: chaseSaving ? 0.65 : 1,
                  }}
                >
                  {chaseSaving ? (
                    <ActivityIndicator size="small" color={theme.colors.primary} />
                  ) : (
                    <StackrFunctionalIcon source={stackrIcons.chase} style={{ width: 20, height: 20 }} resizeMode="contain" />
                  )}
                  <Text style={{ color: theme.colors.primary, fontWeight: '900', fontSize: 13 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
                    {selectedIsChase ? 'Remove Chase' : 'Add to Chase'}
                  </Text>
                </TouchableOpacity> : null}
              </View>
            </PremiumCard>

            {APP_CAPABILITIES.collectorScanning && selectedNeedsTextReview ? (
              <ScanCardValuation
                card={selectedCard}
                userId={activeUser?.id ?? null}
                active={isFocused && !authLoading && !authError}
                onSignIn={() => router.push('/(auth)/login' as any)}
              />
            ) : null}

            <PremiumCard style={{ marginBottom: 14 }}>
              <Text style={{ color: theme.colors.text, fontSize: 16, lineHeight: 20, fontWeight: '900', marginBottom: 4 }}>
                Recognition feedback
              </Text>
              <Text style={{ color: theme.colors.textSoft, fontSize: 12, lineHeight: 17, fontWeight: '700', marginBottom: 12 }}>
                Corrections stay review-gated. Card images upload only if you opt in.
              </Text>
              {feedbackUploadConfirmed ? <Text style={{ color: '#10B981', fontSize: 12, fontWeight: '800', marginBottom: 10 }}>Image uploaded for internal review.</Text> : null}
              {feedbackUploadRetry ? (
                <View style={{ marginBottom: 12, padding: 10, borderRadius: 10, backgroundColor: theme.colors.surface }}>
                  <Text style={{ color: theme.colors.textSoft, fontSize: 12, lineHeight: 17 }}>{feedbackUploadRetry.retainedLocally ? 'The opted-in crop is saved only on this device until a retry succeeds.' : 'The crop could not be saved for later. Keep this screen open while you retry.'} {feedbackUploadRetry.message}</Text>
                  <TouchableOpacity accessibilityRole="button" disabled={feedbackUploadRetrying} accessibilityState={{ busy: feedbackUploadRetrying }} onPress={() => { void uploadFeedbackImage(feedbackUploadRetry.record); }} style={{ alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center', paddingHorizontal: 12, marginTop: 8, borderRadius: 10, borderWidth: 1, borderColor: theme.colors.primary }}>
                    <Text style={{ color: theme.colors.primary, fontWeight: '800' }}>{feedbackUploadRetrying ? 'Retrying…' : 'Retry upload'}</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <TouchableOpacity
                  onPress={handleConfirmRecognitionFeedback}
                  disabled={feedbackSaving}
                  accessibilityRole="button"
                  accessibilityLabel="Confirm recognition result"
                  style={{
                    flexGrow: 1,
                    minWidth: 132,
                    minHeight: 42,
                    borderRadius: 12,
                    backgroundColor: theme.colors.primary,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 12,
                    opacity: feedbackSaving ? 0.6 : 1,
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '900' }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76}>
                    Confirm result
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleManualCorrectionFeedback}
                  disabled={feedbackSaving}
                  accessibilityRole="button"
                  accessibilityLabel="Manually correct the card"
                  style={{
                    flexGrow: 1,
                    minWidth: 132,
                    minHeight: 42,
                    borderRadius: 12,
                    backgroundColor: theme.colors.surface,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 12,
                    opacity: feedbackSaving ? 0.6 : 1,
                  }}
                >
                  <Text style={{ color: theme.colors.primary, fontSize: 12, fontWeight: '900' }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76}>
                    Manual correction
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleVariantCorrectionFeedback}
                  disabled={feedbackSaving}
                  accessibilityRole="button"
                  accessibilityLabel={selectedNeedsTextReview ? 'Review card finish in details' : 'Correct the card variant'}
                  style={{
                    flexGrow: 1,
                    minWidth: 132,
                    minHeight: 42,
                    borderRadius: 12,
                    backgroundColor: theme.colors.surface,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 12,
                    opacity: feedbackSaving ? 0.6 : 1,
                  }}
                >
                  <Text style={{ color: theme.colors.primary, fontSize: 12, fontWeight: '900' }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76}>
                    {selectedNeedsTextReview ? 'Review finish' : 'Correct variant'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleMissingCardFeedback}
                  disabled={feedbackSaving}
                  accessibilityRole="button"
                  accessibilityLabel="Report that the card is missing"
                  style={{
                    flexGrow: 1,
                    minWidth: 132,
                    minHeight: 42,
                    borderRadius: 12,
                    backgroundColor: theme.colors.surface,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 12,
                    opacity: feedbackSaving ? 0.6 : 1,
                  }}
                >
                  <Text style={{ color: theme.colors.primary, fontSize: 12, fontWeight: '900' }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76}>
                    Missing card
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleBadScanFeedback}
                  disabled={feedbackSaving}
                  accessibilityRole="button"
                  accessibilityLabel="Report a bad scan"
                  style={{
                    flexGrow: 1,
                    minWidth: 132,
                    minHeight: 42,
                    borderRadius: 12,
                    backgroundColor: theme.colors.surface,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 12,
                    opacity: feedbackSaving ? 0.6 : 1,
                  }}
                >
                  <Text style={{ color: theme.colors.primary, fontSize: 12, fontWeight: '900' }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76}>
                    Bad scan
                  </Text>
                </TouchableOpacity>
              </View>
            </PremiumCard>

            {/* Provider-neutral Stackr market range */}
            {APP_CAPABILITIES.cardValuation && !selectedNeedsTextReview ? <>
            <View style={{
              backgroundColor: theme.colors.card,
              borderRadius: 18, padding: 16,
              borderWidth: 1, borderColor: theme.colors.border,
              marginBottom: 14,
            }}>
              <Text style={{ color: theme.colors.text, fontSize: 16, lineHeight: 20, fontWeight: '900', marginBottom: 3 }}>
                Market range
              </Text>
              <Text style={{ color: theme.colors.textSoft, fontSize: 11, lineHeight: 15, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.7, marginBottom: 12 }}>
                STACKR MARKET - GBP
              </Text>

              {ebayLoading ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <ActivityIndicator size="small" color={theme.colors.primary} />
                  <Text style={{ color: theme.colors.textSoft, fontSize: 13 }}>
                    Fetching live prices...
                  </Text>
                </View>
              ) : ebayPrice ? (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1, backgroundColor: theme.colors.surface, borderRadius: 10, padding: 10, borderWidth: 1, borderColor: theme.colors.border }}>
                    <Text style={{ color: theme.colors.textSoft, fontSize: 11, textAlign: 'center', marginBottom: 4 }}>Low</Text>
                    <Text style={{ color: theme.colors.text, fontWeight: '900', textAlign: 'center' }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.68}>
                      {ebayPrice.low != null ? `£${ebayPrice.low.toFixed(2)}` : '--'}
                    </Text>
                  </View>
                  <View style={{ flex: 1, backgroundColor: theme.colors.primary + '18', borderRadius: 10, padding: 10, borderWidth: 1, borderColor: theme.colors.primary }}>
                    <Text style={{ color: theme.colors.textSoft, fontSize: 11, textAlign: 'center', marginBottom: 4 }}>Avg</Text>
                    <Text style={{ color: theme.colors.primary, fontWeight: '900', textAlign: 'center', fontSize: 15 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.62}>
                      {ebayPrice.average != null ? `£${ebayPrice.average.toFixed(2)}` : '--'}
                    </Text>
                  </View>
                  <View style={{ flex: 1, backgroundColor: theme.colors.surface, borderRadius: 10, padding: 10, borderWidth: 1, borderColor: theme.colors.border }}>
                    <Text style={{ color: theme.colors.textSoft, fontSize: 11, textAlign: 'center', marginBottom: 4 }}>High</Text>
                    <Text style={{ color: theme.colors.text, fontWeight: '900', textAlign: 'center' }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.68}>
                      {ebayPrice.high != null ? `£${ebayPrice.high.toFixed(2)}` : '--'}
                    </Text>
                  </View>
                </View>
              ) : (
                <Text style={{ color: theme.colors.textSoft, fontSize: 13 }}>
                  Market evidence is not yet available
                </Text>
              )}
            </View>

            {/* Provider-neutral Stackr central estimate */}
            <View style={{
              backgroundColor: theme.colors.card,
              borderRadius: 18, padding: 16,
              borderWidth: 1, borderColor: theme.colors.border,
              marginBottom: 14,
            }}>
              <Text style={{ color: theme.colors.text, fontSize: 16, lineHeight: 20, fontWeight: '900', marginBottom: 3 }}>
                Central estimate
              </Text>
              <Text style={{ color: theme.colors.textSoft, fontSize: 11, lineHeight: 15, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.7, marginBottom: 12 }}>
                STACKR MARKET - GBP{getEditionLabel(selectedCard) ? ` - ${getEditionLabel(selectedCard)}` : ''}
              </Text>

              {tcgVariants.length > 1 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, paddingBottom: 8 }}
                  style={{ marginBottom: 10 }}
                >
                  {tcgVariants.map((variant) => {
                    const selected = selectedVariantKey === variant.key;
                    return (
                      <TouchableOpacity
                        key={variant.key}
                        onPress={() => setSelectedVariantKey(variant.key)}
                        style={{
                          paddingHorizontal: 12,
                          paddingVertical: 9,
                          borderRadius: 12,
                          backgroundColor: selected ? theme.colors.primary : theme.colors.surface,
                          borderWidth: 1,
                          borderColor: selected ? theme.colors.primary : theme.colors.border,
                        }}
                      >
                        <Text style={{ color: selected ? '#FFFFFF' : theme.colors.text, fontWeight: '900', fontSize: 12 }}>
                          {variant.label}
                        </Text>
                        <Text style={{ color: selected ? 'rgba(255,255,255,0.8)' : theme.colors.textSoft, fontWeight: '800', fontSize: 10, marginTop: 2, textAlign: 'center' }}>
                          {variant.priceUsd == null ? 'No variant estimate' : formatTcgGbp(variant.priceUsd)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

              {tcgLoading ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <ActivityIndicator size="small" color={theme.colors.primary} />
                  <Text style={{ color: theme.colors.textSoft, fontSize: 13 }}>
                    Fetching market evidence...
                  </Text>
                </View>
              ) : tcgPrice ? (
                <View style={{ alignItems: 'center' }}>
                  <Text style={{ color: theme.colors.text, fontWeight: '900', fontSize: 18, lineHeight: 23 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.62}>
                    £{tcgPrice.toFixed(2)}
                  </Text>
                  {tcgPriceSource && (
                    <Text style={{ color: theme.colors.textSoft, fontSize: 11, fontWeight: '700', marginTop: 4 }}>
                      {tcgPriceSource}
                    </Text>
                  )}
                </View>
              ) : (
                <Text style={{ color: theme.colors.textSoft, fontSize: 13 }}>
                  Market evidence is not yet available
                </Text>
              )}
            </View>

            <PokeTraceMarketInsights
              cardName={selectedCard.name}
              setName={selectedCard.set_name}
              number={selectedCard.number}
              language={selectedCard.language ?? selectedCard.raw_data?.language ?? null}
            />
            </> : APP_CAPABILITIES.collectorScanning && selectedNeedsTextReview ? null : (
              <PremiumCard style={{ marginBottom: 14 }}>
                <Text style={{ color: theme.colors.text, fontSize: 16, fontWeight: '900', marginBottom: 4 }}>Market value unavailable</Text>
                <Text style={{ color: theme.colors.textSoft, fontSize: 13, lineHeight: 18 }}>You can still review this match and add it to a binder.</Text>
              </PremiumCard>
            )}

            {/* Listing or binder action */}
            {isListingMode ? (
              <View style={{
                backgroundColor: theme.colors.card,
                borderRadius: 18, padding: 16,
                borderWidth: 1, borderColor: theme.colors.border,
                marginBottom: 14,
              }}>
                <Text style={{ color: theme.colors.text, fontSize: 16, fontWeight: '900', marginBottom: 8 }}>
                  {scanIntent === 'graded_slab' ? 'Select slab card' : 'Select for listing'}
                </Text>
                <Text style={{ color: theme.colors.textSoft, fontSize: 13, lineHeight: 18, marginBottom: 12 }}>
                  {scanIntent === 'graded_slab'
                    ? 'Use this enclosed card for the slab listing, then add grader, grade, certification and slab photos.'
                    : 'Use this exact card printing in the listing, then continue with condition, value and evidence.'}
                </Text>
                <TouchableOpacity
                  onPress={handleSelectForListing}
                  disabled={adding}
                  accessibilityRole="button"
                  accessibilityLabel={scanIntent === 'graded_slab' ? 'Select this card for slab listing' : 'Select this card for listing'}
                  style={{
                    backgroundColor: theme.colors.primary,
                    borderRadius: 14, paddingVertical: 14,
                    alignItems: 'center',
                    flexDirection: 'row',
                    justifyContent: 'center',
                    gap: 8,
                    opacity: adding ? 0.6 : 1,
                  }}
                >
                  {adding ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={{ color: '#FFFFFF', fontWeight: '900', fontSize: 15 }}>
                      Select this card
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : selectedNeedsTextReview ? (
              <PremiumCard style={{ marginBottom: 14 }}>
                <Text style={{ color: theme.colors.text, fontSize: 16, fontWeight: '900', marginBottom: 8 }}>Review before adding</Text>
                <Text style={{ color: theme.colors.textSoft, fontSize: 13, lineHeight: 18, marginBottom: 12 }}>Choose a binder and quantity in collection review. New entries use the binder’s default condition, which you confirm before saving; this scan has not assessed condition or identified a finish or grade.</Text>
                <TouchableOpacity onPress={openCollectionReview} disabled={adding} accessibilityRole="button" accessibilityState={{ busy: adding, disabled: adding }} accessibilityLabel="Review collection add"
                  style={{ backgroundColor: theme.colors.primary, borderRadius: 14, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, opacity: adding ? 0.6 : 1 }}>
                  <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '900' }}>{adding ? 'Opening review…' : 'Review collection add'}</Text>
                </TouchableOpacity>
              </PremiumCard>
            ) : !added ? (
              <View style={{
                backgroundColor: theme.colors.card,
                borderRadius: 18, padding: 16,
                borderWidth: 1, borderColor: theme.colors.border,
                marginBottom: 14,
              }}>
                <Text style={{ color: theme.colors.text, fontSize: 16, fontWeight: '900', marginBottom: 12 }}>
                  Add to Binder
                </Text>

                {bindersLoading ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <ActivityIndicator size="small" color={theme.colors.primary} />
                    <Text style={{ color: theme.colors.textSoft, fontSize: 13 }}>Loading binders…</Text>
                  </View>
                ) : binders.length === 0 ? (
                  <View style={{ gap: 8 }}>
                    <Text accessibilityRole={bindersError ? 'alert' : undefined} style={{ color: theme.colors.textSoft, fontSize: 13 }}>
                      {bindersError ?? 'No binders found. Create a binder first.'}
                    </Text>
                    {bindersError ? (
                      <TouchableOpacity accessibilityRole="button" onPress={() => {
                        setBindersReloadToken((value) => value + 1);
                      }} style={{ minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' }}>
                        <Text style={{ color: theme.colors.primary, fontWeight: '900' }}>Retry binders</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : (
                  <>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{ gap: 8, paddingBottom: 4 }}
                      style={{ marginBottom: 12 }}
                    >
                      {binders.map((binder) => {
                        const selected = selectedBinderId === binder.id;
                        return (
                          <TouchableOpacity
                            key={binder.id}
                            onPress={() => setSelectedBinderId(binder.id)}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            accessibilityLabel={`Select binder ${binder.name}`}
                            style={{
                              paddingHorizontal: 14, paddingVertical: 10,
                              borderRadius: 12,
                              backgroundColor: selected ? theme.colors.primary : theme.colors.surface,
                              borderWidth: 1,
                              borderColor: selected ? theme.colors.primary : theme.colors.border,
                            }}
                          >
                            <Text style={{
                              color: selected ? '#FFFFFF' : theme.colors.text,
                              fontWeight: '900', fontSize: 13,
                            }}>
                              {binder.name}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>

                    <TouchableOpacity
                      onPress={handleAddToBinder}
                      disabled={!selectedBinderId || adding}
                      accessibilityRole="button"
                      accessibilityLabel={selectedBinderId ? 'Add selected card to binder' : 'Select a binder first'}
                      style={{
                        backgroundColor: selectedBinderId
                          ? theme.colors.primary
                          : theme.colors.textSoft,
                        borderRadius: 14, paddingVertical: 14,
                        alignItems: 'center',
                        flexDirection: 'row',
                        justifyContent: 'center',
                        gap: 8,
                        opacity: adding ? 0.6 : 1,
                      }}
                    >
                      {adding ? (
                        <ActivityIndicator color="#FFFFFF" size="small" />
                      ) : (
                        <Text style={{ color: '#FFFFFF', fontWeight: '900', fontSize: 15 }}>
                          {selectedBinderId ? `Add to Binder` : 'Select a binder first'}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </>
                )}
              </View>
            ) : (
              <PremiumCard selected style={{ marginBottom: 14, alignItems: 'center' }}>
                <TrustBadge label="Added to Binder" icon="checkmark-circle-outline" tone="green" />
                <Text style={{ color: '#065F46', fontSize: 18, fontWeight: '900', marginTop: 10, marginBottom: 4 }}>
                  Collection updated
                </Text>
                <Text style={{ color: '#065F46', fontSize: 13, textAlign: 'center' }}>
                  {selectedCard.name} is now saved and ready to track.
                </Text>
              </PremiumCard>
            )}

            {/* Scan another */}
            <TouchableOpacity
              onPress={handleScanAnother}
              style={{
                borderRadius: 14, paddingVertical: 14,
                alignItems: 'center',
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.card,
              }}
            >
              <Text style={{ color: theme.colors.text, fontWeight: '900' }}>
                Scan another card
              </Text>
            </TouchableOpacity>
          </>
        )}
        {!selectedCard && (
          <PremiumCard style={{ marginTop: 16, alignItems: 'center', paddingVertical: 24, paddingHorizontal: 18 }}>
            <StackrCardActionIcon
              source={stackrIcons.searchCard}
              frameSize={64}
              artworkSize={50}
              accessibilityLabel="Choose a match"
              style={{
                borderRadius: 22,
                backgroundColor: theme.colors.surface,
                borderWidth: 1,
                borderColor: theme.colors.border,
                marginBottom: 14,
              }}
            />
            <Text variant="sectionTitleCompact" style={{ color: theme.colors.text, fontSize: 18, textAlign: 'center' }}>
              Choose a match
            </Text>
            <Text variant="support" style={{ color: theme.colors.textSoft, textAlign: 'center', marginTop: 7 }}>
              {isListingMode
                ? 'Select the card version that matches your scan to use it in the listing.'
                : 'Select the card version that matches your scan to unlock pricing and binder actions.'}
            </Text>
          </PremiumCard>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
