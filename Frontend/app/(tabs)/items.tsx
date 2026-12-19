import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { extractApiErrorMessage } from '@/src/api/client';
import {
  deleteItemApi,
  getAssetStatsApi,
  getItemsApi,
  getStoreConfigApi,
} from '@/src/api/items';
import { InventoryTable } from '@/src/components/InventoryTable';
import { ItemModal } from '@/src/components/ItemModal';
import { registerTenantCacheResetListener, useAuthStore } from '@/src/store/authStore';
import type { AssetStats, InventoryItem, StoreCustomFieldDef } from '@/src/types/item';

export default function ManageItemsScreen() {
  const role = useAuthStore((s) => s.role);
  const isAdmin = role === 'store_admin';

  const [items, setItems] = useState<InventoryItem[]>([]);
  const [assetStats, setAssetStats] = useState<AssetStats | null>(null);
  const [storeCustomFields, setStoreCustomFields] = useState<StoreCustomFieldDef[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [modalVisible, setModalVisible] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);

  // Clear tenant-cached inventory on logout or account switch
  useEffect(() => {
    return registerTenantCacheResetListener(() => {
      setItems([]);
      setAssetStats(null);
      setStoreCustomFields([]);
      setErrorMessage(null);
      setModalVisible(false);
      setEditingItem(null);
    });
  }, []);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const [itemsRes, statsRes, storeCfg] = await Promise.all([
        getItemsApi(1, 100),
        getAssetStatsApi().catch(() => null),
        getStoreConfigApi().catch(() => null),
      ]);
      setItems(itemsRes.data || []);
      if (statsRes) setAssetStats(statsRes);
      if (storeCfg?.productCustomFields) {
        setStoreCustomFields(storeCfg.productCustomFields);
      }
    } catch (err) {
      setErrorMessage(extractApiErrorMessage(err, 'Unable to load inventory items.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  const handleOpenAdd = () => {
    setEditingItem(null);
    setModalVisible(true);
  };

  const handleOpenEdit = (item: InventoryItem) => {
    setEditingItem(item);
    setModalVisible(true);
  };

  const handleSaved = () => {
    void loadInventory();
  };

  const handleDelete = async (item: InventoryItem) => {
    try {
      await deleteItemApi(item._id);
      await loadInventory();
    } catch (err) {
      setErrorMessage(extractApiErrorMessage(err, 'Failed to delete product.'));
    }
  };

  return (
    <View style={styles.container}>
      <InventoryTable
        items={items}
        assetStats={assetStats}
        loading={loading}
        isAdmin={isAdmin}
        errorMessage={errorMessage}
        onRefresh={() => void loadInventory()}
        onAddPress={handleOpenAdd}
        onEditPress={handleOpenEdit}
        onDeletePress={handleDelete}
      />

      <ItemModal
        visible={modalVisible}
        editingItem={editingItem}
        storeCustomFields={storeCustomFields}
        onClose={() => setModalVisible(false)}
        onSaved={handleSaved}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAF4E8',
  },
});
