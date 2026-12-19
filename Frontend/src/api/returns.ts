import { apiClient } from '@/src/api/client';
import type {
  InvoiceRecord,
  ProcessReturnPayload,
  ReturnRecord,
} from '@/src/types/billing';

export async function searchInvoicesForReturnApi(
  query = ''
): Promise<{ count: number; data: InvoiceRecord[] }> {
  const response = await apiClient.get<{
    success: boolean;
    count: number;
    data: InvoiceRecord[];
  }>('/returns/invoices/search', {
    params: query.trim() ? { query: query.trim() } : {},
  });
  return {
    count: response.data.count ?? (response.data.data?.length || 0),
    data: response.data.data || [],
  };
}

export async function processReturnOrReplacementApi(
  payload: ProcessReturnPayload
): Promise<{ success: boolean; message: string; data: ReturnRecord }> {
  const response = await apiClient.post<{
    success: boolean;
    message: string;
    data: ReturnRecord;
  }>('/returns/process', payload);
  return response.data;
}

export async function getReturnRecordsApi(
  type?: 'refund' | 'replacement',
  limit = 100
): Promise<ReturnRecord[]> {
  const response = await apiClient.get<{
    success: boolean;
    count: number;
    data: ReturnRecord[];
  }>('/returns', {
    params: { ...(type ? { type } : {}), limit },
  });
  return response.data.data || [];
}
