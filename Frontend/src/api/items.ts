import { apiClient } from '@/src/api/client';
import type {
  AssetStats,
  InventoryItem,
  SaveItemPayload,
  StoreInventoryConfig,
} from '@/src/types/item';

export interface GetItemsResponse {
  success: boolean;
  count: number;
  total: number;
  page: number;
  totalPages: number;
  data: InventoryItem[];
}

export async function getItemsApi(page = 1, limit = 100): Promise<GetItemsResponse> {
  const response = await apiClient.get<GetItemsResponse>('/items', {
    params: { page, limit },
  });
  return response.data;
}

export async function getItemByIdApi(id: string): Promise<InventoryItem> {
  const response = await apiClient.get<{ success: boolean; data: InventoryItem }>(`/items/${id}`);
  return response.data.data;
}

export async function getAssetStatsApi(): Promise<AssetStats> {
  const response = await apiClient.get<{ success: boolean; data: AssetStats }>('/items/asset-stats');
  return response.data.data;
}

export async function createItemApi(payload: SaveItemPayload): Promise<InventoryItem> {
  const response = await apiClient.post<{ success: boolean; data: InventoryItem }>('/items', payload);
  return response.data.data;
}

export async function updateItemApi(
  id: string,
  payload: Partial<SaveItemPayload>
): Promise<InventoryItem> {
  const response = await apiClient.put<{ success: boolean; data: InventoryItem }>(
    `/items/${id}`,
    payload
  );
  return response.data.data;
}

export async function deleteItemApi(id: string): Promise<void> {
  await apiClient.delete(`/items/${id}`);
}

export async function getStoreConfigApi(): Promise<StoreInventoryConfig | null> {
  const response = await apiClient.get<{ success: boolean; data: StoreInventoryConfig }>('/store');
  return response.data?.data ?? null;
}
