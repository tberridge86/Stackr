import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  createScanValuationRequest,
  getScanValuationIdentity,
  presentScanValuation,
  SCAN_VALUATION_CONDITIONS,
  type ScanValuationCard,
  type ScanValuationDisplay,
  type ScanValuationIdentity,
} from '../lib/scanValuation';
import { fetchStackrPrice } from '../lib/stackrDomainAdapter';
import { Text } from './Text';
import { useTheme } from './theme-context';

type Props = {
  card: ScanValuationCard;
  userId: string | null;
  active: boolean;
  onSignIn: () => void;
};

type PriceError = { title: string; detail: string; needsSignIn: boolean };
const PRICE_DEADLINE_MS = 12_000;

function priceError(error: unknown): PriceError {
  const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : null;
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  if (status === 401) {
    return { title: 'Sign in to check prices', detail: 'Your session has expired. Sign in again, then check this card.', needsSignIn: true };
  }
  if (status === 403) {
    return { title: 'Pricing access unavailable', detail: 'This account cannot access the price service. You can still keep collecting; signing in with your pricing account may help.', needsSignIn: true };
  }
  if (error instanceof Error && error.message === 'scan_price_timeout') {
    return { title: 'Price check timed out', detail: 'The price service did not respond in time. Try the check again.', needsSignIn: false };
  }
  if ((status !== null && status >= 500) || code === 'downstream_404') {
    return { title: 'Pricing service unavailable', detail: 'The price service is currently unavailable. Try again when the connection is restored.', needsSignIn: false };
  }
  if (status === 429) {
    return { title: 'Please wait before checking again', detail: 'The price service has received too many requests. Try again shortly.', needsSignIn: false };
  }
  return { title: 'Could not check the price', detail: 'Check your connection and try again. No value has been assigned to this card.', needsSignIn: false };
}

function formatMoney(amount: number): string {
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(amount);
}

function formatTimestamp(value: string | null): string {
  if (!value) return 'Unavailable';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Unavailable';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
  }).format(date);
}

/** Account, identity and screen visibility each start a new explicit price review. */
export function ScanCardValuation({ card, userId, active, onSignIn }: Props) {
  const { theme } = useTheme();
  if (!active) return null;
  const identity = getScanValuationIdentity(card);
  if (!identity || identity.variants.length === 0) {
    return (
      <View style={[styles.panel, { backgroundColor: theme.colors.card, borderColor: theme.colors.border }]}>
        <Text accessibilityRole="header" style={styles.title}>Market value</Text>
        <Text style={[styles.body, { color: theme.colors.textSoft }]}>
          Exact pricing is unavailable for this match. The card needs a confirmed language, printing and finish before a value can be checked.
        </Text>
      </View>
    );
  }
  return (
    <ScanValuationReview
      key={JSON.stringify([identity, userId])}
      identity={identity}
      userId={userId}
      onSignIn={onSignIn}
    />
  );
}

function ScanValuationReview({ identity, userId, onSignIn }: {
  identity: ScanValuationIdentity;
  userId: string | null;
  onSignIn: () => void;
}) {
  const { theme } = useTheme();
  const [variantId, setVariantId] = useState('');
  const [condition, setCondition] = useState('');
  const [display, setDisplay] = useState<ScanValuationDisplay | null>(null);
  const [error, setError] = useState<PriceError | null>(null);
  const [loading, setLoading] = useState(false);
  const requestSequence = useRef(0);
  const pending = useRef(false);
  const deadline = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    requestSequence.current += 1;
    pending.current = false;
    if (deadline.current !== null) clearTimeout(deadline.current);
  }, []);

  const clearResult = () => {
    requestSequence.current += 1;
    pending.current = false;
    if (deadline.current !== null) clearTimeout(deadline.current);
    deadline.current = null;
    setDisplay(null);
    setError(null);
    setLoading(false);
  };

  const checkPrice = async () => {
    if (!userId || pending.current) return;
    const selection = { variantId, condition };
    const request = createScanValuationRequest(identity, selection);
    if (!request) return;
    const sequence = ++requestSequence.current;
    pending.current = true;
    setLoading(true);
    setDisplay(null);
    setError(null);
    try {
      // This rereads stored evidence; it does not queue a paid/provider refresh.
      const result = await Promise.race([
        fetchStackrPrice(request.reference, { ...request.options, force: true }),
        new Promise<never>((_, reject) => {
          deadline.current = setTimeout(() => reject(new Error('scan_price_timeout')), PRICE_DEADLINE_MS);
        }),
      ]);
      if (sequence !== requestSequence.current) return;
      setDisplay(presentScanValuation(identity, selection, result));
    } catch (failure) {
      if (sequence !== requestSequence.current) return;
      setError(priceError(failure));
    } finally {
      if (sequence === requestSequence.current) {
        if (deadline.current !== null) clearTimeout(deadline.current);
        deadline.current = null;
        pending.current = false;
        setLoading(false);
      }
    }
  };

  const canCheck = Boolean(userId && variantId && condition && !loading);
  const hasAmount = display?.state !== 'unavailable' && display?.amount != null
    && Number.isFinite(display.amount) && display.amount > 0;
  const hasRange = display?.low != null && display?.high != null
    && Number.isFinite(display.low) && Number.isFinite(display.high)
    && display.low > 0 && display.high >= display.low;
  const chosenVariant = identity.variants.find(variant => variant.variantId === variantId);
  const chosenCondition = SCAN_VALUATION_CONDITIONS.find(item => item.code === condition);

  return (
    <View style={[styles.panel, { backgroundColor: theme.colors.card, borderColor: theme.colors.border }]} testID="scan-card-valuation">
      <Text accessibilityRole="header" style={styles.title}>Market value</Text>
      <Text style={[styles.body, { color: theme.colors.textSoft }]}>
        Choose the version and condition of your physical card. Scanning does not grade a card or assess its condition. Prices here are for raw, ungraded cards.
      </Text>
      <Text style={[styles.metadata, { color: theme.colors.textSoft }]}>
        These choices apply to this price check. Confirm collection details separately when adding the card.
      </Text>

      {!userId ? (
        <>
          <Text style={styles.body}>Sign in to check the available price evidence for this card.</Text>
          <Pressable accessibilityRole="button" onPress={onSignIn} style={[styles.primaryButton, { backgroundColor: theme.colors.primary }]}>
            <Text style={styles.primaryButtonText}>Sign in to check price</Text>
          </Pressable>
        </>
      ) : (
        <>
          <View style={styles.field}>
            <Text style={styles.label}>Version and finish</Text>
            <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel="Card version and finish">
              {identity.variants.map(variant => {
                const selected = variant.variantId === variantId;
                const label = [variant.variantLabel || variant.variantCode, variant.finishLabel || variant.finishCode]
                  .filter((value, index, values) => value && values.indexOf(value) === index).join(' · ');
                return (
                  <Pressable
                    key={variant.variantId}
                    accessibilityRole="radio"
                    accessibilityLabel={label}
                    accessibilityState={{ selected, checked: selected }}
                    onPress={() => { if (!selected) { clearResult(); setVariantId(variant.variantId); } }}
                    style={[styles.choice, { borderColor: selected ? theme.colors.primary : theme.colors.border, backgroundColor: selected ? theme.colors.semantic.selectedState : theme.colors.card }]}
                  >
                    <Text style={[styles.choiceText, { color: selected ? theme.colors.primary : theme.colors.text }]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Raw condition</Text>
            <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel="Raw card condition">
              {SCAN_VALUATION_CONDITIONS.map(item => {
                const selected = item.code === condition;
                return (
                  <Pressable
                    key={item.code}
                    accessibilityRole="radio"
                    accessibilityLabel={item.label}
                    accessibilityState={{ selected, checked: selected }}
                    onPress={() => { if (!selected) { clearResult(); setCondition(item.code); } }}
                    style={[styles.choice, { borderColor: selected ? theme.colors.primary : theme.colors.border, backgroundColor: selected ? theme.colors.semantic.selectedState : theme.colors.card }]}
                  >
                    <Text style={[styles.choiceText, { color: selected ? theme.colors.primary : theme.colors.text }]}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {!variantId || !condition ? (
            <Text style={[styles.metadata, { color: theme.colors.textSoft }]}>Select both a version and a condition to check its price.</Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !canCheck, busy: loading }}
            disabled={!canCheck}
            onPress={() => { void checkPrice(); }}
            style={[styles.primaryButton, { backgroundColor: canCheck ? theme.colors.primary : theme.colors.surface }]}
          >
            <Text style={[styles.primaryButtonText, !canCheck && { color: theme.colors.textSoft }]}>
              {loading ? 'Checking price…' : display || error ? 'Check price again' : 'Check price'}
            </Text>
          </Pressable>

          {error ? (
            <View style={[styles.result, { backgroundColor: theme.colors.surface }]} accessibilityLiveRegion="polite">
              <Text style={styles.label}>{error.title}</Text>
              <Text style={styles.body}>{error.detail}</Text>
              {error.needsSignIn ? (
                <Pressable accessibilityRole="button" onPress={onSignIn} style={[styles.secondaryButton, { borderColor: theme.colors.primary }]}>
                  <Text style={[styles.choiceText, { color: theme.colors.primary }]}>Sign in</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {display ? (
            <View style={[styles.result, { backgroundColor: theme.colors.surface }]} accessibilityLiveRegion="polite" testID="scan-card-valuation-result">
              <Text style={styles.label}>{display.title}</Text>
              {hasAmount ? <Text numeric style={styles.amount}>{formatMoney(display.amount!)}</Text> : null}
              {hasAmount && hasRange ? <Text style={styles.body}>Range {formatMoney(display.low!)}–{formatMoney(display.high!)}</Text> : null}
              <Text style={styles.body}>{display.detail}</Text>
              <Text style={[styles.metadata, { color: theme.colors.textSoft }]}>
                {chosenVariant?.variantLabel || chosenVariant?.variantCode} · {chosenVariant?.finishLabel || chosenVariant?.finishCode} · {chosenCondition?.label}
              </Text>
              {display.source ? <Text style={styles.metadata}>Source: {display.source}</Text> : null}
              <Text style={styles.metadata}>Source observed: {formatTimestamp(display.observedAt)}</Text>
              <Text style={styles.metadata}>{display.calculatedLabel ?? 'Estimate calculated'}: {formatTimestamp(display.calculatedAt)}</Text>
              {display.fx ? <Text style={styles.metadata}>{display.fx}</Text> : null}
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 14, marginBottom: 14 },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 23 },
  label: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  metadata: { fontSize: 14, lineHeight: 20 },
  field: { gap: 8 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 44, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, justifyContent: 'center', flexShrink: 1 },
  choiceText: { fontSize: 14, lineHeight: 21, fontWeight: '600' },
  primaryButton: { minHeight: 48, paddingVertical: 13, paddingHorizontal: 16, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { color: '#FFFFFF', fontSize: 16, lineHeight: 22, fontWeight: '700', textAlign: 'center' },
  secondaryButton: { minHeight: 44, borderWidth: 1, borderRadius: 12, padding: 12, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' },
  result: { borderRadius: 14, padding: 14, gap: 8 },
  amount: { fontSize: 34, lineHeight: 42, fontWeight: '700' },
});
