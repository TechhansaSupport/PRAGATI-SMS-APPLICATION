import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { extractApiErrorMessage } from '@/src/api/client';
import {
  getPublicInvoicePdfUrl,
  sendInvoiceEmailApi,
  sendInvoiceSmsApi,
  sendInvoiceWhatsappApi,
} from '@/src/api/invoices';
import type { InvoiceRecord } from '@/src/types/billing';

interface InvoiceDetailModalProps {
  visible: boolean;
  invoice: InvoiceRecord | null;
  loading?: boolean;
  error?: string | null;
  onClose: () => void;
}

function formatDateTime(dateStr?: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function InvoiceDetailModal({
  visible,
  invoice,
  loading = false,
  error = null,
  onClose,
}: InvoiceDetailModalProps) {
  const [dispatching, setDispatching] = useState<'email' | 'whatsapp' | 'sms' | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [feedbackErr, setFeedbackErr] = useState<string | null>(null);

  const handleClose = () => {
    setFeedback(null);
    setFeedbackErr(null);
    onClose();
  };

  const handleOpenPdf = () => {
    if (!invoice) return;
    const url = getPublicInvoicePdfUrl(
      invoice.invoiceNumber,
      invoice.downloadToken || invoice.returnRecord?.downloadToken
    );
    void Linking.openURL(url);
  };

  const handleDispatch = async (channel: 'email' | 'whatsapp' | 'sms') => {
    if (!invoice) return;
    setFeedback(null);
    setFeedbackErr(null);
    setDispatching(channel);
    const idOrNum = invoice.invoiceNumber || invoice._id;
    try {
      if (channel === 'email') {
        const res = await sendInvoiceEmailApi(idOrNum, invoice.customerEmail);
        setFeedback(res.message || 'Email sent successfully!');
      } else if (channel === 'whatsapp') {
        const res = await sendInvoiceWhatsappApi(idOrNum, invoice.customerPhone);
        setFeedback(res.message || 'WhatsApp sent successfully!');
      } else {
        const res = await sendInvoiceSmsApi(idOrNum, invoice.customerPhone);
        setFeedback(res.message || 'SMS sent successfully!');
      }
    } catch (err) {
      setFeedbackErr(
        extractApiErrorMessage(err, `Failed to send invoice via ${channel}.`)
      );
    } finally {
      setDispatching(null);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
    >
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerMeta}>
              <Text style={styles.title}>
                {invoice?.returnRecord ? 'Voucher / Invoice Detail' : 'Invoice Detail'}
              </Text>
              <Text style={styles.invNumber}>{invoice?.invoiceNumber || 'Loading...'}</Text>
            </View>
            <Pressable onPress={handleClose} hitSlop={10} style={styles.closeBtn}>
              <MaterialIcons name="close" size={20} color="#14213D" />
            </Pressable>
          </View>

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color="#C58B2A" />
              <Text style={styles.loadingText}>Loading invoice details...</Text>
            </View>
          ) : error ? (
            <View style={styles.centerBox}>
              <MaterialIcons name="error-outline" size={32} color="#B91C1C" />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : invoice ? (
            <ScrollView showsVerticalScrollIndicator={false}>
              {/* Customer & Billing Meta */}
              <View style={styles.metaCard}>
                <MetaRow label="Date" value={formatDateTime(invoice.date)} />
                <MetaRow label="Customer" value={invoice.customerName || 'Walk-in'} />
                <MetaRow
                  label="Phone"
                  value={invoice.customerPhone || 'No Phone'}
                />
                {invoice.customerEmail ? (
                  <MetaRow label="Email" value={invoice.customerEmail} />
                ) : null}
                <MetaRow label="Payment" value={invoice.paymentMethod || 'Cash'} />
                <MetaRow label="Billed By" value={invoice.billedBy || 'Store'} />
              </View>

              {/* Linked Return Record */}
              {invoice.returnRecord ? (
                <View style={styles.returnBanner}>
                  <Text style={styles.returnBannerTitle}>
                    {invoice.returnRecord.type === 'replacement'
                      ? 'REPLACEMENT RECORD'
                      : 'RETURN & REFUND RECORD'}{' '}
                    • {invoice.returnRecord.recordNumber}
                  </Text>
                  <Text style={styles.returnBannerText}>
                    Returned: {invoice.returnRecord.returnedItem?.name} (
                    {(invoice.returnRecord.returnedItem?.condition || '').toUpperCase()})
                    {invoice.returnRecord.returnedItem?.serialNumber
                      ? ` • SN: ${invoice.returnRecord.returnedItem.serialNumber}`
                      : ''}
                  </Text>
                  {invoice.returnRecord.type === 'refund' ? (
                    <Text style={styles.returnBannerBold}>
                      Refunded: ₹{Math.round(invoice.returnRecord.financials?.refundAmount || 0)} (
                      {invoice.returnRecord.financials?.refundMethod})
                    </Text>
                  ) : (
                    <Text style={styles.returnBannerBold}>
                      Additional Paid: ₹
                      {Math.round(invoice.returnRecord.financials?.additionalPayment || 0)}
                    </Text>
                  )}
                </View>
              ) : null}

              {/* Items */}
              <Text style={styles.sectionTitle}>
                Items ({invoice.items?.length || 0})
              </Text>
              <View style={styles.itemsCard}>
                {(invoice.items || []).map((item, idx) => (
                  <View
                    key={`${item.id || item.name}-${idx}`}
                    style={[
                      styles.itemRow,
                      idx === (invoice.items?.length || 0) - 1 && styles.itemRowLast,
                    ]}
                  >
                    <View style={styles.itemLeft}>
                      <Text style={styles.itemName}>{item.name}</Text>
                      <Text style={styles.itemSub}>
                        Qty: {item.quantity} × ₹{Math.round(item.price || 0)}
                        {item.taxRate ? ` • ${item.taxRate}% GST` : ''}
                        {item.discountRate ? ` • ${item.discountRate}% Off` : ''}
                      </Text>
                      {item.serialNumber ? (
                        <Text style={styles.itemSn}>SN: {item.serialNumber}</Text>
                      ) : null}
                    </View>
                    <Text style={styles.itemTotal}>
                      ₹{Math.round((item.price || 0) * (item.quantity || 1))}
                    </Text>
                  </View>
                ))}
              </View>

              {/* Totals */}
              <View style={styles.totalsCard}>
                <MetaRow label="Subtotal" value={`₹${Math.round(invoice.subtotal || 0)}`} />
                <MetaRow
                  label="Discount"
                  value={`-₹${Math.round(invoice.discountTotal || 0)}`}
                />
                <MetaRow label="Tax" value={`₹${Math.round(invoice.tax || 0)}`} />
                <View style={styles.grandRow}>
                  <Text style={styles.grandLabel}>Total</Text>
                  <Text style={styles.grandVal}>₹{Math.round(invoice.total || 0)}</Text>
                </View>
              </View>

              {feedback ? <Text style={styles.feedbackOk}>{feedback}</Text> : null}
              {feedbackErr ? <Text style={styles.feedbackErr}>{feedbackErr}</Text> : null}

              {/* Actions */}
              <Pressable onPress={handleOpenPdf} style={styles.pdfBtn}>
                <MaterialIcons name="picture-as-pdf" size={18} color="#A86D14" />
                <Text style={styles.pdfBtnText}>Open / Download PDF</Text>
              </Pressable>

              <View style={styles.dispatchRow}>
                <Pressable
                  onPress={() => void handleDispatch('email')}
                  disabled={Boolean(dispatching)}
                  style={styles.dispatchChip}
                >
                  {dispatching === 'email' ? (
                    <ActivityIndicator size="small" color="#14213D" />
                  ) : (
                    <>
                      <MaterialIcons name="email" size={15} color="#14213D" />
                      <Text style={styles.dispatchText}>Email</Text>
                    </>
                  )}
                </Pressable>
                <Pressable
                  onPress={() => void handleDispatch('whatsapp')}
                  disabled={Boolean(dispatching)}
                  style={styles.dispatchChip}
                >
                  {dispatching === 'whatsapp' ? (
                    <ActivityIndicator size="small" color="#047857" />
                  ) : (
                    <>
                      <MaterialIcons name="chat" size={15} color="#047857" />
                      <Text style={styles.dispatchText}>WhatsApp</Text>
                    </>
                  )}
                </Pressable>
                <Pressable
                  onPress={() => void handleDispatch('sms')}
                  disabled={Boolean(dispatching)}
                  style={styles.dispatchChip}
                >
                  {dispatching === 'sms' ? (
                    <ActivityIndicator size="small" color="#A86D14" />
                  ) : (
                    <>
                      <MaterialIcons name="sms" size={15} color="#A86D14" />
                      <Text style={styles.dispatchText}>SMS</Text>
                    </>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metaRow}>
      <Text style={styles.metaLabel}>{label}</Text>
      <Text style={styles.metaValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(20, 33, 61, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '86%',
    padding: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EFE4D1',
    marginBottom: 12,
  },
  headerMeta: {
    flex: 1,
    paddingRight: 10,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: '#14213D',
  },
  invNumber: {
    fontSize: 13,
    fontWeight: '700',
    color: '#A86D14',
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FBF5E8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerBox: {
    paddingVertical: 32,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    color: '#6F6558',
    fontWeight: '600',
  },
  errorText: {
    fontSize: 13,
    color: '#B91C1C',
    fontWeight: '600',
    textAlign: 'center',
  },
  metaCard: {
    backgroundColor: '#FBF7EE',
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#EADCC5',
    marginBottom: 12,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#EFE4D0',
    gap: 10,
  },
  metaLabel: {
    fontSize: 12,
    color: '#6F6558',
    fontWeight: '600',
  },
  metaValue: {
    fontSize: 12.5,
    color: '#14213D',
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'right',
  },
  returnBanner: {
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 12,
    padding: 11,
    marginBottom: 12,
    gap: 3,
  },
  returnBannerTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#BE123C',
  },
  returnBannerText: {
    fontSize: 12,
    color: '#4B4338',
  },
  returnBannerBold: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#9F1239',
    marginTop: 2,
  },
  sectionTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#14213D',
    marginBottom: 6,
  },
  itemsCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EADCC5',
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F3E9D8',
  },
  itemRowLast: {
    borderBottomWidth: 0,
  },
  itemLeft: {
    flex: 1,
  },
  itemName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#14213D',
  },
  itemSub: {
    fontSize: 11.5,
    color: '#6F6558',
    marginTop: 2,
  },
  itemSn: {
    fontSize: 11,
    color: '#9A6515',
    fontWeight: '600',
    marginTop: 2,
  },
  itemTotal: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#14213D',
  },
  totalsCard: {
    backgroundColor: '#FBF7EE',
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#EADCC5',
    marginBottom: 12,
  },
  grandRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  grandLabel: {
    fontSize: 15,
    fontWeight: '800',
    color: '#14213D',
  },
  grandVal: {
    fontSize: 16,
    fontWeight: '800',
    color: '#A86D14',
  },
  feedbackOk: {
    fontSize: 12,
    color: '#047857',
    fontWeight: '600',
    marginBottom: 8,
    textAlign: 'center',
  },
  feedbackErr: {
    fontSize: 12,
    color: '#B91C1C',
    fontWeight: '600',
    marginBottom: 8,
    textAlign: 'center',
  },
  pdfBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#FBF3E2',
    borderWidth: 1.2,
    borderColor: '#DFC38D',
    borderRadius: 11,
    paddingVertical: 11,
    marginBottom: 10,
  },
  pdfBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#A86D14',
  },
  dispatchRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  dispatchChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: '#E5D8C3',
    borderRadius: 10,
    paddingVertical: 10,
    backgroundColor: '#FFFDF9',
  },
  dispatchText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2B241B',
  },
});
