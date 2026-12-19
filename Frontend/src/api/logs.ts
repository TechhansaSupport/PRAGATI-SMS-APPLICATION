import { apiClient } from '@/src/api/client';
import type { InvoiceRecord } from '@/src/types/billing';

export interface TransactionLog {
  _id?: string;
  storeId?: string;
  id: string;
  date: string;
  user: string;
  action: string;
  item: string;
  invoice: string;
  amount: number;
}

export interface StoreAuditLog {
  _id?: string;
  storeId?: string;
  id: string;
  date: string;
  admin: string;
  type: string;
  details: string;
}

export async function getTransactionsApi(limit = 200): Promise<TransactionLog[]> {
  const response = await apiClient.get<{
    success: boolean;
    count: number;
    data: TransactionLog[];
  }>('/transactions', { params: { limit } });
  return response.data.data || [];
}

export async function getStoreAuditsApi(limit = 200): Promise<StoreAuditLog[]> {
  const response = await apiClient.get<{
    success: boolean;
    count: number;
    data: StoreAuditLog[];
  }>('/audits', { params: { limit } });
  return response.data.data || [];
}

export async function getInvoiceDetailApi(idOrNumber: string): Promise<InvoiceRecord> {
  const response = await apiClient.get<{ success: boolean; data: InvoiceRecord }>(
    `/invoices/${encodeURIComponent(idOrNumber)}`
  );
  return response.data.data;
}
