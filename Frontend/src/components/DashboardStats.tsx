import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { AssetStats, InventoryItem } from '@/src/types/item';

interface DashboardStatsProps {
  items: InventoryItem[];
  assetStats: AssetStats | null;
  loading: boolean;
}

export function DashboardStats({ items, assetStats, loading }: DashboardStatsProps) {
  const router = useRouter();

  const totalProducts = items.length;
  const availableUnits =
    assetStats?.available ??
    items.reduce((sum, item) => sum + (item.availableStock || 0), 0);

  const shortageItems = items.filter((item) => item.status === 'Shortage');
  const outOfStockItems = items.filter((item) => item.status === 'Out of Stock');
  const alertItems = [...outOfStockItems, ...shortageItems].slice(0, 4);

  const navigateToItems = () => {
    router.push('/(tabs)/items');
  };

  const cards = [
    {
      key: 'products',
      label: 'Products',
      value: totalProducts,
      subtitle: 'Total in catalog',
      icon: 'inventory-2' as const,
      accent: '#14213D',
      iconBg: '#FBF3E2',
      iconColor: '#A86D14',
      borderColor: '#EADCC5',
    },
    {
      key: 'available',
      label: 'Avail. Units',
      value: availableUnits,
      subtitle: 'Ready for sale',
      icon: 'check-circle-outline' as const,
      accent: '#047857',
      iconBg: '#ECFDF5',
      iconColor: '#047857',
      borderColor: '#C6EFE0',
    },
    {
      key: 'shortage',
      label: 'Shortage',
      value: shortageItems.length,
      subtitle: 'Low stock alert',
      icon: 'warning-amber' as const,
      accent: '#B45309',
      iconBg: '#FFFBEB',
      iconColor: '#B45309',
      borderColor: '#FDE68A',
    },
    {
      key: 'out',
      label: 'Out of Stock',
      value: outOfStockItems.length,
      subtitle: 'Needs restock',
      icon: 'error-outline' as const,
      accent: '#B91C1C',
      iconBg: '#FEF2F2',
      iconColor: '#B91C1C',
      borderColor: '#FECACA',
    },
  ];

  return (
    <View style={styles.container}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionHeading}>Inventory Analytics</Text>
        <Pressable onPress={navigateToItems} hitSlop={8}>
          <Text style={styles.viewAllLink}>Manage Items →</Text>
        </Pressable>
      </View>

      {loading && items.length === 0 ? (
        <View style={styles.loadingCard}>
          <ActivityIndicator size="small" color="#C58B2A" />
          <Text style={styles.loadingText}>Loading inventory analytics...</Text>
        </View>
      ) : (
        <View style={styles.grid}>
          {cards.map((card) => (
            <Pressable
              key={card.key}
              onPress={navigateToItems}
              style={({ pressed }) => [
                styles.statCard,
                { borderColor: card.borderColor },
                pressed && { opacity: 0.9 },
              ]}
            >
              <View style={styles.statTopRow}>
                <View style={[styles.iconCircle, { backgroundColor: card.iconBg }]}>
                  <MaterialIcons name={card.icon} size={20} color={card.iconColor} />
                </View>
                <Text style={[styles.statValue, { color: card.accent }]}>{card.value}</Text>
              </View>
              <Text style={styles.statLabel}>{card.label}</Text>
              <Text style={styles.statSubtitle}>{card.subtitle}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {alertItems.length > 0 ? (
        <View style={styles.alertsCard}>
          <View style={styles.alertsHeader}>
            <View style={styles.alertsTitleRow}>
              <MaterialIcons name="notifications-active" size={17} color="#B45309" />
              <Text style={styles.alertsTitle}>Stock Alerts</Text>
            </View>
            <Pressable onPress={navigateToItems} hitSlop={8}>
              <Text style={styles.viewAllLink}>View All</Text>
            </Pressable>
          </View>

          {alertItems.map((item, idx) => {
            const isOut = item.status === 'Out of Stock';
            return (
              <Pressable
                key={item._id}
                onPress={navigateToItems}
                style={[
                  styles.alertRow,
                  idx === alertItems.length - 1 && styles.alertRowLast,
                ]}
              >
                <View style={styles.alertInfo}>
                  <Text style={styles.alertItemName} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={styles.alertItemMeta} numberOfLines={1}>
                    {item.category}
                    {item.companyName ? ` • ${item.companyName}` : ''}
                  </Text>
                </View>
                <View
                  style={[
                    styles.alertBadge,
                    isOut ? styles.alertBadgeOut : styles.alertBadgeShortage,
                  ]}
                >
                  <Text
                    style={[
                      styles.alertBadgeText,
                      isOut ? styles.alertTextOut : styles.alertTextShortage,
                    ]}
                  >
                    {isOut
                      ? '0 left'
                      : `${item.availableStock} ${item.unitOfMeasurement || 'left'}`}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  sectionHeading: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#14213D',
  },
  viewAllLink: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#A86D14',
  },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  loadingText: {
    fontSize: 13,
    color: '#6F6558',
    fontWeight: '600',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  statCard: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    shadowColor: '#8B621D',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  statTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: {
    fontSize: 22,
    fontWeight: '800',
  },
  statLabel: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#14213D',
  },
  statSubtitle: {
    fontSize: 11.5,
    color: '#6F6558',
    marginTop: 2,
  },
  alertsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  alertsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3E9D8',
  },
  alertsTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  alertsTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#14213D',
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F6EFE2',
    gap: 10,
  },
  alertRowLast: {
    borderBottomWidth: 0,
    paddingBottom: 2,
  },
  alertInfo: {
    flex: 1,
  },
  alertItemName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#14213D',
  },
  alertItemMeta: {
    fontSize: 11.5,
    color: '#6F6558',
    marginTop: 1,
  },
  alertBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
  },
  alertBadgeOut: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  alertBadgeShortage: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  alertBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  alertTextOut: {
    color: '#B91C1C',
  },
  alertTextShortage: {
    color: '#B45309',
  },
});
