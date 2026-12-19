import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { extractApiErrorMessage } from '@/src/api/client';
import { getPublicInvoicePdfUrl } from '@/src/api/invoices';
import { getItemsApi } from '@/src/api/items';
import {
  processReturnOrReplacementApi,
  searchInvoicesForReturnApi,
} from '@/src/api/returns';
import { registerTenantCacheResetListener } from '@/src/store/authStore';
import { useNotificationStore } from '@/src/store/notificationStore';
import type {
  InvoiceRecord,
  ReturnItemCondition,
  ReturnOperationType,
  ReturnRecord,
  SinglePaymentMethod,
} from '@/src/types/billing';
import type { InventoryItem } from '@/src/types/item';

const DEFECT_REASONS = [
  'Defective',
  'Damaged',
  'Broken',
  'Not Working',
  'Missing Parts',
  'Other',
];

const PAYMENT_OPTIONS: SinglePaymentMethod[] = ['Cash', 'UPI', 'Card'];

type WizardStep = 1 | 2 | 3;

type InvoiceLineItem = InvoiceRecord['items'][number];

function formatDateIN(dateStr?: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

function getReturnBadgeLabel(inv: InvoiceRecord): string {
  const records = inv.returnRecords || [];
  if (records.length > 0 && records.every((r) => r.type === 'replacement')) {
    return 'ALREADY REPLACED';
  }
  return 'ALREADY REFUNDED';
}

function calculatePaidPerUnit(item: InvoiceLineItem, invoice: InvoiceRecord): number {
  if (
    Array.isArray(invoice.items) &&
    invoice.items.length === 1 &&
    Number(invoice.total) > 0
  ) {
    const q = Number(item.quantity) || 1;
    return Math.round(Number(invoice.total) / q);
  }
  const unitBase = Number(item.price || 0);
  const discRate = Number(item.discountRate || 0);
  let taxRate = Number(item.taxRate || 0);
  if (Number(invoice.tax) > 0) {
    const hasItemTax = invoice.items.some((it) => Number(it.taxRate || 0) > 0);
    if (!hasItemTax) {
      const taxableBase = Number(invoice.subtotal) - (Number(invoice.discountTotal) || 0);
      if (taxableBase > 0) {
        taxRate = (Number(invoice.tax) / taxableBase) * 100;
      }
    }
  }
  return Math.round(unitBase * (1 - discRate / 100) * (1 + taxRate / 100));
}

function parseSerialList(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function ReturnRefundModal() {
  const fetchNotifications = useNotificationStore((s) => s.fetchNotifications);

  const [operation, setOperation] = useState<ReturnOperationType>('replacement');
  const [step, setStep] = useState<WizardStep>(1);

  // Step 1: Search Sales
  const [searchQuery, setSearchQuery] = useState('');
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [searching, setSearching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Step 2: Verify Item
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceRecord | null>(null);
  const [selectedLineIndex, setSelectedLineIndex] = useState<number | null>(null);
  const [returnQty, setReturnQty] = useState(1);
  const [selectedSerial, setSelectedSerial] = useState('');
  const [condition, setCondition] = useState<ReturnItemCondition>('good');
  const [defectReason, setDefectReason] = useState('Defective');
  const [defectNote, setDefectNote] = useState('');

  // Step 3: Exchange / Refund
  const [catalogItems, setCatalogItems] = useState<InventoryItem[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [repSearch, setRepSearch] = useState('');
  const [selectedReplacement, setSelectedReplacement] = useState<InventoryItem | null>(null);
  const [selectedRepSerial, setSelectedRepSerial] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<SinglePaymentMethod>('Cash');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completedRecord, setCompletedRecord] = useState<ReturnRecord | null>(null);

  useEffect(() => {
    return registerTenantCacheResetListener(() => {
      setInvoices([]);
      setSelectedInvoice(null);
      setCatalogItems([]);
      setCompletedRecord(null);
      setStep(1);
    });
  }, []);

  const searchSales = useCallback(async (q: string) => {
    setSearching(true);
    setErrorMsg(null);
    try {
      const res = await searchInvoicesForReturnApi(q);
      setInvoices(res.data);
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err, 'Unable to search sales invoices.'));
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    void searchSales('');
  }, [searchSales]);

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const res = await getItemsApi(1, 100);
      setCatalogItems(res.data || []);
    } catch {
      // Handled when selecting replacement
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  const selectedLineItem =
    selectedInvoice && selectedLineIndex !== null
      ? selectedInvoice.items[selectedLineIndex]
      : null;

  const originalPaidPerUnit = useMemo(() => {
    if (!selectedInvoice || !selectedLineItem) return 0;
    return calculatePaidPerUnit(selectedLineItem, selectedInvoice);
  }, [selectedInvoice, selectedLineItem]);

  const originalPaidTotal = useMemo(() => {
    if (!selectedInvoice || !selectedLineItem) return 0;
    if (
      selectedInvoice.items.length === 1 &&
      returnQty === (selectedLineItem.quantity || 1) &&
      Number(selectedInvoice.total) > 0
    ) {
      return Math.round(Number(selectedInvoice.total));
    }
    return Math.round(originalPaidPerUnit * returnQty);
  }, [selectedInvoice, selectedLineItem, originalPaidPerUnit, returnQty]);

  const availableReplacementSerials = useMemo(() => {
    if (!selectedReplacement) return [];
    return (selectedReplacement.inventoryUnits || [])
      .filter(
        (u) =>
          u.status === 'available' &&
          typeof u.serialNumber === 'string' &&
          u.serialNumber.trim() !== ''
      )
      .map((u) => String(u.serialNumber).trim());
  }, [selectedReplacement]);

  const replacementPrice = selectedReplacement
    ? Number(selectedReplacement.pricing?.sellingPrice ?? selectedReplacement.price ?? 0)
    : 0;
  const priceDifference = Math.max(0, Math.round(replacementPrice - originalPaidTotal));

  const filteredCatalog = useMemo(() => {
    const q = repSearch.trim().toLowerCase();
    return catalogItems.filter((it) => {
      if (it.availableStock <= 0) return false;
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        (it.companyName || '').toLowerCase().includes(q)
      );
    });
  }, [catalogItems, repSearch]);

  const handleSelectInvoice = (inv: InvoiceRecord) => {
    setErrorMsg(null);
    setSelectedInvoice(inv);
    setSelectedLineIndex(null);
    setReturnQty(1);
    setSelectedSerial('');
    setCondition('good');
    setDefectReason('Defective');
    setDefectNote('');
    setSelectedReplacement(null);
    setSelectedRepSerial('');
    setCompletedRecord(null);

    // Pre-select first eligible item
    const firstEligibleIdx = inv.items.findIndex((it) => !it.isFullyReturned);
    if (firstEligibleIdx !== -1) {
      setSelectedLineIndex(firstEligibleIdx);
      const item = inv.items[firstEligibleIdx];
      const allSns = parseSerialList(item.serialNumber);
      const returnedSns = (item.returnedSerials || []).map((s) => s.toLowerCase());
      const firstAvailSn = allSns.find((s) => !returnedSns.includes(s.toLowerCase()));
      setSelectedSerial(firstAvailSn || '');
    }

    setStep(2);
  };

  const handleGoToStep3 = () => {
    setErrorMsg(null);
    if (!selectedInvoice || !selectedLineItem) {
      setErrorMsg('Please select an eligible item from the invoice.');
      return;
    }
    const lineSerials = parseSerialList(selectedLineItem.serialNumber);
    if (lineSerials.length > 0 && !selectedSerial.trim()) {
      setErrorMsg('Please select or enter the serial number being returned.');
      return;
    }
    if (condition === 'defective' && !defectReason) {
      setErrorMsg('Please select a defect reason.');
      return;
    }
    if (operation === 'replacement') {
      void loadCatalog();
    }
    setPaymentMethod(
      PAYMENT_OPTIONS.includes(selectedInvoice.paymentMethod as SinglePaymentMethod)
        ? (selectedInvoice.paymentMethod as SinglePaymentMethod)
        : 'Cash'
    );
    setStep(3);
  };

  const handleSubmit = async () => {
    if (!selectedInvoice || !selectedLineItem) return;
    setErrorMsg(null);

    if (operation === 'replacement') {
      if (!selectedReplacement) {
        setErrorMsg('Please select a replacement product.');
        return;
      }
      if (replacementPrice < originalPaidTotal) {
        setErrorMsg(
          `Replacement price (₹${Math.round(replacementPrice)}) cannot be lower than paid value (₹${originalPaidTotal}).`
        );
        return;
      }
      if (availableReplacementSerials.length > 0 && !selectedRepSerial) {
        setErrorMsg('Please select a serial number for the replacement product.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload = {
        type: operation,
        originalInvoiceNumber: selectedInvoice.invoiceNumber,
        returnedItem: {
          itemId: String(
            selectedLineItem.id || selectedLineItem._id || selectedLineItem.name
          ),
          name: selectedLineItem.name,
          category: selectedLineItem.category || '',
          brand: selectedLineItem.brand || '',
          variant: selectedLineItem.variant || '',
          quantity: returnQty,
          serialNumber: selectedSerial.trim(),
        },
        condition,
        defectReason: condition === 'defective' ? defectReason : '',
        defectNote: condition === 'defective' ? defectNote.trim() : '',
        notes: notes.trim(),
        ...(operation === 'replacement' && selectedReplacement
          ? {
              replacementItem: {
                itemId: selectedReplacement._id,
                name: selectedReplacement.name,
                category: selectedReplacement.category,
                brand: selectedReplacement.companyName || '',
                variant: selectedReplacement.variant || '',
                serialNumber: selectedRepSerial,
              },
              additionalPaymentMethod: paymentMethod,
            }
          : {
              refundMethod: paymentMethod,
            }),
      };

      const res = await processReturnOrReplacementApi(payload);
      setCompletedRecord(res.data);
      if (condition === 'defective') {
        void fetchNotifications({ silent: true });
      }
      void searchSales(searchQuery);
    } catch (err) {
      setErrorMsg(
        extractApiErrorMessage(err, 'Failed to process return/replacement.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resetWizard = () => {
    setCompletedRecord(null);
    setSelectedInvoice(null);
    setSelectedLineIndex(null);
    setSelectedReplacement(null);
    setSelectedRepSerial('');
    setNotes('');
    setErrorMsg(null);
    setStep(1);
  };

  return (
    <View style={styles.root}>
      {/* Sub-header Portal Badge */}
      <View style={styles.introCard}>
        <View style={styles.introTop}>
          <View style={styles.introIcon}>
            <MaterialIcons name="replay" size={20} color="#A86D14" />
          </View>
          <View style={styles.introCopy}>
            <View style={styles.titleRow}>
              <Text style={styles.mainTitle}>Replace / Refund Management</Text>
            </View>
            <View style={styles.portalBadge}>
              <Text style={styles.portalBadgeText}>FRONTDESK PORTAL</Text>
            </View>
            <Text style={styles.mainSubtitle}>
              Verify original sales, evaluate conditions &amp; process replacements or refunds
            </Text>
          </View>
        </View>
      </View>

      {/* Operation Toggle & 3-Step Indicator */}
      <View style={styles.controlsBar}>
        <View style={styles.opToggle}>
          <Pressable
            onPress={() => setOperation('replacement')}
            disabled={step === 3 && Boolean(completedRecord)}
            style={[
              styles.opBtn,
              operation === 'replacement' && styles.opBtnActive,
            ]}
          >
            <MaterialIcons
              name="sync"
              size={15}
              color={operation === 'replacement' ? '#FFFFFF' : '#5B5144'}
            />
            <Text
              style={[
                styles.opBtnText,
                operation === 'replacement' && styles.opBtnTextActive,
              ]}
            >
              Replacement
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setOperation('refund')}
            disabled={step === 3 && Boolean(completedRecord)}
            style={[styles.opBtn, operation === 'refund' && styles.opBtnActive]}
          >
            <MaterialIcons
              name="attach-money"
              size={15}
              color={operation === 'refund' ? '#FFFFFF' : '#5B5144'}
            />
            <Text
              style={[
                styles.opBtnText,
                operation === 'refund' && styles.opBtnTextActive,
              ]}
            >
              Refund / Return
            </Text>
          </Pressable>
        </View>

        <View style={styles.stepper}>
          {[
            { num: 1 as WizardStep, label: '1. Find Sale' },
            { num: 2 as WizardStep, label: '2. Verify Item' },
            {
              num: 3 as WizardStep,
              label: operation === 'replacement' ? '3. Exchange' : '3. Refund',
            },
          ].map((s, idx) => {
            const active = step === s.num;
            const done = step > s.num;
            return (
              <React.Fragment key={s.num}>
                <View
                  style={[
                    styles.stepPill,
                    active && styles.stepPillActive,
                    done && styles.stepPillDone,
                  ]}
                >
                  <Text
                    style={[
                      styles.stepPillText,
                      active && styles.stepPillTextActive,
                      done && styles.stepPillTextDone,
                    ]}
                  >
                    {s.label}
                  </Text>
                </View>
                {idx < 2 ? <Text style={styles.stepArrow}>→</Text> : null}
              </React.Fragment>
            );
          })}
        </View>
      </View>

      {errorMsg ? (
        <View style={styles.errorBanner}>
          <MaterialIcons name="error-outline" size={17} color="#B91C1C" />
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      ) : null}

      {/* STEP 1: FIND SALE */}
      {step === 1 && (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={searching}
              onRefresh={() => void searchSales(searchQuery)}
            />
          }
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.searchCard}>
            <View style={styles.searchHeadingRow}>
              <MaterialIcons name="search" size={17} color="#A86D14" />
              <Text style={styles.searchHeading}>SEARCH ORIGINAL PURCHASE</Text>
            </View>
            <Text style={styles.searchDesc}>
              Find the customer&apos;s original bill using Invoice Number, Customer Name, Mobile Number, or Purchase Date.
            </Text>

            <View style={styles.searchInputRow}>
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Enter Invoice # (e.g. INV-...), Name, or Phone..."
                placeholderTextColor="#9D9282"
                autoCapitalize="none"
                returnKeyType="search"
                onSubmitEditing={() => void searchSales(searchQuery)}
                style={styles.searchInput}
              />
              <Pressable
                onPress={() => void searchSales(searchQuery)}
                disabled={searching}
                style={styles.findBtnWrap}
              >
                <LinearGradient
                  colors={['#D59B38', '#BA7B1C']}
                  style={styles.findBtn}
                >
                  {searching ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.findBtnText}>Find Sale</Text>
                  )}
                </LinearGradient>
              </Pressable>
            </View>
          </View>

          <View style={styles.resultsHeader}>
            <Text style={styles.resultsCount}>
              SEARCH RESULTS ({invoices.length} SALE{invoices.length === 1 ? '' : 'S'} FOUND)
            </Text>
            <Text style={styles.resultsHint}>Tap invoice to verify</Text>
          </View>

          {searching && invoices.length === 0 ? (
            <View style={styles.emptyCard}>
              <ActivityIndicator size="large" color="#C58B2A" />
            </View>
          ) : invoices.length === 0 ? (
            <View style={styles.emptyCard}>
              <MaterialIcons name="receipt-long" size={40} color="#D4BE98" />
              <Text style={styles.emptyTitle}>No Sales Found</Text>
              <Text style={styles.emptySub}>
                Try searching with another invoice number, name, phone, or date.
              </Text>
            </View>
          ) : (
            invoices.map((inv) => {
              const isRefunded = Boolean(inv.isFullyReturned);
              return (
                <View key={inv._id} style={styles.invoiceCard}>
                  <View style={styles.invTopRow}>
                    <View style={styles.invNumWrap}>
                      <Text style={styles.invNum}>{inv.invoiceNumber}</Text>
                      {isRefunded ? (
                        <View style={styles.refundedPill}>
                          <Text style={styles.refundedPillText}>
                            {getReturnBadgeLabel(inv)}
                          </Text>
                        </View>
                      ) : inv.hasReturns ? (
                        <View style={styles.partialPill}>
                          <Text style={styles.partialPillText}>PARTIAL RETURN</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.invAmount}>₹{Math.round(inv.total)}</Text>
                  </View>

                  <View style={styles.invMetaRow}>
                    <View style={styles.invCustomerCol}>
                      <Text style={styles.invCustomerName}>{inv.customerName}</Text>
                      <Text style={styles.invCustomerPhone}>
                        {inv.customerPhone && inv.customerPhone.trim()
                          ? inv.customerPhone
                          : 'No Phone'}
                      </Text>
                    </View>
                    <View style={styles.invRightMeta}>
                      <Text style={styles.invDate}>{formatDateIN(inv.date)}</Text>
                      <View style={styles.payBadge}>
                        <Text style={styles.payBadgeText}>
                          {(inv.paymentMethod || 'Cash').toUpperCase()}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <Pressable
                    onPress={() => handleSelectInvoice(inv)}
                    style={[
                      styles.selectSaleBtn,
                      isRefunded ? styles.viewRefundedBtn : styles.selectActiveBtn,
                    ]}
                  >
                    <Text
                      style={[
                        styles.selectSaleText,
                        isRefunded && styles.viewRefundedText,
                      ]}
                    >
                      {isRefunded ? 'View Refunded Sale' : 'Select Sale'}
                    </Text>
                  </Pressable>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* STEP 2: VERIFY ITEM */}
      {step === 2 && selectedInvoice && (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <View style={styles.invTopRow}>
              <View>
                <Text style={styles.invNum}>{selectedInvoice.invoiceNumber}</Text>
                <Text style={styles.invCustomerPhone}>
                  {selectedInvoice.customerName} • {formatDateIN(selectedInvoice.date)} •{' '}
                  {selectedInvoice.paymentMethod}
                </Text>
              </View>
              <Pressable onPress={() => setStep(1)} style={styles.changeBtn}>
                <Text style={styles.changeBtnText}>Change</Text>
              </Pressable>
            </View>
          </View>

          {selectedInvoice.isFullyReturned && (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Previous Return / Refund Records</Text>
              {(selectedInvoice.returnRecords || []).map((rec) => (
                <View key={rec._id} style={styles.historyRow}>
                  <Text style={styles.historyRecNum}>
                    {rec.recordNumber} • {rec.type.toUpperCase()}
                  </Text>
                  <Text style={styles.historyDetail}>
                    {rec.returnedItem.name} ({rec.returnedItem.condition.toUpperCase()})
                    {rec.returnedItem.serialNumber
                      ? ` • SN: ${rec.returnedItem.serialNumber}`
                      : ''}
                  </Text>
                  <Text style={styles.historyDetail}>
                    {rec.type === 'refund'
                      ? `Refunded: ₹${Math.round(rec.financials.refundAmount)} (${rec.financials.refundMethod})`
                      : `Replaced with: ${rec.replacementItem?.name || 'Item'} (+₹${Math.round(rec.financials.additionalPayment)})`}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {!selectedInvoice.isFullyReturned && (
            <>
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Select Item to Return</Text>
                {selectedInvoice.items.map((item, idx) => {
                  const fully = Boolean(item.isFullyReturned);
                  const active = selectedLineIndex === idx && !fully;
                  const paidUnit = calculatePaidPerUnit(item, selectedInvoice);
                  return (
                    <Pressable
                      key={`${item.id || item.name}-${idx}`}
                      disabled={fully}
                      onPress={() => {
                        setSelectedLineIndex(idx);
                        setReturnQty(1);
                        const sns = parseSerialList(item.serialNumber);
                        const retSns = (item.returnedSerials || []).map((s) =>
                          s.toLowerCase()
                        );
                        setSelectedSerial(
                          sns.find((s) => !retSns.includes(s.toLowerCase())) || ''
                        );
                      }}
                      style={[
                        styles.lineItemCard,
                        active && styles.lineItemCardActive,
                        fully && styles.lineItemCardDisabled,
                      ]}
                    >
                      <View style={styles.lineItemTop}>
                        <Text style={styles.lineItemName}>{item.name}</Text>
                        <Text style={styles.lineItemPrice}>₹{paidUnit}/unit</Text>
                      </View>
                      <Text style={styles.lineItemMeta}>
                        Sold: {item.quantity} • Remaining Eligible:{' '}
                        {item.remainingReturnableQty ?? item.quantity}
                      </Text>
                      {fully ? (
                        <Text style={styles.returnedWarn}>Already fully returned/replaced</Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>

              {selectedLineItem ? (
                <View style={styles.card}>
                  <Text style={styles.sectionTitle}>Verify Quantity, Serial &amp; Condition</Text>

                  <View style={styles.qtyRow}>
                    <Text style={styles.fieldLabel}>Return Quantity</Text>
                    <View style={styles.qtySteppers}>
                      <Pressable
                        onPress={() => setReturnQty((q) => Math.max(1, q - 1))}
                        style={styles.qtyBtn}
                      >
                        <MaterialIcons name="remove" size={16} color="#14213D" />
                      </Pressable>
                      <Text style={styles.qtyVal}>{returnQty}</Text>
                      <Pressable
                        onPress={() =>
                          setReturnQty((q) =>
                            Math.min(
                              selectedLineItem.remainingReturnableQty ??
                                selectedLineItem.quantity,
                              q + 1
                            )
                          )
                        }
                        style={styles.qtyBtn}
                      >
                        <MaterialIcons name="add" size={16} color="#14213D" />
                      </Pressable>
                    </View>
                  </View>

                  {parseSerialList(selectedLineItem.serialNumber).length > 0 ? (
                    <>
                      <Text style={styles.fieldLabel}>Select Serial Number *</Text>
                      <View style={styles.chipWrap}>
                        {parseSerialList(selectedLineItem.serialNumber).map((sn) => {
                          const alreadyReturned = (
                            selectedLineItem.returnedSerials || []
                          ).some((r) => r.toLowerCase() === sn.toLowerCase());
                          const active = selectedSerial === sn;
                          return (
                            <Pressable
                              key={sn}
                              disabled={alreadyReturned}
                              onPress={() => setSelectedSerial(sn)}
                              style={[
                                styles.snChip,
                                active && styles.snChipActive,
                                alreadyReturned && styles.snChipDisabled,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.snChipText,
                                  active && styles.snChipTextActive,
                                ]}
                              >
                                {sn}
                                {alreadyReturned ? ' (Returned)' : ''}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </>
                  ) : null}

                  <Text style={styles.fieldLabel}>Product Condition *</Text>
                  <View style={styles.condRow}>
                    <Pressable
                      onPress={() => setCondition('good')}
                      style={[
                        styles.condBtn,
                        condition === 'good' && styles.condBtnGood,
                      ]}
                    >
                      <MaterialIcons
                        name="check-circle-outline"
                        size={17}
                        color={condition === 'good' ? '#047857' : '#6F6558'}
                      />
                      <Text
                        style={[
                          styles.condText,
                          condition === 'good' && { color: '#047857' },
                        ]}
                      >
                        Good (Restock)
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => setCondition('defective')}
                      style={[
                        styles.condBtn,
                        condition === 'defective' && styles.condBtnDefect,
                      ]}
                    >
                      <MaterialIcons
                        name="warning-amber"
                        size={17}
                        color={condition === 'defective' ? '#B91C1C' : '#6F6558'}
                      />
                      <Text
                        style={[
                          styles.condText,
                          condition === 'defective' && { color: '#B91C1C' },
                        ]}
                      >
                        Defective (Wastage)
                      </Text>
                    </Pressable>
                  </View>

                  {condition === 'defective' ? (
                    <>
                      <Text style={styles.fieldLabel}>Defect Reason *</Text>
                      <View style={styles.chipWrap}>
                        {DEFECT_REASONS.map((r) => (
                          <Pressable
                            key={r}
                            onPress={() => setDefectReason(r)}
                            style={[
                              styles.snChip,
                              defectReason === r && styles.defectChipActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.snChipText,
                                defectReason === r && { color: '#B91C1C' },
                              ]}
                            >
                              {r}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                      <TextInput
                        value={defectNote}
                        onChangeText={setDefectNote}
                        placeholder="Optional defect note..."
                        placeholderTextColor="#9D9282"
                        style={styles.input}
                      />
                    </>
                  ) : null}

                  <View style={styles.stepFooter}>
                    <Pressable onPress={() => setStep(1)} style={styles.backBtn}>
                      <Text style={styles.backBtnText}>Back</Text>
                    </Pressable>
                    <Pressable onPress={handleGoToStep3} style={styles.nextWrap}>
                      <LinearGradient
                        colors={['#D59B38', '#BA7B1C']}
                        style={styles.nextBtn}
                      >
                        <Text style={styles.nextBtnText}>
                          {operation === 'replacement'
                            ? 'Next: Exchange →'
                            : 'Next: Refund →'}
                        </Text>
                      </LinearGradient>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </>
          )}
        </ScrollView>
      )}

      {/* STEP 3: EXCHANGE / REFUND OR COMPLETED */}
      {step === 3 && completedRecord ? (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.successCard}>
            <MaterialIcons name="check-circle" size={46} color="#047857" />
            <Text style={styles.successTitle}>
              {completedRecord.type === 'replacement'
                ? 'Replacement Completed!'
                : 'Return & Refund Completed!'}
            </Text>
            <Text style={styles.invNum}>{completedRecord.recordNumber}</Text>

            <View style={styles.summaryBox}>
              <Text style={styles.summaryText}>
                Original Invoice: {completedRecord.originalInvoiceNumber}
              </Text>
              <Text style={styles.summaryText}>
                Returned: {completedRecord.returnedItem.name} (
                {completedRecord.returnedItem.condition.toUpperCase()})
              </Text>
              {completedRecord.type === 'replacement' ? (
                <>
                  <Text style={styles.summaryText}>
                    Replacement: {completedRecord.replacementItem?.name}
                  </Text>
                  <Text style={styles.summaryBold}>
                    Additional Paid: ₹
                    {Math.round(completedRecord.financials.additionalPayment)} (
                    {completedRecord.financials.additionalPaymentMethod})
                  </Text>
                </>
              ) : (
                <Text style={styles.summaryBold}>
                  Refund Issued: ₹
                  {Math.round(completedRecord.financials.refundAmount)} (
                  {completedRecord.financials.refundMethod})
                </Text>
              )}
            </View>

            <Pressable
              onPress={() => {
                const url = getPublicInvoicePdfUrl(
                  completedRecord.replacementInvoiceNumber || completedRecord.recordNumber,
                  completedRecord.downloadToken
                );
                void Linking.openURL(url);
              }}
              style={styles.pdfBtn}
            >
              <MaterialIcons name="picture-as-pdf" size={18} color="#A86D14" />
              <Text style={styles.pdfBtnText}>Open Official Voucher PDF</Text>
            </Pressable>

            <Pressable onPress={resetWizard} style={styles.nextWrapFull}>
              <LinearGradient
                colors={['#D59B38', '#BA7B1C']}
                style={styles.nextBtn}
              >
                <Text style={styles.nextBtnText}>Process Another Return</Text>
              </LinearGradient>
            </Pressable>
          </View>
        </ScrollView>
      ) : null}

      {step === 3 && !completedRecord && selectedLineItem && (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>
              {operation === 'replacement'
                ? 'Select Replacement Product'
                : 'Confirm Refund Details'}
            </Text>
            <Text style={styles.searchDesc}>
              Original Paid Credit:{' '}
              <Text style={{ fontWeight: '800', color: '#14213D' }}>
                ₹{originalPaidTotal}
              </Text>{' '}
              ({selectedLineItem.name} × {returnQty})
            </Text>

            {operation === 'replacement' ? (
              <>
                <TextInput
                  value={repSearch}
                  onChangeText={setRepSearch}
                  placeholder="Search replacement product..."
                  placeholderTextColor="#9D9282"
                  style={styles.input}
                />
                {loadingCatalog ? (
                  <ActivityIndicator size="small" color="#C58B2A" />
                ) : (
                  <View style={styles.repList}>
                    {filteredCatalog.slice(0, 15).map((item) => {
                      const sp = Number(
                        item.pricing?.sellingPrice ?? item.price ?? 0
                      );
                      const tooCheap = sp < originalPaidTotal;
                      const active = selectedReplacement?._id === item._id;
                      return (
                        <Pressable
                          key={item._id}
                          disabled={tooCheap}
                          onPress={() => {
                            setSelectedReplacement(item);
                            setSelectedRepSerial('');
                          }}
                          style={[
                            styles.lineItemCard,
                            active && styles.lineItemCardActive,
                            tooCheap && styles.lineItemCardDisabled,
                          ]}
                        >
                          <View style={styles.lineItemTop}>
                            <Text style={styles.lineItemName}>{item.name}</Text>
                            <Text style={styles.lineItemPrice}>
                              ₹{Math.round(sp)}
                            </Text>
                          </View>
                          <Text style={styles.lineItemMeta}>
                            Avail: {item.availableStock} • {item.category}
                            {tooCheap ? ` • Below ₹${originalPaidTotal}` : ''}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}

                {availableReplacementSerials.length > 0 ? (
                  <>
                    <Text style={styles.fieldLabel}>Select Replacement Serial # *</Text>
                    <View style={styles.chipWrap}>
                      {availableReplacementSerials.slice(0, 20).map((sn) => (
                        <Pressable
                          key={sn}
                          onPress={() => setSelectedRepSerial(sn)}
                          style={[
                            styles.snChip,
                            selectedRepSerial === sn && styles.snChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.snChipText,
                              selectedRepSerial === sn && styles.snChipTextActive,
                            ]}
                          >
                            {sn}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </>
                ) : null}

                {selectedReplacement ? (
                  <View style={styles.summaryBox}>
                    <Text style={styles.summaryText}>
                      Original Credit: -₹{originalPaidTotal}
                    </Text>
                    <Text style={styles.summaryText}>
                      Replacement Price: ₹{Math.round(replacementPrice)}
                    </Text>
                    <Text style={styles.summaryBold}>
                      Additional Payment: ₹{priceDifference}
                      {priceDifference === 0 ? ' (Equal Exchange)' : ''}
                    </Text>
                  </View>
                ) : null}
              </>
            ) : (
              <View style={styles.summaryBox}>
                <Text style={styles.summaryText}>
                  Condition: {condition.toUpperCase()}
                  {condition === 'defective' ? ` (${defectReason})` : ''}
                </Text>
                <Text style={styles.summaryBold}>
                  Refund Amount: ₹{originalPaidTotal}
                </Text>
              </View>
            )}

            {(operation === 'refund' || priceDifference > 0) && (
              <>
                <Text style={styles.fieldLabel}>
                  {operation === 'refund'
                    ? 'Refund Method'
                    : 'Additional Payment Method'}
                </Text>
                <View style={styles.chipWrap}>
                  {PAYMENT_OPTIONS.map((m) => (
                    <Pressable
                      key={m}
                      onPress={() => setPaymentMethod(m)}
                      style={[
                        styles.snChip,
                        paymentMethod === m && styles.snChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.snChipText,
                          paymentMethod === m && styles.snChipTextActive,
                        ]}
                      >
                        {m}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </>
            )}

            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Optional notes..."
              placeholderTextColor="#9D9282"
              style={styles.input}
            />

            <View style={styles.stepFooter}>
              <Pressable
                onPress={() => setStep(2)}
                disabled={submitting}
                style={styles.backBtn}
              >
                <Text style={styles.backBtnText}>Back</Text>
              </Pressable>
              <Pressable
                onPress={handleSubmit}
                disabled={submitting}
                style={[styles.nextWrap, submitting && { opacity: 0.6 }]}
              >
                <LinearGradient
                  colors={['#D59B38', '#BA7B1C']}
                  style={styles.nextBtn}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.nextBtnText}>
                      {operation === 'replacement'
                        ? 'Process Replacement'
                        : 'Process Refund'}
                    </Text>
                  )}
                </LinearGradient>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      )}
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
  introCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 15,
    padding: 13,
    borderWidth: 1,
    borderColor: '#EADCC5',
    marginBottom: 10,
  },
  introTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  introIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: '#FBF3E2',
    borderWidth: 1,
    borderColor: '#EAD5AC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  introCopy: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  mainTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#14213D',
  },
  portalBadge: {
    alignSelf: 'flex-start',
    marginTop: 4,
    backgroundColor: '#FEF6DF',
    borderWidth: 1,
    borderColor: '#EBD39B',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  portalBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#9A6515',
  },
  mainSubtitle: {
    fontSize: 11.5,
    color: '#6F6558',
    marginTop: 4,
    lineHeight: 16,
  },
  controlsBar: {
    gap: 8,
    marginBottom: 10,
  },
  opToggle: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 11,
    padding: 4,
    borderWidth: 1,
    borderColor: '#EADCC5',
    gap: 4,
  },
  opBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: 8,
  },
  opBtnActive: {
    backgroundColor: '#A97A3E',
  },
  opBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#5B5144',
  },
  opBtnTextActive: {
    color: '#FFFFFF',
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepPill: {
    flex: 1,
    backgroundColor: '#EFE9DE',
    borderRadius: 8,
    paddingVertical: 6,
    alignItems: 'center',
  },
  stepPillActive: {
    backgroundColor: '#14213D',
  },
  stepPillDone: {
    backgroundColor: '#FBF3E2',
    borderWidth: 1,
    borderColor: '#D6A245',
  },
  stepPillText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#7A6E5D',
  },
  stepPillTextActive: {
    color: '#FFFFFF',
  },
  stepPillTextDone: {
    color: '#A86D14',
  },
  stepArrow: {
    marginHorizontal: 4,
    fontSize: 12,
    color: '#9A8D7B',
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
  scrollContent: {
    gap: 10,
    paddingBottom: 28,
  },
  searchCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 15,
    padding: 14,
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  searchHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  searchHeading: {
    fontSize: 13,
    fontWeight: '800',
    color: '#14213D',
  },
  searchDesc: {
    fontSize: 12,
    color: '#6F6558',
    marginBottom: 10,
    lineHeight: 17,
  },
  searchInputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    backgroundColor: '#FFFDF9',
    borderWidth: 1.2,
    borderColor: '#E5D8C3',
    borderRadius: 10,
    paddingHorizontal: 11,
    height: 44,
    fontSize: 12.5,
    color: '#2B241B',
  },
  findBtnWrap: {
    borderRadius: 10,
    overflow: 'hidden',
  },
  findBtn: {
    height: 44,
    paddingHorizontal: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  findBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  resultsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 2,
    marginTop: 2,
  },
  resultsCount: {
    fontSize: 11,
    fontWeight: '800',
    color: '#6F6558',
  },
  resultsHint: {
    fontSize: 11,
    color: '#9A8D7B',
    fontWeight: '600',
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 15,
    padding: 26,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#14213D',
    marginTop: 8,
  },
  emptySub: {
    fontSize: 12,
    color: '#6F6558',
    textAlign: 'center',
    marginTop: 4,
  },
  invoiceCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 13,
    borderWidth: 1,
    borderColor: '#EADCC5',
    gap: 8,
  },
  invTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  invNumWrap: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  invNum: {
    fontSize: 13,
    fontWeight: '800',
    color: '#A86D14',
  },
  refundedPill: {
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  refundedPillText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#BE123C',
  },
  partialPill: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  partialPillText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#B45309',
  },
  invAmount: {
    fontSize: 15,
    fontWeight: '800',
    color: '#14213D',
  },
  invMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  invCustomerCol: {
    flex: 1,
  },
  invCustomerName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#2B241B',
  },
  invCustomerPhone: {
    fontSize: 11.5,
    color: '#6F6558',
    marginTop: 1,
  },
  invRightMeta: {
    alignItems: 'flex-end',
    gap: 4,
  },
  invDate: {
    fontSize: 11.5,
    color: '#6F6558',
    fontWeight: '600',
  },
  payBadge: {
    backgroundColor: '#F6F1E7',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: '#E6DAC4',
  },
  payBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#4B4338',
  },
  selectSaleBtn: {
    borderRadius: 9,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectActiveBtn: {
    backgroundColor: '#1C1917',
  },
  viewRefundedBtn: {
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
  },
  selectSaleText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  viewRefundedText: {
    color: '#BE123C',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 15,
    padding: 14,
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#14213D',
    marginBottom: 8,
  },
  changeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#FBF3E2',
    borderWidth: 1,
    borderColor: '#DFC38D',
  },
  changeBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#A86D14',
  },
  historyRow: {
    backgroundColor: '#FBF7EE',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#EADCC5',
    marginBottom: 8,
    gap: 2,
  },
  historyRecNum: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#A86D14',
  },
  historyDetail: {
    fontSize: 12,
    color: '#4B4338',
  },
  lineItemCard: {
    borderWidth: 1.2,
    borderColor: '#E5D8C3',
    borderRadius: 11,
    padding: 11,
    marginBottom: 8,
    backgroundColor: '#FFFDF9',
  },
  lineItemCardActive: {
    borderColor: '#C58B2A',
    backgroundColor: '#FBF3E2',
  },
  lineItemCardDisabled: {
    opacity: 0.5,
  },
  lineItemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  lineItemName: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '800',
    color: '#14213D',
  },
  lineItemPrice: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#A86D14',
  },
  lineItemMeta: {
    fontSize: 11.5,
    color: '#6F6558',
    marginTop: 2,
  },
  returnedWarn: {
    fontSize: 11,
    color: '#B91C1C',
    fontWeight: '700',
    marginTop: 3,
  },
  qtyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  qtySteppers: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  qtyBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#FBF5E8',
    borderWidth: 1,
    borderColor: '#E5D8C3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyVal: {
    fontSize: 15,
    fontWeight: '800',
    color: '#14213D',
    minWidth: 20,
    textAlign: 'center',
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#3E3427',
    marginBottom: 6,
    marginTop: 6,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginBottom: 10,
  },
  snChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#E5D8C3',
    backgroundColor: '#FFFDF9',
  },
  snChipActive: {
    borderColor: '#C58B2A',
    backgroundColor: '#FBF3E2',
  },
  defectChipActive: {
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
  },
  snChipDisabled: {
    opacity: 0.45,
  },
  snChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4B4338',
  },
  snChipTextActive: {
    color: '#A86D14',
  },
  condRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  condBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1.2,
    borderColor: '#E5D8C3',
    backgroundColor: '#FFFDF9',
  },
  condBtnGood: {
    borderColor: '#A7F3D0',
    backgroundColor: '#ECFDF5',
  },
  condBtnDefect: {
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
  },
  condText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#5B5144',
  },
  input: {
    backgroundColor: '#FFFDF9',
    borderWidth: 1.2,
    borderColor: '#E5D8C3',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13.5,
    color: '#2B241B',
    marginBottom: 10,
  },
  repList: {
    marginBottom: 8,
  },
  summaryBox: {
    backgroundColor: '#FBF7EE',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#EADCC5',
    gap: 4,
    marginVertical: 10,
    width: '100%',
  },
  summaryText: {
    fontSize: 12.5,
    color: '#4B4338',
    fontWeight: '600',
  },
  summaryBold: {
    fontSize: 14.5,
    color: '#14213D',
    fontWeight: '800',
    marginTop: 4,
  },
  stepFooter: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  backBtn: {
    paddingHorizontal: 18,
    height: 44,
    borderRadius: 11,
    borderWidth: 1.2,
    borderColor: '#D7C8B0',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFDF9',
  },
  backBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#5B5144',
  },
  nextWrap: {
    flex: 1,
    borderRadius: 11,
    overflow: 'hidden',
  },
  nextWrapFull: {
    width: '100%',
    borderRadius: 11,
    overflow: 'hidden',
  },
  nextBtn: {
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  successCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  successTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#14213D',
    marginTop: 8,
  },
  pdfBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#FBF3E2',
    borderWidth: 1.2,
    borderColor: '#DFC38D',
    borderRadius: 11,
    paddingVertical: 10,
    marginBottom: 10,
  },
  pdfBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#A86D14',
  },
});
