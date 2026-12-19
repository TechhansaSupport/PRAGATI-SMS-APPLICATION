import { API_BASE_URL, apiClient } from '@/src/api/client';
import type { CreateInvoicePayload, InvoiceRecord } from '@/src/types/billing';

export async function createInvoiceApi(payload: CreateInvoicePayload): Promise<InvoiceRecord> {
  const response = await apiClient.post<{ success: boolean; data: InvoiceRecord }>(
    '/invoices',
    payload
  );
  return response.data.data;
}

export async function finalizeInvoiceApi(invoiceId: string): Promise<InvoiceRecord> {
  const response = await apiClient.post<{ success: boolean; data: InvoiceRecord }>(
    `/invoices/${invoiceId}/finalize`
  );
  return response.data.data;
}

export async function revokeInvoiceApi(invoiceId: string): Promise<void> {
  await apiClient.post(`/invoices/${invoiceId}/revoke`);
}

export async function sendInvoiceEmailApi(
  invoiceIdOrNumber: string,
  email?: string
): Promise<{ success: boolean; message: string }> {
  const response = await apiClient.post<{ success: boolean; message: string }>(
    `/invoices/${invoiceIdOrNumber}/email`,
    email ? { email } : {}
  );
  return response.data;
}

export async function sendInvoiceSmsApi(
  invoiceIdOrNumber: string,
  phone?: string
): Promise<{ success: boolean; message: string }> {
  const response = await apiClient.post<{ success: boolean; message: string }>(
    `/invoices/${invoiceIdOrNumber}/sms`,
    phone ? { phone } : {}
  );
  return response.data;
}

export async function sendInvoiceWhatsappApi(
  invoiceIdOrNumber: string,
  phone?: string
): Promise<{ success: boolean; message: string }> {
  const response = await apiClient.post<{ success: boolean; message: string }>(
    `/invoices/${invoiceIdOrNumber}/whatsapp`,
    phone ? { phone } : {}
  );
  return response.data;
}

export function getPublicInvoicePdfUrl(
  invoiceNumber: string,
  downloadToken?: string
): string {
  const base = API_BASE_URL.replace(/\/+$/, '');
  const tokenQuery = downloadToken ? `?token=${encodeURIComponent(downloadToken)}` : '';
  return `${base}/invoices/public/${encodeURIComponent(invoiceNumber)}/download${tokenQuery}`;
}

export async function getStorePaymentConfigApi(): Promise<{
  cardNumber?: string;
  upiId?: string;
  name?: string;
}> {
  const response = await apiClient.get<{
    success: boolean;
    data: { cardNumber?: string; upiId?: string; name?: string };
  }>('/store');
  return response.data?.data ?? {};
}
