import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { extractApiErrorMessage } from '@/src/api/client';
import {
  getInvoiceDetailApi,
  getStoreAuditsApi,
  getTransactionsApi,
  type StoreAuditLog,
  type TransactionLog,
} from '@/src/api/logs';
import { getReturnRecordsApi } from '@/src/api/returns';
import { InvoiceDetailModal } from '@/src/components/InvoiceDetailModal';
import { registerTenantCacheResetListener } from '@/src/store/authStore';
import type { InvoiceRecord, ReturnRecord } from '@/src/types/billing';

type LogsTab = 'transactions' | 'audits' | 'returns';

function getActionBadgeStyle(action: string) {
  const lower = action.toLowerCase();
  if (lower.includes('refund') || lower.includes('return') || lower.includes('delete')) {
    return { bg: '#FFF1F2', border: '#FECDD3', text: '#BE123C' };
  }
  if (lower.includes('replacement') || lower.includes('update')) {
    return { bg: '#FFFBEB', border: '#FDE68A', text: '#B45309' };
  }
  return { bg: '#ECFDF5', border: '#A7F3D0', text: '#047857' };
}

function escapeCsv(val: unknown): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatDateTimeShort(dateStr?: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return `${d.toLocaleDateString('en-IN')}\n${d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  })}`;
}

export function HistoryLogs() {
  const [activeTab, setActiveTab] = useState<LogsTab>('transactions');
  const [search, setSearch] = useState('');

  const [transactions, setTransactions] = useState<TransactionLog[]>([]);
  const [audits, setAudits] = useState<StoreAuditLog[]>([]);
  const [returns, setReturns] = useState<ReturnRecord[]>([]);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Invoice detail modal
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailInvoice, setDetailInvoice] = useState<InvoiceRecord | null>(null);

  useEffect(() => {
    return registerTenantCacheResetListener(() => {
      setTransactions([]);
      setAudits([]);
      setReturns([]);
      setDetailOpen(false);
      setDetailInvoice(null);
      setErrorMsg(null);
    });
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [trxData, auditData, retData] = await Promise.all([
        getTransactionsApi(200),
        getStoreAuditsApi(200),
        getReturnRecordsApi(undefined, 100),
      ]);
      setTransactions(trxData);
      setAudits(auditData);
      setReturns(retData);
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err, 'Unable to load history logs.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!exportNotice) return;
    const t = setTimeout(() => setExportNotice(null), 2200);
    return () => clearTimeout(t);
  }, [exportNotice]);

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return transactions;
    return transactions.filter(
      (t) =>
        (t.invoice || '').toLowerCase().includes(q) ||
        (t.user || '').toLowerCase().includes(q) ||
        (t.action || '').toLowerCase().includes(q) ||
        (t.item || '').toLowerCase().includes(q) ||
        (t.date || '').toLowerCase().includes(q)
    );
  }, [transactions, search]);

  const filteredAudits = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return audits;
    return audits.filter(
      (a) =>
        (a.admin || '').toLowerCase().includes(q) ||
        (a.type || '').toLowerCase().includes(q) ||
        (a.details || '').toLowerCase().includes(q) ||
        (a.date || '').toLowerCase().includes(q)
    );
  }, [audits, search]);

  const filteredReturns = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return returns;
    return returns.filter(
      (r) =>
        (r.recordNumber || '').toLowerCase().includes(q) ||
        (r.originalInvoiceNumber || '').toLowerCase().includes(q) ||
        (r.customer?.name || '').toLowerCase().includes(q) ||
        (r.customer?.phone || '').toLowerCase().includes(q) ||
        (r.returnedItem?.name || '').toLowerCase().includes(q) ||
        (r.processedBy || '').toLowerCase().includes(q)
    );
  }, [returns, search]);

  const handleOpenInvoice = async (invoiceOrRecordNumber: string) => {
    if (!invoiceOrRecordNumber) return;
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    setDetailInvoice(null);
    try {
      const inv = await getInvoiceDetailApi(invoiceOrRecordNumber);
      setDetailInvoice(inv);
    } catch (err) {
      setDetailError(extractApiErrorMessage(err, 'Invoice details not found.'));
    } finally {
      setDetailLoading(false);
    }
  };

  const handleExport = async () => {
    let csv = '';
    let filename = 'sms-logs.csv';

    if (activeTab === 'transactions') {
      filename = 'transactions-log.csv';
      csv = [
        'Date,Invoice,User,Action,Item,Amount',
        ...filteredTransactions.map((t) =>
          [t.date, t.invoice, t.user, t.action, t.item, t.amount]
            .map(escapeCsv)
            .join(',')
        ),
      ].join('\n');
    } else if (activeTab === 'audits') {
      filename = 'system-audits.csv';
      csv = [
        'Date,Admin,Type,Details',
        ...filteredAudits.map((a) =>
          [a.date, a.admin, a.type, a.details].map(escapeCsv).join(',')
        ),
      ].join('\n');
    } else {
      filename = 'returns-replacements.csv';
      csv = [
        'Record #,Type,Original Invoice,Customer,Returned Item,Condition,Processed By,Amount',
        ...filteredReturns.map((r) =>
          [
            r.recordNumber,
            r.type,
            r.originalInvoiceNumber,
            r.customer?.name || '',
            r.returnedItem?.name || '',
            r.returnedItem?.condition || '',
            r.processedBy,
            r.type === 'refund'
              ? r.financials?.refundAmount || 0
              : r.financials?.additionalPayment || 0,
          ]
            .map(escapeCsv)
            .join(',')
        ),
      ].join('\n');
    }

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
      setExportNotice(`Exported ${filename}`);
      return;
    }

    try {
      await Share.share({
        title: filename,
        message: csv,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  return (
    <View style={styles.root}>
      {/* Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <MaterialIcons name="history" size={22} color="#C58B2A" />
          <View style={styles.headerText}>
            <Text style={styles.pageTitle}>History &amp; Logs</Text>
            <Text style={styles.pageSubtitle}>
              Audit trail of transactions and system changes.
            </Text>
          </View>
        </View>

        <Pressable
          onPress={() => void handleExport()}
          style={({ pressed }) => [styles.exportBtn, pressed && { opacity: 0.85 }]}
        >
          <MaterialIcons name="download" size={16} color="#5B4D3C" />
          <Text style={styles.exportText}>Export</Text>
        </Pressable>
      </View>

      {exportNotice ? (
        <View style={styles.noticePill}>
          <Text style={styles.noticeText}>{exportNotice}</Text>
        </View>
      ) : null}

      {/* Search */}
      <View style={styles.searchBox}>
        <MaterialIcons name="search" size={19} color="#9A8D7B" />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search logs..."
          placeholderTextColor="#9D9282"
          autoCapitalize="none"
          style={styles.searchInput}
        />
        {search.length > 0 ? (
          <Pressable onPress={() => setSearch('')} hitSlop={8}>
            <MaterialIcons name="close" size={17} color="#9A8D7B" />
          </Pressable>
        ) : null}
      </View>

      {/* Sub-Tabs */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabScroll}
        contentContainerStyle={styles.tabRow}
      >
        <SubTab
          active={activeTab === 'transactions'}
          icon="attach-money"
          label="Transactions"
          onPress={() => setActiveTab('transactions')}
        />
        <SubTab
          active={activeTab === 'audits'}
          icon="verified-user"
          label="System Audits"
          onPress={() => setActiveTab('audits')}
        />
        <SubTab
          active={activeTab === 'returns'}
          icon="replay"
          label={`Returns & Replacements (${returns.length})`}
          onPress={() => setActiveTab('returns')}
        />
      </ScrollView>

      {errorMsg ? (
        <View style={styles.errorBanner}>
          <MaterialIcons name="error-outline" size={17} color="#B91C1C" />
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      ) : null}

      {/* Content */}
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={() => void loadAll()} />
        }
        showsVerticalScrollIndicator={false}
      >
        {loading &&
        transactions.length === 0 &&
        audits.length === 0 &&
        returns.length === 0 ? (
          <View style={styles.emptyCard}>
            <ActivityIndicator size="large" color="#C58B2A" />
            <Text style={styles.emptySub}>Loading audit logs...</Text>
          </View>
        ) : null}

        {/* TRANSACTIONS TAB */}
        {activeTab === 'transactions' &&
          !loading &&
          filteredTransactions.length === 0 && (
            <EmptyBox icon="receipt-long" text="No transactions found." />
          )}

        {activeTab === 'transactions' &&
          filteredTransactions.map((trx, idx) => {
            const badge = getActionBadgeStyle(trx.action || '');
            return (
              <View key={trx._id || `${trx.id}-${idx}`} style={styles.logCard}>
                <View style={styles.logTopRow}>
                  <View style={styles.logInvoiceWrap}>
                    <Text style={styles.invoiceText}>{trx.invoice || trx.id}</Text>
                    <View
                      style={[
                        styles.actionPill,
                        { backgroundColor: badge.bg, borderColor: badge.border },
                      ]}
                    >
                      <Text style={[styles.actionText, { color: badge.text }]}>
                        {trx.action}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.amountText}>
                    ₹{Math.round(Math.abs(trx.amount || 0))}
                  </Text>
                </View>

                <Text style={styles.itemText}>{trx.item}</Text>

                <View style={styles.logFooterRow}>
                  <View style={styles.logMeta}>
                    <Text style={styles.metaBold}>{trx.user}</Text>
                    <Text style={styles.metaDate}>
                      {formatDateTimeShort(trx.date).replace('\n', ' • ')}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => void handleOpenInvoice(trx.invoice)}
                    style={styles.viewBtn}
                  >
                    <MaterialIcons name="visibility" size={16} color="#A86D14" />
                    <Text style={styles.viewBtnText}>View</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}

        {/* SYSTEM AUDITS TAB */}
        {activeTab === 'audits' && !loading && filteredAudits.length === 0 && (
          <EmptyBox icon="verified-user" text="No system audits found." />
        )}

        {activeTab === 'audits' &&
          filteredAudits.map((audit, idx) => {
            const badge = getActionBadgeStyle(audit.type || '');
            return (
              <View key={audit._id || `${audit.id}-${idx}`} style={styles.logCard}>
                <View style={styles.logTopRow}>
                  <View
                    style={[
                      styles.actionPill,
                      { backgroundColor: badge.bg, borderColor: badge.border },
                    ]}
                  >
                    <Text style={[styles.actionText, { color: badge.text }]}>
                      {audit.type}
                    </Text>
                  </View>
                  <Text style={styles.metaDate}>{audit.date}</Text>
                </View>
                <Text style={styles.itemText}>{audit.details}</Text>
                <Text style={styles.metaBold}>By: {audit.admin}</Text>
              </View>
            );
          })}

        {/* RETURNS & REPLACEMENTS TAB */}
        {activeTab === 'returns' && !loading && filteredReturns.length === 0 && (
          <EmptyBox icon="replay" text="No returns or replacements found." />
        )}

        {activeTab === 'returns' &&
          filteredReturns.map((rec) => {
            const isRefund = rec.type === 'refund';
            const badge = isRefund
              ? { bg: '#FFF1F2', border: '#FECDD3', text: '#BE123C' }
              : { bg: '#FFFBEB', border: '#FDE68A', text: '#B45309' };
            const amount = isRefund
              ? rec.financials?.refundAmount || 0
              : rec.financials?.additionalPayment || 0;

            return (
              <View key={rec._id} style={styles.logCard}>
                <View style={styles.logTopRow}>
                  <View style={styles.logInvoiceWrap}>
                    <Text style={styles.invoiceText}>{rec.recordNumber}</Text>
                    <View
                      style={[
                        styles.actionPill,
                        { backgroundColor: badge.bg, borderColor: badge.border },
                      ]}
                    >
                      <Text style={[styles.actionText, { color: badge.text }]}>
                        {rec.type.toUpperCase()}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.amountText}>₹{Math.round(amount)}</Text>
                </View>

                <Text style={styles.itemText}>
                  Returned: {rec.returnedItem?.name} (
                  {(rec.returnedItem?.condition || '').toUpperCase()})
                  {rec.returnedItem?.serialNumber
                    ? ` • SN: ${rec.returnedItem.serialNumber}`
                    : ''}
                  {rec.replacementItem?.name
                    ? `\nReplaced with: ${rec.replacementItem.name}`
                    : ''}
                </Text>

                <View style={styles.logFooterRow}>
                  <View style={styles.logMeta}>
                    <Text style={styles.metaBold}>
                      {rec.customer?.name || 'Walk-in'} • Orig: {rec.originalInvoiceNumber}
                    </Text>
                    <Text style={styles.metaDate}>
                      {formatDateTimeShort(rec.createdAt).replace('\n', ' • ')} • By{' '}
                      {rec.processedBy}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() =>
                      void handleOpenInvoice(
                        rec.replacementInvoiceNumber || rec.recordNumber
                      )
                    }
                    style={styles.viewBtn}
                  >
                    <MaterialIcons name="visibility" size={16} color="#A86D14" />
                    <Text style={styles.viewBtnText}>View</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
      </ScrollView>

      <InvoiceDetailModal
        visible={detailOpen}
        invoice={detailInvoice}
        loading={detailLoading}
        error={detailError}
        onClose={() => setDetailOpen(false)}
      />
    </View>
  );
}

function SubTab({
  active,
  icon,
  label,
  onPress,
}: {
  active: boolean;
  icon: React.ComponentProps<typeof MaterialIcons>['name'];
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.subTab, active && styles.subTabActive]}
    >
      <MaterialIcons
        name={icon}
        size={15}
        color={active ? '#A86D14' : '#7A6E5D'}
      />
      <Text style={[styles.subTabText, active && styles.subTabTextActive]}>
        {label}
      </Text>
    </Pressable>
  );
}

function EmptyBox({
  icon,
  text,
}: {
  icon: React.ComponentProps<typeof MaterialIcons>['name'];
  text: string;
}) {
  return (
    <View style={styles.emptyCard}>
      <MaterialIcons name={icon} size={38} color="#D4BE98" />
      <Text style={styles.emptySub}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FAF4E8',
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  flex: {
    flex: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerText: {
    flex: 1,
  },
  pageTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#14213D',
  },
  pageSubtitle: {
    fontSize: 11.5,
    color: '#6F6558',
    marginTop: 1,
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.2,
    borderColor: '#E5D8C3',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
  },
  exportText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4B4338',
  },
  noticePill: {
    alignSelf: 'flex-start',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginBottom: 8,
  },
  noticeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#047857',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.2,
    borderColor: '#E5D8C3',
    borderRadius: 11,
    paddingHorizontal: 11,
    height: 42,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: '#2B241B',
  },
  tabScroll: {
    flexGrow: 0,
    marginBottom: 10,
  },
  tabRow: {
    gap: 8,
    paddingRight: 8,
  },
  subTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5D8C3',
  },
  subTabActive: {
    backgroundColor: '#FBF3E2',
    borderColor: '#C58B2A',
    borderBottomWidth: 2.5,
  },
  subTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6F6558',
  },
  subTabTextActive: {
    color: '#14213D',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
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
  listContent: {
    gap: 9,
    paddingBottom: 18,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 15,
    padding: 26,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EADCC5',
    gap: 8,
  },
  emptySub: {
    fontSize: 12.5,
    color: '#6F6558',
    fontWeight: '600',
  },
  logCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 13,
    borderWidth: 1,
    borderColor: '#EADCC5',
    gap: 7,
  },
  logTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  logInvoiceWrap: {
    flex: 1,
    gap: 4,
  },
  invoiceText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#14213D',
  },
  actionPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  actionText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  amountText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#A86D14',
  },
  itemText: {
    fontSize: 12.5,
    color: '#4B4338',
    lineHeight: 18,
  },
  logFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 7,
    borderTopWidth: 1,
    borderTopColor: '#F4ECDD',
    gap: 8,
  },
  logMeta: {
    flex: 1,
  },
  metaBold: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2B241B',
  },
  metaDate: {
    fontSize: 11,
    color: '#8C7E6A',
    marginTop: 1,
  },
  viewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FBF3E2',
    borderWidth: 1,
    borderColor: '#DFC38D',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  viewBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#A86D14',
  },
});
