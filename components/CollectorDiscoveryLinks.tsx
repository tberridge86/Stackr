import React from 'react';
import { View, Pressable } from 'react-native';
import { router } from 'expo-router';
import { APP_CAPABILITIES } from '../lib/appCapabilities';
import { Text } from './Text';
import { useTheme } from './theme-context';

/** Discovery remains available before a search and when results cannot load. */
export function CollectorDiscoveryLinks() {
  const { theme } = useTheme();
  const links = [
    { label: 'Discover sets', accessibilityLabel: 'Browse sets and card lists', route: '/(tabs)/explore' },
    ...(APP_CAPABILITIES.corocoroCollections
      ? [{ label: 'CoroCoro magazines', accessibilityLabel: 'Browse CoroCoro magazines and their cards', route: '/corocoro' }] : []),
  ];
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
    {links.map((link) => <Pressable key={link.route} accessibilityRole="button" accessibilityLabel={link.accessibilityLabel}
      onPress={() => router.push(link.route as any)}
      style={{ minHeight: 48, flexGrow: 1, borderWidth: 1, borderColor: theme.colors.border,
        backgroundColor: theme.colors.card, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
        alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: theme.colors.primary, fontSize: 14, lineHeight: 21, fontWeight: '700' }}>{link.label}</Text>
    </Pressable>)}
  </View>;
}
