import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, radii, spacing } from '../../theme/colors';
import { configureSmoothLayoutTransition } from '../../theme/motion';

interface CollapsibleSectionProps {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  badgeText?: string;
  badgeTone?: 'primary' | 'amber' | 'neutral';
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

export function CollapsibleSection({
  icon,
  title,
  subtitle,
  badgeText,
  badgeTone = 'neutral',
  expanded,
  onToggle,
  children,
}: CollapsibleSectionProps) {
  const handlePress = () => {
    configureSmoothLayoutTransition();
    onToggle();
  };

  return (
    <View style={[styles.card, expanded && styles.cardExpanded]}>
      <Pressable
        style={({ pressed }) => [styles.header, pressed && styles.headerPressed]}
        onPress={handlePress}
      >
        <View style={[styles.iconWrap, expanded && styles.iconWrapExpanded]}>
          <Ionicons
            name={icon}
            size={19}
            color={expanded ? '#FFFFFF' : colors.primary}
          />
        </View>

        <View style={styles.headerMeta}>
          <View style={styles.titleRow}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            {badgeText ? (
              <View
                style={[
                  styles.badge,
                  badgeTone === 'primary' && styles.badgePrimary,
                  badgeTone === 'amber' && styles.badgeAmber,
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    badgeTone === 'primary' && styles.badgeTextPrimary,
                    badgeTone === 'amber' && styles.badgeTextAmber,
                  ]}
                >
                  {badgeText}
                </Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>

        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={19}
          color={colors.inkMuted}
        />
      </Pressable>

      {expanded && <View style={styles.body}>{children}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  cardExpanded: {
    borderColor: colors.primary,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md + 2,
    paddingVertical: spacing.md,
    gap: spacing.sm + 4,
  },
  headerPressed: {
    backgroundColor: colors.bg,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapExpanded: {
    backgroundColor: colors.primary,
  },
  headerMeta: {
    flex: 1,
    gap: 3,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  subtitle: {
    fontSize: 12,
    color: colors.inkSecondary,
  },
  badge: {
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.pill,
  },
  badgePrimary: {
    backgroundColor: colors.successSoft,
  },
  badgeAmber: {
    backgroundColor: colors.amberSoft,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  badgeTextPrimary: {
    color: colors.success,
  },
  badgeTextAmber: {
    color: colors.amber,
  },
  body: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: spacing.md,
  },
});
