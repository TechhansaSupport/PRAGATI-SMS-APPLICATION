import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { AssetStats, InventoryItem, StockStatusLabel } from '@/src/types/item';

interface InventoryTableProps {
  items: InventoryItem[];
  assetStats: AssetStats | null;
  loading: boolean;
  isAdmin: boolean;
  errorMessage: string | null;
  onRefresh: () => void;
  onAddPress: () => void;
  onEditPress: (item: InventoryItem) => void;
  onDeletePress: (item: InventoryItem) => Promise<void>;
}

type StatusFilter = 'All' | StockStatusLabel;

export function InventoryTable({
  items,
  assetStats,
  loading,
  isAdmin,
  errorMessage,
  onRefresh,
  onAddPress,
  onEditPress,
  onDeletePress,
}: InventoryTableProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'All' && item.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const inFields =
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.companyName || '').toLowerCase().includes(q) ||
        (item.variant || '').toLowerCase().includes(q) ||
        (item.sku || '').toLowerCase().includes(q) ||
        (item.barcode || '').toLowerCase().includes(q);
      if (inFields) return true;
      return Boolean(
        item.inventoryUnits?.some(
          (u) =>
            (u.serialNumber || '').toLowerCase().includes(q) ||
            (u.macAddress || '').toLowerCase().includes(q)
        )
      );
    });
  }, [items, search, statusFilter]);

  const counts = useMemo(() => {
    let shortage = 0;
    let outOfStock = 0;
    items.forEach((it) => {
      if (it.status === 'Shortage') shortage += 1;
      else if (it.status === 'Out of Stock') outOfStock += 1;
    });
    return {
      totalProducts: items.length,
      availableUnits:
        assetStats?.available ??
        items.reduce((acc, it) => acc + (it.availableStock || 0), 0),
      shortage,
      outOfStock,
    };
  }, [items, assetStats]);

  const confirmDelete = (item: InventoryItem) => {
    const runDelete = async () => {
      setDeletingId(item._id);
      try {
        await onDeletePress(item);
        if (selectedItem?._id === item._id) {
          setSelectedItem(null);
        }
      } finally {
        setDeletingId(null);
      }
    };

    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`Delete "${item.name}" and all its inventory units?`)) {
        void runDelete();
      }
      return;
    }

    Alert.alert(
      'Delete Product',
      `Are you sure you want to delete "${item.name}" and all its inventory units?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void runDelete() },
      ]
    );
  };

  return (
    <View style={styles.root}>
      {/* Top Action Header */}
      <View style={styles.topBar}>
        <View>
          <Text style={styles.pageTitle}>Manage Items</Text>
          <Text style={styles.pageSubtitle}>
            {counts.totalProducts} product{counts.totalProducts === 1 ? '' : 's'} in catalog
          </Text>
        </View>

        {isAdmin ? (
          <Pressable onPress={onAddPress} style={styles.addBtnWrap}>
            <LinearGradient
              colors={['#D59B38', '#BA7B1C']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.addBtn}
            >
              <MaterialIcons name="add" size={18} color="#FFFFFF" />
              <Text style={styles.addBtnText}>Add Product</Text>
            </LinearGradient>
          </Pressable>
        ) : (
          <View style={styles.readOnlyPill}>
            <MaterialIcons name="visibility" size={14} color="#8C6220" />
            <Text style={styles.readOnlyText}>View Only</Text>
          </View>
        )}
      </View>

      {/* KPI Strip */}
      <View style={styles.kpiRow}>
        <KpiBox label="Products" value={counts.totalProducts} color="#14213D" />
        <KpiBox label="Avail. Units" value={counts.availableUnits} color="#047857" />
        <KpiBox label="Shortage" value={counts.shortage} color="#B45309" />
        <KpiBox label="Out" value={counts.outOfStock} color="#B91C1C" />
      </View>

      {/* Search & Status Filter */}
      <View style={styles.searchBox}>
        <MaterialIcons name="search" size={20} color="#9A8D7B" />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search product, category, brand, SN..."
          placeholderTextColor="#9D9282"
          autoCapitalize="none"
          style={styles.searchInput}
        />
        {search.length > 0 && (
          <Pressable onPress={() => setSearch('')} hitSlop={8}>
            <MaterialIcons name="close" size={18} color="#9A8D7B" />
          </Pressable>
        )}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroll}
        contentContainerStyle={styles.filterRow}
      >
        {(['All', 'Available', 'Shortage', 'Out of Stock'] as const).map((status) => {
          const active = statusFilter === status;
          return (
            <Pressable
              key={status}
              onPress={() => setStatusFilter(status)}
              style={[styles.filterChip, active && styles.filterChipActive]}
            >
              <Text
                style={[styles.filterChipText, active && styles.filterChipTextActive]}
              >
                {status}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {errorMessage ? (
        <View style={styles.errorBanner}>
          <MaterialIcons name="error-outline" size={17} color="#B91C1C" />
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      ) : null}

      {/* Inventory List */}
      <ScrollView
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={onRefresh} />}
        showsVerticalScrollIndicator={false}
      >
        {loading && items.length === 0 ? (
          <View style={styles.emptyBox}>
            <ActivityIndicator size="large" color="#C58B2A" />
            <Text style={styles.emptySubtitle}>Loading store inventory...</Text>
          </View>
        ) : filteredItems.length === 0 ? (
          <View style={styles.emptyBox}>
            <MaterialIcons name="inventory-2" size={44} color="#D4BE98" />
            <Text style={styles.emptyTitle}>
              {items.length === 0 ? 'No Products Yet' : 'No Matching Products'}
            </Text>
            <Text style={styles.emptySubtitle}>
              {items.length === 0 && isAdmin
                ? 'Tap "Add Product" above to create your first inventory item.'
                : 'Try adjusting your search or stock filter.'}
            </Text>
          </View>
        ) : (
          filteredItems.map((item) => {
            const selling = item.pricing?.sellingPrice ?? item.price ?? 0;
            const badge = getStatusStyle(item.status);
            return (
              <Pressable
                key={item._id}
                onPress={() => setSelectedItem(item)}
                style={({ pressed }) => [styles.itemCard, pressed && { opacity: 0.92 }]}
              >
                <View style={styles.cardTopRow}>
                  <View style={styles.cardTitleWrap}>
                    <Text style={styles.itemName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={styles.itemMeta} numberOfLines={1}>
                      {item.category}
                      {item.companyName ? ` • ${item.companyName}` : ''}
                      {item.variant ? ` • ${item.variant}` : ''}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.statusBadge,
                      { backgroundColor: badge.bg, borderColor: badge.border },
                    ]}
                  >
                    <Text style={[styles.statusText, { color: badge.text }]}>
                      {item.status}
                    </Text>
                  </View>
                </View>

                <View style={styles.cardStatsRow}>
                  <View style={styles.statBlock}>
                    <Text style={styles.statLabel}>Selling Price</Text>
                    <Text style={styles.statPrice}>₹ {Number(selling).toFixed(2)}</Text>
                  </View>
                  <View style={styles.statBlock}>
                    <Text style={styles.statLabel}>Available</Text>
                    <Text style={styles.statVal}>
                      {item.availableStock} {item.unitOfMeasurement || 'Piece'}
                    </Text>
                  </View>
                  <View style={styles.statBlock}>
                    <Text style={styles.statLabel}>Tracking</Text>
                    <Text style={styles.statValCap}>{item.trackingType || 'quantity'}</Text>
                  </View>
                </View>

                {isAdmin && (
                  <View style={styles.cardActions}>
                    <Pressable
                      onPress={() => onEditPress(item)}
                      style={styles.actionBtn}
                    >
                      <MaterialIcons name="edit" size={15} color="#A86D14" />
                      <Text style={styles.actionEditText}>Edit / Add Stock</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => confirmDelete(item)}
                      disabled={deletingId === item._id}
                      style={[styles.actionBtn, styles.actionDeleteBtn]}
                    >
                      {deletingId === item._id ? (
                        <ActivityIndicator size="small" color="#B91C1C" />
                      ) : (
                        <>
                          <MaterialIcons name="delete-outline" size={15} color="#B91C1C" />
                          <Text style={styles.actionDeleteText}>Delete</Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                )}
              </Pressable>
            );
          })
        )}
      </ScrollView>

      {/* Product Detail Sheet */}
      <Modal
        visible={Boolean(selectedItem)}
        animationType="slide"
        transparent
        onRequestClose={() => setSelectedItem(null)}
      >
        <View style={styles.detailOverlay}>
          <View style={styles.detailSheet}>
            {selectedItem && (
              <>
                <View style={styles.detailHeader}>
                  <View style={styles.detailTitleWrap}>
                    <Text style={styles.detailTitle}>{selectedItem.name}</Text>
                    <Text style={styles.detailSub}>
                      {selectedItem.category}
                      {selectedItem.companyName ? ` • ${selectedItem.companyName}` : ''}
                    </Text>
                  </View>
                  <Pressable onPress={() => setSelectedItem(null)} hitSlop={10}>
                    <MaterialIcons name="close" size={22} color="#14213D" />
                  </Pressable>
                </View>

                <ScrollView showsVerticalScrollIndicator={false}>
                  <View style={styles.detailGrid}>
                    <DetailRow
                      label="Selling Price"
                      value={`₹ ${Number(selectedItem.pricing?.sellingPrice ?? selectedItem.price ?? 0).toFixed(2)}`}
                    />
                    <DetailRow
                      label="Purchase Price"
                      value={`₹ ${Number(selectedItem.pricing?.purchasePrice ?? 0).toFixed(2)}`}
                    />
                    <DetailRow
                      label="Tax / Discount"
                      value={`${selectedItem.pricing?.tax ?? 0}% GST / ${selectedItem.pricing?.discount ?? 0}% Off`}
                    />
                    <DetailRow
                      label="Available / Total"
                      value={`${selectedItem.availableStock} / ${selectedItem.totalStock} ${selectedItem.unitOfMeasurement || 'Piece'}`}
                    />
                    <DetailRow
                      label="Reorder Level"
                      value={`${selectedItem.stockSettings?.reorderLevel ?? selectedItem.shortageThreshold ?? 10} units`}
                    />
                    <DetailRow
                      label="Manufacturer"
                      value={selectedItem.manufacturer || '—'}
                    />
                    <DetailRow
                      label="Origin"
                      value={selectedItem.countryOfOrigin || '—'}
                    />
                  </View>

                  {selectedItem.description ? (
                    <View style={styles.detailSection}>
                      <Text style={styles.detailSectionTitle}>Description</Text>
                      <Text style={styles.detailBodyText}>{selectedItem.description}</Text>
                    </View>
                  ) : null}

                  {selectedItem.customFields &&
                  Object.keys(selectedItem.customFields).length > 0 ? (
                    <View style={styles.detailSection}>
                      <Text style={styles.detailSectionTitle}>Product Attributes</Text>
                      {Object.entries(selectedItem.customFields).map(([k, v]) => (
                        <DetailRow key={k} label={k} value={String(v)} />
                      ))}
                    </View>
                  ) : null}

                  {selectedItem.inventoryUnits &&
                  selectedItem.inventoryUnits.some((u) => u.serialNumber || u.macAddress) ? (
                    <View style={styles.detailSection}>
                      <Text style={styles.detailSectionTitle}>
                        Serialized Units ({selectedItem.inventoryUnits.length})
                      </Text>
                      {selectedItem.inventoryUnits.slice(0, 30).map((unit, idx) => (
                        <View key={unit._id || idx} style={styles.unitRowDetail}>
                          <Text style={styles.unitSn}>
                            {unit.serialNumber || unit.macAddress || `Unit #${idx + 1}`}
                          </Text>
                          <Text style={styles.unitStatus}>{unit.status}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </ScrollView>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

function KpiBox({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <View style={styles.kpiBox}>
      <Text style={[styles.kpiValue, { color }]}>{value}</Text>
      <Text style={styles.kpiLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailRowLabel}>{label}</Text>
      <Text style={styles.detailRowVal}>{value}</Text>
    </View>
  );
}

function getStatusStyle(status: StockStatusLabel) {
  if (status === 'Out of Stock') {
    return { bg: '#FEF2F2', border: '#FECACA', text: '#B91C1C' };
  }
  if (status === 'Shortage') {
    return { bg: '#FFFBEB', border: '#FDE68A', text: '#B45309' };
  }
  return { bg: '#ECFDF5', border: '#A7F3D0', text: '#047857' };
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FAF4E8',
    paddingHorizontal: 14,
    paddingTop: 12,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  pageTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#14213D',
  },
  pageSubtitle: {
    fontSize: 12,
    color: '#6F6558',
    marginTop: 1,
  },
  addBtnWrap: {
    borderRadius: 11,
    overflow: 'hidden',
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  addBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  readOnlyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FBF3E2',
    borderWidth: 1,
    borderColor: '#EAD5AC',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
  },
  readOnlyText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#8C6220',
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  kpiBox: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingVertical: 9,
    paddingHorizontal: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  kpiValue: {
    fontSize: 16,
    fontWeight: '800',
  },
  kpiLabel: {
    fontSize: 10.5,
    color: '#6F6558',
    fontWeight: '600',
    marginTop: 2,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.2,
    borderColor: '#E5D8C3',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: '#2B241B',
  },
  filterScroll: {
    flexGrow: 0,
    marginBottom: 10,
  },
  filterRow: {
    gap: 8,
    paddingRight: 10,
  },
  filterChip: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5D8C3',
  },
  filterChipActive: {
    backgroundColor: '#C58B2A',
    borderColor: '#C58B2A',
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6F6558',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: '#B91C1C',
    fontWeight: '600',
  },
  listScroll: {
    flex: 1,
  },
  listContent: {
    gap: 10,
    paddingBottom: 16,
  },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EADCC5',
    marginTop: 10,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#14213D',
    marginTop: 10,
  },
  emptySubtitle: {
    fontSize: 12.5,
    color: '#6F6558',
    textAlign: 'center',
    marginTop: 5,
  },
  itemCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 15,
    padding: 14,
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTitleWrap: {
    flex: 1,
  },
  itemName: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#14213D',
  },
  itemMeta: {
    fontSize: 12,
    color: '#6F6558',
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 20,
    borderWidth: 1,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  cardStatsRow: {
    flexDirection: 'row',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F3E9D8',
  },
  statBlock: {
    flex: 1,
  },
  statLabel: {
    fontSize: 10.5,
    color: '#7A6E5D',
    fontWeight: '600',
  },
  statPrice: {
    fontSize: 14,
    fontWeight: '800',
    color: '#A86D14',
    marginTop: 2,
  },
  statVal: {
    fontSize: 13,
    fontWeight: '700',
    color: '#14213D',
    marginTop: 2,
  },
  statValCap: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#14213D',
    textTransform: 'capitalize',
    marginTop: 2,
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F7EFE1',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FBF5E8',
    borderWidth: 1,
    borderColor: '#EAD5AC',
  },
  actionEditText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#A86D14',
  },
  actionDeleteBtn: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  actionDeleteText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B91C1C',
  },
  detailOverlay: {
    flex: 1,
    backgroundColor: 'rgba(20, 33, 61, 0.45)',
    justifyContent: 'flex-end',
  },
  detailSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '82%',
    padding: 18,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EFE4D1',
    marginBottom: 12,
  },
  detailTitleWrap: {
    flex: 1,
    paddingRight: 10,
  },
  detailTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#14213D',
  },
  detailSub: {
    fontSize: 12.5,
    color: '#6F6558',
    marginTop: 2,
  },
  detailGrid: {
    backgroundColor: '#FBF7EE',
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#EDE1CA',
    marginBottom: 12,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#EFE4D0',
    gap: 10,
  },
  detailRowLabel: {
    fontSize: 12.5,
    color: '#6F6558',
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  detailRowVal: {
    fontSize: 12.5,
    color: '#14213D',
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'right',
  },
  detailSection: {
    marginBottom: 12,
  },
  detailSectionTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#14213D',
    marginBottom: 6,
  },
  detailBodyText: {
    fontSize: 13,
    color: '#4B4338',
    lineHeight: 19,
  },
  unitRowDetail: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#F4ECDD',
  },
  unitSn: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#2B241B',
  },
  unitStatus: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#A86D14',
    textTransform: 'uppercase',
  },
});
