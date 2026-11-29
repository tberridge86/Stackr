import React, { useEffect, useRef, useState } from 'react';
import { Image, Linking, ScrollView, TouchableOpacity, View } from 'react-native';
import { Stack, router } from 'expo-router';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StackrBackButton } from '../../components/StackrBackButton';
import { Text } from '../../components/Text';
import { useAuth } from '../../components/auth-context';
import { useTheme } from '../../components/theme-context';
import { OWNER_PRIVATE_RECOGNITION_ENABLED } from '../../lib/ownerRecognitionCore';
import { checkCardCorpusAccess, identifyCardCorpusPhoto, type CardCorpusResult } from '../../lib/ownerRecognition';

async function discardCachedPhoto(uri?: string | null) {
  if (uri && FileSystem.cacheDirectory && uri.startsWith(FileSystem.cacheDirectory)) {
    await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}

function CardCorpusReview({ ownerId }: { ownerId: string }) {
  const { theme } = useTheme();
  const [access, setAccess] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('Checking account access…');
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [result, setResult] = useState<CardCorpusResult | null>(null);
  const active = useRef(false);
  const currentPhoto = useRef<string | null>(null);
  const scanning = useRef(false);
  useEffect(() => {
    active.current = true;
    let cancelled = false;
    setBusy(true);
    checkCardCorpusAccess(ownerId)
      .then(() => { if (!cancelled) { setAccess(true); setMessage(''); } })
      .catch((error) => { if (!cancelled) setMessage(error instanceof Error ? error.message : 'Could not check account access.'); })
      .finally(() => { if (!cancelled) setBusy(false); });
    return () => {
      cancelled = true;
      active.current = false;
      void discardCachedPhoto(currentPhoto.current);
    };
  }, [ownerId, attempt]);

  async function scan(useCamera: boolean) {
    if (!access || scanning.current) return;
    scanning.current = true;
    setBusy(true);
    let source: string | null = null;
    let generated: string | null = null;
    try {
      if (useCamera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        throw new Error('Allow camera access or choose a saved scan.');
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false };
      if (!active.current) return;
      const photo = useCamera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (photo.canceled) return;
      const asset = photo.assets[0];
      source = asset.uri;
      if (!active.current) return;
      setResult(null);
      setPhotoUri(null);
      await discardCachedPhoto(currentPhoto.current);
      currentPhoto.current = null;
      if (!active.current) return;
      setMessage('Matching your scan against CardCorpus…');
      const resize = asset.width >= asset.height ? { width: 1600 } : { height: 1600 };
      const image = await ImageManipulator.manipulateAsync(asset.uri,
        Math.max(asset.width, asset.height) > 1600 ? [{ resize }] : [],
        { compress: 0.9, format: ImageManipulator.SaveFormat.JPEG });
      generated = image.uri;
      if (!active.current) return;
      currentPhoto.current = image.uri;
      setPhotoUri(image.uri);
      const answer = await identifyCardCorpusPhoto(image.uri, ownerId);
      if (!active.current) return;
      setResult(answer);
      setMessage(answer.status === 'candidate' ? 'Check this suggested printing against your card.'
        : answer.candidates.length ? 'Printing uncertain. Compare these suggestions with your card.'
        : 'No single card identified. Choose a clear scan of one card face.');
    } catch (error) {
      if (active.current) setMessage(error instanceof Error ? error.message : 'Could not identify this scan.');
    } finally {
      if (useCamera && source !== generated) await discardCachedPhoto(source);
      if (!active.current) await discardCachedPhoto(generated);
      scanning.current = false;
      if (active.current) setBusy(false);
    }
  }

  function button(label: string, action: () => void) {
    return <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={action}
      style={{ padding: 14, marginTop: 10, borderWidth: 1, borderRadius: 12,
        opacity: busy ? 0.5 : 1, borderColor: theme.colors.border, backgroundColor: theme.colors.card }}>
      <Text style={{ color: theme.colors.text, fontWeight: '800' }}>{label}</Text>
    </TouchableOpacity>;
  }

  return <>
    <Text style={{ color: theme.colors.textSoft, marginVertical: 12 }}>
      Choose one card face. Your full image is sent to your private recognition service for review.
    </Text>
    {access ? <>
      {button('Choose a saved scan', () => void scan(false))}
      {button('Photograph a card', () => void scan(true))}
    </> : !busy && button('Check access again', () => setAttempt((n) => n + 1))}
    {!!message && <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.text, marginTop: 14 }}>{message}</Text>}
    {photoUri && <Image accessibilityLabel="Submitted card" source={{ uri: photoUri }} resizeMode="contain"
      style={{ height: 240, marginVertical: 12 }} />}
    {result?.candidates.map((candidate, index) => <View key={candidate.printId} style={{ marginVertical: 8 }}>
      <Text style={{ color: theme.colors.text, fontWeight: '800' }}>{index + 1}. {candidate.name || 'Unnamed catalogue entry'}</Text>
      <Text style={{ color: theme.colors.textSoft }}>{[candidate.setName, candidate.number, candidate.language].filter(Boolean).join(' · ')}</Text>
    </View>)}
    {!!result?.candidates.length && <Text style={{ color: theme.colors.textSoft }}>Check holo or reverse holo on the physical card.</Text>}
    <Text accessibilityRole="link" onPress={() => void Linking.openURL('https://github.com/cardcorpus/pokemon-card-dataset')}
      style={{ color: theme.colors.textSoft, marginTop: 18, textDecorationLine: 'underline' }}>Catalogue by CardCorpus</Text>
  </>;
}

export default function CardCorpusScreen() {
  const { theme } = useTheme();
  const { user } = useAuth();
  return <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.bg }}>
    <Stack.Screen options={{ headerShown: false }} />
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 50 }}>
      <StackrBackButton onPress={() => router.back()} />
      <Text style={{ color: theme.colors.text, fontSize: 25, fontWeight: '900', marginTop: 18 }}>CardCorpus scan</Text>
      {OWNER_PRIVATE_RECOGNITION_ENABLED && user?.id ? <CardCorpusReview key={user.id} ownerId={user.id} />
        : <Text style={{ color: theme.colors.textSoft, marginTop: 12 }}>Open the owner build and sign in with your owner account.</Text>}
    </ScrollView>
  </SafeAreaView>;
}
