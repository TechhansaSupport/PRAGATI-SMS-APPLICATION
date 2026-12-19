import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { extractApiErrorMessage } from '@/src/api/client';
import {
  createInvoiceApi,
  finalizeInvoiceApi,
  getPublicInvoicePdfUrl,
  getStorePaymentConfigApi,
  sendInvoiceEmailApi,
  sendInvoiceSmsApi,
  sendInvoiceWhatsappApi,
} from '@/src/api/invoices';
import { getItemsApi } from '@/src/api/items';
import { registerTenantCacheResetListener } from '@/src/store/authStore';
import { useNotificationStore } from '@/src/store/notificationStore';
import type {
  CartItem,
  InvoiceRecord,
  PaymentMethod,
  SinglePaymentMethod,
  SplitPaymentEntry,
} from '@/src/types/billing';
import type { InventoryItem } from '@/src/types/item';

const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'UPI', 'Card', 'Split Payment'];
const SINGLE_METHODS: SinglePaymentMethod[] = ['Cash', 'UPI', 'Card'];

type PosTab = 'products' | 'invoice';

function generateInvoiceNumber(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yy = String(now.getFullYear()).slice(-2);
  const secs =
    now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const rand = Math.floor(100 + Math.random() * 900);
  return `INV-${dd}-${mm}-${yy}-${secs}-${rand}`;
}

function getAvailableSerials(item: InventoryItem): string[] {
  return (item.inventoryUnits || [])
    .filter((u) => u.status === 'available' && typeof u.serialNumber === 'string' && u.serialNumber.trim() !== '')
    .map((u) => String(u.serialNumber).trim());
}

function isSerializedItem(item: InventoryItem): boolean {
  if (item.trackingType === 'serial') return true;
  return getAvailableSerials(item).length > 0;
}

function formatMoney(val: number): string {
  const rounded = Math.round(val);
  return `₹${rounded}`;
}

export function Billing() {
  const router = useRouter();
  const fetchNotifications = useNotificationStore((s) => s.fetchNotifications);

  const [activeTab, setActiveTab] = useState<PosTab>('products');
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [storeCardNumber, setStoreCardNumber] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All Categories');
  const [showCatPicker, setShowCatPicker] = useState(false);

  // Cart & Customer
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash');
  const [showPaymentPicker, setShowPaymentPicker] = useState(false);
  const [splitAmounts, setSplitAmounts] = useState<Record<SinglePaymentMethod, string>>({
    Cash: '',
    UPI: '',
    Card: '',
  });

  // Serial Selection Modal
  const [snModalItem, setSnModalItem] = useState<InventoryItem | null>(null);
  const [snSelection, setSnSelection] = useState<string[]>([]);

  // 2-step checkout state
  const [completing, setCompleting] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<InvoiceRecord | null>(null);
  const [completedInvoice, setCompletedInvoice] = useState<InvoiceRecord | null>(null);
  const [dispatching, setDispatching] = useState<'email' | 'whatsapp' | 'sms' | null>(null);
  const [dispatchMsg, setDispatchMsg] = useState<string | null>(null);
  const [dispatchErr, setDispatchErr] = useState<string | null>(null);

  // Clear local POS data on logout/account switch
  useEffect(() => {
    return registerTenantCacheResetListener(() => {
      setItems([]);
      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setCustomerEmail('');
      setPendingDraft(null);
      setCompletedInvoice(null);
      setErrorMsg(null);
    });
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [itemsRes, storeCfg] = await Promise.all([
        getItemsApi(1, 100),
        getStorePaymentConfigApi().catch(() => ({ cardNumber: '' })),
      ]);
      setItems(itemsRes.data || []);
      setStoreCardNumber((storeCfg.cardNumber || '').trim());
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err, 'Unable to load available products.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    items.forEach((it) => {
      if (it.category && it.category.trim()) set.add(it.category.trim());
    });
    return ['All Categories', ...Array.from(set).sort()];
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (selectedCategory !== 'All Categories' && it.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      const hitBasic =
        it.name.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        (it.companyName || '').toLowerCase().includes(q) ||
        (it.variant || '').toLowerCase().includes(q) ||
        (it.manufacturer || '').toLowerCase().includes(q) ||
        (it.countryOfOrigin || '').toLowerCase().includes(q) ||
        (it.sku || '').toLowerCase().includes(q) ||
        (it.barcode || '').toLowerCase().includes(q);
      if (hitBasic) return true;
      return getAvailableSerials(it).some((sn) => sn.toLowerCase().includes(q));
    });
  }, [items, search, selectedCategory]);

  // Totals Calculation
  const totals = useMemo(() => {
    let subtotal = 0;
    let discountTotal = 0;
    let tax = 0;
    let count = 0;

    cart.forEach((line) => {
      const lineBase = line.price * line.quantity;
      const lineDiscount = lineBase * ((line.discountRate || 0) / 100);
      const lineTaxable = lineBase - lineDiscount;
      const lineTax = lineTaxable * ((line.taxRate || 0) / 100);
      subtotal += lineBase;
      discountTotal += lineDiscount;
      tax += lineTax;
      count += line.quantity;
    });

    const grandTotal = Math.max(0, subtotal - discountTotal + tax);
    return {
      subtotal: Math.round(subtotal),
      discountTotal: Math.round(discountTotal),
      tax: Math.round(tax),
      total: Math.round(grandTotal),
      count,
    };
  }, [cart]);

  const splitSum = useMemo(() => {
    return SINGLE_METHODS.reduce((acc, m) => {
      const v = parseFloat(splitAmounts[m]);
      return acc + (Number.isFinite(v) && v > 0 ? v : 0);
    }, 0);
  }, [splitAmounts]);

  const handleAddProductTap = (item: InventoryItem) => {
    if (item.availableStock <= 0) return;
    setErrorMsg(null);

    if (isSerializedItem(item)) {
      const existing = cart.find((c) => c.id === item._id);
      setSnModalItem(item);
      setSnSelection(existing?.selectedSerials || []);
      return;
    }

    setCart((prev) => {
      const idx = prev.findIndex((c) => c.id === item._id);
      if (idx !== -1) {
        const current = prev[idx];
        if (current.quantity >= item.availableStock) {
          setErrorMsg(`Only ${item.availableStock} unit(s) available for ${item.name}.`);
          return prev;
        }
        const next = [...prev];
        next[idx] = { ...current, quantity: current.quantity + 1 };
        return next;
      }

      const selling = Number(item.pricing?.sellingPrice ?? item.price ?? 0);
      return [
        ...prev,
        {
          id: item._id,
          name: item.name,
          category: item.category,
          price: selling,
          quantity: 1,
          taxRate: Number(item.pricing?.tax ?? 0),
          discountRate: Number(item.pricing?.discount ?? 0),
          unitOfMeasurement: item.unitOfMeasurement || 'Piece',
          brand: item.companyName || '',
          variant: item.variant || '',
          manufacturer: item.manufacturer || '',
          countryOfOrigin: item.countryOfOrigin || '',
          description: item.description || '',
          customFields: item.customFields || {},
          specifications: item.specifications || {},
          availableStock: item.availableStock,
          isSerialized: false,
          selectedSerials: [],
        },
      ];
    });
  };

  const handleToggleSerial = (sn: string) => {
    setSnSelection((prev) =>
      prev.includes(sn) ? prev.filter((s) => s !== sn) : [...prev, sn]
    );
  };

  const handleConfirmSerials = () => {
    if (!snModalItem) return;
    if (snSelection.length === 0) {
      setCart((prev) => prev.filter((c) => c.id !== snModalItem._id));
      setSnModalItem(null);
      return;
    }

    const selling = Number(snModalItem.pricing?.sellingPrice ?? snModalItem.price ?? 0);
    setCart((prev) => {
      const filtered = prev.filter((c) => c.id !== snModalItem._id);
      return [
        ...filtered,
        {
          id: snModalItem._id,
          name: snModalItem.name,
          category: snModalItem.category,
          price: selling,
          quantity: snSelection.length,
          serialNumber: snSelection.join(', '),
          taxRate: Number(snModalItem.pricing?.tax ?? 0),
          discountRate: Number(snModalItem.pricing?.discount ?? 0),
          unitOfMeasurement: snModalItem.unitOfMeasurement || 'Piece',
          brand: snModalItem.companyName || '',
          variant: snModalItem.variant || '',
          manufacturer: snModalItem.manufacturer || '',
          countryOfOrigin: snModalItem.countryOfOrigin || '',
          description: snModalItem.description || '',
          customFields: snModalItem.customFields || {},
          specifications: snModalItem.specifications || {},
          availableStock: snModalItem.availableStock,
          isSerialized: true,
          selectedSerials: snSelection,
        },
      ];
    });
    setSnModalItem(null);
  };

  const handleUpdateQty = (itemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.id !== itemId) return c;
          const nextQty = c.quantity + delta;
          if (nextQty <= 0) return null;
          if (nextQty > c.availableStock) {
            setErrorMsg(`Only ${c.availableStock} unit(s) available for ${c.name}.`);
            return c;
          }
          return { ...c, quantity: nextQty };
        })
        .filter((c): c is CartItem => Boolean(c))
    );
  };

  const handleRemoveCartItem = (itemId: string) => {
    setCart((prev) => prev.filter((c) => c.id !== itemId));
    setPendingDraft(null);
  };

  const handleCompleteSale = async () => {
    setErrorMsg(null);
    if (cart.length === 0) {
      setErrorMsg('Please add at least one product to the cart.');
      return;
    }
    if (!customerName.trim()) {
      setErrorMsg('Customer Name is required.');
      return;
    }

    let splitPayload: SplitPaymentEntry[] | undefined;
    const usesCard =
      paymentMethod === 'Card' ||
      (paymentMethod === 'Split Payment' && (parseFloat(splitAmounts.Card) || 0) > 0);

    if (usesCard && !storeCardNumber) {
      setErrorMsg(
        'Card Payment Declined: Store Admin has not configured a Card/POS Terminal Number yet.'
      );
      return;
    }

    if (paymentMethod === 'Split Payment') {
      splitPayload = SINGLE_METHODS.map((method) => ({
        method,
        amount: Math.round(parseFloat(splitAmounts[method]) || 0),
      })).filter((sp) => sp.amount > 0);

      if (splitPayload.length === 0 || Math.abs(splitSum - totals.total) > 1) {
        setErrorMsg(
          `Split payments (${formatMoney(splitSum)}) must equal invoice total (${formatMoney(totals.total)}).`
        );
        return;
      }
    }

    setCompleting(true);
    try {
      let draft = pendingDraft;

      // Step 1: Create Draft Invoice
      if (!draft) {
        draft = await createInvoiceApi({
          invoiceNumber: generateInvoiceNumber(),
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim() || undefined,
          customerEmail: customerEmail.trim() || undefined,
          paymentMethod,
          splitPayments: splitPayload,
          subtotal: totals.subtotal,
          discountTotal: totals.discountTotal,
          tax: totals.tax,
          total: totals.total,
          items: cart.map(({ availableStock, isSerialized, selectedSerials, ...item }) => item),
        });
        setPendingDraft(draft);
      }

      // Step 2: Finalize Invoice (deducts stock, logs Transaction/Audit, updates Customer, notifies Admin)
      const finalized = await finalizeInvoiceApi(draft._id);
      setPendingDraft(null);
      setCompletedInvoice(finalized);
      setDispatchMsg(null);
      setDispatchErr(null);

      // Clear cart & reload inventory + admin notifications
      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setCustomerEmail('');
      setSplitAmounts({ Cash: '', UPI: '', Card: '' });
      setPaymentMethod('Cash');
      void loadData();
      void fetchNotifications({ silent: true });
    } catch (err) {
      setErrorMsg(
        extractApiErrorMessage(
          err,
          pendingDraft
            ? 'Sale draft created, but finalization failed. Tap "Retry Finalize" to complete.'
            : 'Unable to complete sale. Please try again.'
        )
      );
    } finally {
      setCompleting(false);
    }
  };

  const handleDispatch = async (channel: 'email' | 'whatsapp' | 'sms') => {
    if (!completedInvoice) return;
    setDispatchErr(null);
    setDispatchMsg(null);
    setDispatching(channel);
    try {
      if (channel === 'email') {
        const res = await sendInvoiceEmailApi(
          completedInvoice._id,
          completedInvoice.customerEmail
        );
        setDispatchMsg(res.message || 'Invoice sent via Email!');
      } else if (channel === 'whatsapp') {
        const res = await sendInvoiceWhatsappApi(
          completedInvoice._id,
          completedInvoice.customerPhone
        );
        setDispatchMsg(res.message || 'Invoice sent via WhatsApp!');
      } else {
        const res = await sendInvoiceSmsApi(
          completedInvoice._id,
          completedInvoice.customerPhone
        );
        setDispatchMsg(res.message || 'Invoice sent via SMS!');
      }
    } catch (err) {
      setDispatchErr(
        extractApiErrorMessage(err, `Failed to send invoice via ${channel}.`)
      );
    } finally {
      setDispatching(null);
    }
  };

  const handleOpenPdf = () => {
    if (!completedInvoice) return;
    const url = getPublicInvoicePdfUrl(
      completedInvoice.invoiceNumber,
      completedInvoice.downloadToken
    );
    void Linking.openURL(url);
  };

  const inCartQtyMap = useMemo(() => {
    const map: Record<string, number> = {};
    cart.forEach((c) => {
      map[c.id] = c.quantity;
    });
    return map;
  }, [cart]);

  return (
    <View style={styles.root}>
      {/* Top Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <MaterialIcons name="shopping-cart" size={22} color="#C58B2A" />
          <Text style={styles.pageTitle}>Point of Sale</Text>
        </View>

        <Pressable
          onPress={() => router.push('/(tabs)/returns')}
          style={({ pressed }) => [styles.replaceBtn, pressed && { opacity: 0.85 }]}
        >
          <MaterialIcons name="replay" size={16} color="#8C6220" />
          <Text style={styles.replaceBtnText}>Replace / Refund</Text>
        </Pressable>
      </View>

      {/* Mobile Tab Switcher: Products vs Current Invoice */}
      <View style={styles.switcherRow}>
        <Pressable
          onPress={() => setActiveTab('products')}
          style={[
            styles.switcherTab,
            activeTab === 'products' && styles.switcherTabActive,
          ]}
        >
          <MaterialIcons
            name="grid-view"
            size={16}
            color={activeTab === 'products' ? '#FFFFFF' : '#6F6558'}
          />
          <Text
            style={[
              styles.switcherText,
              activeTab === 'products' && styles.switcherTextActive,
            ]}
          >
            Products ({filteredItems.length})
          </Text>
        </Pressable>

        <Pressable
          onPress={() => setActiveTab('invoice')}
          style={[
            styles.switcherTab,
            activeTab === 'invoice' && styles.switcherTabActive,
          ]}
        >
          <MaterialIcons
            name="receipt-long"
            size={16}
            color={activeTab === 'invoice' ? '#FFFFFF' : '#6F6558'}
          />
          <Text
            style={[
              styles.switcherText,
              activeTab === 'invoice' && styles.switcherTextActive,
            ]}
          >
            Current Invoice ({totals.count})
          </Text>
        </Pressable>
      </View>

      {errorMsg ? (
        <View style={styles.errorBanner}>
          <MaterialIcons name="error-outline" size={17} color="#B91C1C" />
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      ) : null}

      {/* PRODUCTS TAB */}
      {activeTab === 'products' ? (
        <View style={styles.flex}>
          <View style={styles.filterBar}>
            <View style={styles.searchBox}>
              <MaterialIcons name="search" size={19} color="#9A8D7B" />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search available products..."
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

            <Pressable
              onPress={() => setShowCatPicker((p) => !p)}
              style={styles.catSelect}
            >
              <Text style={styles.catSelectText} numberOfLines={1}>
                {selectedCategory}
              </Text>
              <MaterialIcons
                name={showCatPicker ? 'keyboard-arrow-up' : 'keyboard-arrow-down'}
                size={18}
                color="#6F6558"
              />
            </Pressable>
          </View>

          {showCatPicker ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.catChipScroll}
              contentContainerStyle={styles.catChipRow}
            >
              {categories.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <Pressable
                    key={cat}
                    onPress={() => {
                      setSelectedCategory(cat);
                      setShowCatPicker(false);
                    }}
                    style={[styles.catChip, active && styles.catChipActive]}
                  >
                    <Text
                      style={[
                        styles.catChipText,
                        active && styles.catChipTextActive,
                      ]}
                    >
                      {cat}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.listContent}
            refreshControl={<RefreshControl refreshing={loading} onRefresh={loadData} />}
            showsVerticalScrollIndicator={false}
          >
            {loading && items.length === 0 ? (
              <View style={styles.emptyCard}>
                <ActivityIndicator size="large" color="#C58B2A" />
                <Text style={styles.emptySub}>Loading products...</Text>
              </View>
            ) : filteredItems.length === 0 ? (
              <View style={styles.emptyCard}>
                <MaterialIcons name="inventory-2" size={40} color="#D4BE98" />
                <Text style={styles.emptyTitle}>No products found</Text>
              </View>
            ) : (
              filteredItems.map((item) => {
                const out = item.availableStock <= 0;
                const selling = Number(item.pricing?.sellingPrice ?? item.price ?? 0);
                const availSerials = getAvailableSerials(item);
                const customEntries = Object.entries(item.customFields || {}).filter(
                  ([, v]) => v !== null && v !== undefined && String(v).trim() !== ''
                );
                const inCart = inCartQtyMap[item._id] || 0;

                return (
                  <Pressable
                    key={item._id}
                    onPress={() => handleAddProductTap(item)}
                    disabled={out}
                    style={({ pressed }) => [
                      styles.productCard,
                      out && styles.productCardDisabled,
                      pressed && !out && { opacity: 0.9 },
                    ]}
                  >
                    <View style={styles.productTopRow}>
                      <View style={styles.productIconWrap}>
                        <MaterialIcons name="inventory-2" size={18} color="#9A8D7B" />
                      </View>
                      <View style={styles.productTitleCol}>
                        <Text style={styles.productName}>{item.name}</Text>
                        <Text style={styles.metaText}>
                          Cat: {item.category}
                          {item.companyName ? `   Brand: ${item.companyName}` : ''}
                          {item.variant ? `   Variant: ${item.variant}` : ''}
                          {item.manufacturer ? `   Mfg: ${item.manufacturer}` : ''}
                          {item.countryOfOrigin ? `   Origin: ${item.countryOfOrigin}` : ''}
                          {customEntries.map(([k, v]) => `   ${k}: ${String(v)}`).join('')}
                        </Text>
                        <View style={styles.availRow}>
                          <Text
                            style={[
                              styles.availText,
                              out ? styles.availOut : item.status === 'Shortage' ? styles.availLow : styles.availOk,
                            ]}
                          >
                            Available: {item.availableStock} {item.unitOfMeasurement || 'Piece'}
                          </Text>
                          {inCart > 0 ? (
                            <View style={styles.inCartPill}>
                              <Text style={styles.inCartText}>In Cart: {inCart}</Text>
                            </View>
                          ) : null}
                        </View>
                        {availSerials.length > 0 ? (
                          <Text style={styles.serialPreview} numberOfLines={1}>
                            SNs: {availSerials.slice(0, 3).join(', ')}
                            {availSerials.length > 3 ? '...' : ''}
                          </Text>
                        ) : null}
                      </View>

                      <View style={styles.priceCol}>
                        <Text style={styles.priceText}>{formatMoney(selling)}</Text>
                        {!out ? (
                          <View style={styles.addMiniBtn}>
                            <MaterialIcons name="add" size={16} color="#A86D14" />
                          </View>
                        ) : null}
                      </View>
                    </View>
                  </Pressable>
                );
              })
            )}
          </ScrollView>

          {totals.count > 0 ? (
            <Pressable
              onPress={() => setActiveTab('invoice')}
              style={styles.stickyCartBar}
            >
              <LinearGradient
                colors={['#D59B38', '#BA7B1C']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.stickyCartInner}
              >
                <Text style={styles.stickyCartLeft}>
                  {totals.count} item{totals.count === 1 ? '' : 's'} • {formatMoney(totals.total)}
                </Text>
                <View style={styles.stickyCartRight}>
                  <Text style={styles.stickyCartBtn}>Current Invoice</Text>
                  <MaterialIcons name="arrow-forward" size={17} color="#FFFFFF" />
                </View>
              </LinearGradient>
            </Pressable>
          ) : null}
        </View>
      ) : (
        /* CURRENT INVOICE TAB */
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.invoiceContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Customer Details Card */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Current Invoice</Text>

            <View style={styles.twoCol}>
              <TextInput
                value={customerName}
                onChangeText={setCustomerName}
                placeholder="Customer Name *"
                placeholderTextColor="#9D9282"
                style={[styles.input, styles.col]}
              />
              <TextInput
                value={customerPhone}
                onChangeText={setCustomerPhone}
                placeholder="Phone Number"
                placeholderTextColor="#9D9282"
                keyboardType="phone-pad"
                style={[styles.input, styles.col]}
              />
            </View>

            <TextInput
              value={customerEmail}
              onChangeText={setCustomerEmail}
              placeholder="Email Address"
              placeholderTextColor="#9D9282"
              keyboardType="email-address"
              autoCapitalize="none"
              style={styles.input}
            />

            <Pressable
              onPress={() => setShowPaymentPicker((p) => !p)}
              style={styles.selectBox}
            >
              <Text style={styles.selectText}>{paymentMethod}</Text>
              <MaterialIcons
                name={showPaymentPicker ? 'keyboard-arrow-up' : 'keyboard-arrow-down'}
                size={20}
                color="#6F6558"
              />
            </Pressable>

            {showPaymentPicker ? (
              <View style={styles.dropdownBox}>
                {PAYMENT_METHODS.map((m) => (
                  <Pressable
                    key={m}
                    onPress={() => {
                      setPaymentMethod(m);
                      setShowPaymentPicker(false);
                    }}
                    style={[
                      styles.dropdownRow,
                      paymentMethod === m && styles.dropdownRowActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dropdownText,
                        paymentMethod === m && styles.dropdownTextActive,
                      ]}
                    >
                      {m}
                    </Text>
                    {paymentMethod === m ? (
                      <MaterialIcons name="check" size={16} color="#A86D14" />
                    ) : null}
                  </Pressable>
                ))}
              </View>
            ) : null}

            {paymentMethod === 'Split Payment' ? (
              <View style={styles.splitBox}>
                <Text style={styles.splitHeading}>
                  Split Amounts (Entered: {formatMoney(splitSum)} / {formatMoney(totals.total)})
                </Text>
                <View style={styles.twoCol}>
                  {SINGLE_METHODS.map((m) => (
                    <View key={m} style={styles.col}>
                      <Text style={styles.splitLabel}>{m}</Text>
                      <TextInput
                        value={splitAmounts[m]}
                        onChangeText={(val) =>
                          setSplitAmounts((prev) => ({ ...prev, [m]: val }))
                        }
                        placeholder="0"
                        placeholderTextColor="#9D9282"
                        keyboardType="numeric"
                        style={styles.splitInput}
                      />
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {(paymentMethod === 'Card' ||
              (paymentMethod === 'Split Payment' &&
                (parseFloat(splitAmounts.Card) || 0) > 0)) &&
            !storeCardNumber ? (
              <View style={styles.warnBox}>
                <MaterialIcons name="warning-amber" size={16} color="#B45309" />
                <Text style={styles.warnText}>
                  Card/POS Terminal Number is not configured in Store Profile yet.
                </Text>
              </View>
            ) : null}
          </View>

          {/* Cart Items Card */}
          <View style={styles.card}>
            {cart.length === 0 ? (
              <View style={styles.emptyCartBox}>
                <MaterialIcons name="shopping-cart" size={32} color="#D6C8B2" />
                <Text style={styles.emptyCartText}>Cart is empty</Text>
              </View>
            ) : (
              cart.map((line, idx) => {
                const lineBase = line.price * line.quantity;
                const lineDisc = lineBase * ((line.discountRate || 0) / 100);
                const lineTax = (lineBase - lineDisc) * ((line.taxRate || 0) / 100);
                const lineNet = lineBase - lineDisc + lineTax;

                return (
                  <View
                    key={line.id}
                    style={[
                      styles.cartRow,
                      idx === cart.length - 1 && styles.cartRowLast,
                    ]}
                  >
                    <View style={styles.cartInfo}>
                      <Text style={styles.cartItemName}>{line.name}</Text>
                      <Text style={styles.cartItemSub}>
                        {formatMoney(line.price)} each
                        {line.taxRate ? ` • ${line.taxRate}% GST` : ''}
                        {line.discountRate ? ` • ${line.discountRate}% Off` : ''}
                      </Text>
                      {line.serialNumber ? (
                        <Text style={styles.cartSnText}>SN: {line.serialNumber}</Text>
                      ) : null}
                    </View>

                    <View style={styles.cartRight}>
                      <Text style={styles.cartLineTotal}>{formatMoney(lineNet)}</Text>
                      <View style={styles.qtyControl}>
                        {line.isSerialized ? (
                          <Pressable
                            onPress={() => {
                              const found = items.find((it) => it._id === line.id);
                              if (found) handleAddProductTap(found);
                            }}
                            style={styles.snEditBtn}
                          >
                            <Text style={styles.snEditText}>SNs ({line.quantity})</Text>
                          </Pressable>
                        ) : (
                          <>
                            <Pressable
                              onPress={() => handleUpdateQty(line.id, -1)}
                              style={styles.qtyBtn}
                            >
                              <MaterialIcons name="remove" size={15} color="#14213D" />
                            </Pressable>
                            <Text style={styles.qtyText}>{line.quantity}</Text>
                            <Pressable
                              onPress={() => handleUpdateQty(line.id, 1)}
                              style={styles.qtyBtn}
                            >
                              <MaterialIcons name="add" size={15} color="#14213D" />
                            </Pressable>
                          </>
                        )}
                        <Pressable
                          onPress={() => handleRemoveCartItem(line.id)}
                          hitSlop={8}
                          style={styles.trashBtn}
                        >
                          <MaterialIcons name="delete-outline" size={17} color="#B91C1C" />
                        </Pressable>
                      </View>
                    </View>
                  </View>
                );
              })
            )}
          </View>

          {/* Totals Summary */}
          <View style={styles.card}>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Subtotal</Text>
              <Text style={styles.totalVal}>{formatMoney(totals.subtotal)}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text style={[styles.totalLabel, { color: '#DC2626' }]}>Discount</Text>
              <Text style={[styles.totalVal, { color: '#DC2626' }]}>
                -{formatMoney(totals.discountTotal)}
              </Text>
            </View>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Total Tax</Text>
              <Text style={styles.totalVal}>{formatMoney(totals.tax)}</Text>
            </View>
            <View style={[styles.totalRow, styles.grandTotalRow]}>
              <Text style={styles.grandLabel}>Total</Text>
              <Text style={styles.grandVal}>{formatMoney(totals.total)}</Text>
            </View>

            <Pressable
              onPress={handleCompleteSale}
              disabled={completing || cart.length === 0}
              style={[
                styles.completeWrap,
                (completing || cart.length === 0) && { opacity: 0.55 },
              ]}
            >
              <LinearGradient
                colors={['#D59B38', '#BA7B1C']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.completeBtn}
              >
                {completing ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.completeText}>
                    {pendingDraft ? 'Retry Finalize Sale' : 'Complete Sale'}
                  </Text>
                )}
              </LinearGradient>
            </Pressable>
          </View>
        </ScrollView>
      )}

      {/* Serial Number Picker Modal */}
      <Modal
        visible={Boolean(snModalItem)}
        transparent
        animationType="slide"
        onRequestClose={() => setSnModalItem(null)}
      >
        <View style={styles.modalOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setSnModalItem(null)} />
          <View style={styles.modalSheet}>
            {snModalItem ? (
              <>
                <View style={styles.modalHeader}>
                  <View style={styles.flex}>
                    <Text style={styles.modalTitle}>Select Serial Numbers</Text>
                    <Text style={styles.modalSub}>{snModalItem.name}</Text>
                  </View>
                  <Pressable onPress={() => setSnModalItem(null)} hitSlop={8}>
                    <MaterialIcons name="close" size={22} color="#14213D" />
                  </Pressable>
                </View>

                <ScrollView style={styles.snList} showsVerticalScrollIndicator={false}>
                  {getAvailableSerials(snModalItem).map((sn) => {
                    const checked = snSelection.includes(sn);
                    return (
                      <Pressable
                        key={sn}
                        onPress={() => handleToggleSerial(sn)}
                        style={[styles.snRow, checked && styles.snRowChecked]}
                      >
                        <MaterialIcons
                          name={checked ? 'check-box' : 'check-box-outline-blank'}
                          size={20}
                          color={checked ? '#C58B2A' : '#9A8D7B'}
                        />
                        <Text style={styles.snText}>{sn}</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <Pressable onPress={handleConfirmSerials} style={styles.completeWrap}>
                  <LinearGradient
                    colors={['#D59B38', '#BA7B1C']}
                    style={styles.completeBtn}
                  >
                    <Text style={styles.completeText}>
                      Confirm ({snSelection.length} selected)
                    </Text>
                  </LinearGradient>
                </Pressable>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Sale Completed / Receipt Modal */}
      <Modal
        visible={Boolean(completedInvoice)}
        transparent
        animationType="fade"
        onRequestClose={() => setCompletedInvoice(null)}
      >
        <View style={styles.modalOverlayCenter}>
          <View style={styles.receiptCard}>
            {completedInvoice ? (
              <>
                <View style={styles.successIcon}>
                  <MaterialIcons name="check-circle" size={42} color="#047857" />
                </View>
                <Text style={styles.receiptTitle}>Sale Completed!</Text>
                <Text style={styles.receiptInvNum}>{completedInvoice.invoiceNumber}</Text>

                <View style={styles.receiptMeta}>
                  <Text style={styles.receiptMetaText}>
                    Customer: {completedInvoice.customerName}
                  </Text>
                  <Text style={styles.receiptMetaText}>
                    Payment: {completedInvoice.paymentMethod}
                  </Text>
                  <Text style={styles.receiptTotal}>
                    Total Paid: {formatMoney(completedInvoice.total)}
                  </Text>
                </View>

                {dispatchMsg ? (
                  <Text style={styles.dispatchSuccess}>{dispatchMsg}</Text>
                ) : null}
                {dispatchErr ? (
                  <Text style={styles.dispatchError}>{dispatchErr}</Text>
                ) : null}

                <Pressable onPress={handleOpenPdf} style={styles.pdfBtn}>
                  <MaterialIcons name="picture-as-pdf" size={18} color="#A86D14" />
                  <Text style={styles.pdfBtnText}>Open / Download Invoice PDF</Text>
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
                        <Text style={styles.dispatchChipText}>Email</Text>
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
                        <Text style={styles.dispatchChipText}>WhatsApp</Text>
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
                        <Text style={styles.dispatchChipText}>SMS</Text>
                      </>
                    )}
                  </Pressable>
                </View>

                <Pressable
                  onPress={() => {
                    setCompletedInvoice(null);
                    setActiveTab('products');
                  }}
                  style={styles.completeWrap}
                >
                  <LinearGradient
                    colors={['#D59B38', '#BA7B1C']}
                    style={styles.completeBtn}
                  >
                    <Text style={styles.completeText}>New Sale</Text>
                  </LinearGradient>
                </Pressable>
              </>
            ) : null}
          </View>
        </View>
      </Modal>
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
    marginBottom: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pageTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#14213D',
  },
  replaceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFDF8',
    borderWidth: 1.3,
    borderColor: '#C58B2A',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  replaceBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#8C6220',
  },
  switcherRow: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: '#EADCC5',
    marginBottom: 10,
    gap: 4,
  },
  switcherTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 9,
  },
  switcherTabActive: {
    backgroundColor: '#C58B2A',
  },
  switcherText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#6F6558',
  },
  switcherTextActive: {
    color: '#FFFFFF',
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
  filterBar: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.2,
    borderColor: '#E5D8C3',
    borderRadius: 11,
    paddingHorizontal: 10,
    height: 42,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#2B241B',
  },
  catSelect: {
    maxWidth: 132,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.2,
    borderColor: '#E5D8C3',
    borderRadius: 11,
    paddingHorizontal: 10,
    height: 42,
  },
  catSelectText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#3E3427',
    flexShrink: 1,
  },
  catChipScroll: {
    flexGrow: 0,
    marginBottom: 8,
  },
  catChipRow: {
    gap: 6,
    paddingRight: 8,
  },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5D8C3',
  },
  catChipActive: {
    backgroundColor: '#C58B2A',
    borderColor: '#C58B2A',
  },
  catChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#6F6558',
  },
  catChipTextActive: {
    color: '#FFFFFF',
  },
  listContent: {
    gap: 9,
    paddingBottom: 16,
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
    fontWeight: '700',
    color: '#14213D',
    marginTop: 8,
  },
  emptySub: {
    fontSize: 12.5,
    color: '#6F6558',
    marginTop: 6,
  },
  productCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  productCardDisabled: {
    opacity: 0.55,
  },
  productTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  productIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FBF5E8',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  productTitleCol: {
    flex: 1,
  },
  productName: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#14213D',
  },
  metaText: {
    fontSize: 11,
    color: '#6F6558',
    marginTop: 3,
    lineHeight: 16,
  },
  availRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  availText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  availOk: {
    color: '#047857',
  },
  availLow: {
    color: '#B45309',
  },
  availOut: {
    color: '#B91C1C',
  },
  inCartPill: {
    backgroundColor: '#FBF3E2',
    borderWidth: 1,
    borderColor: '#EAD5AC',
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 10,
  },
  inCartText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#A86D14',
  },
  serialPreview: {
    fontSize: 10.5,
    color: '#7A6E5D',
    marginTop: 3,
  },
  priceCol: {
    alignItems: 'flex-end',
    gap: 6,
  },
  priceText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#A86D14',
  },
  addMiniBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#FBF3E2',
    borderWidth: 1,
    borderColor: '#DFC38D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickyCartBar: {
    marginVertical: 8,
    borderRadius: 13,
    overflow: 'hidden',
  },
  stickyCartInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 15,
    paddingVertical: 12,
  },
  stickyCartLeft: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  stickyCartRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  stickyCartBtn: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  invoiceContent: {
    gap: 12,
    paddingBottom: 22,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 15,
    padding: 14,
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#14213D',
    marginBottom: 10,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 8,
  },
  col: {
    flex: 1,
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
    marginBottom: 8,
  },
  selectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFDF9',
    borderWidth: 1.2,
    borderColor: '#E5D8C3',
    borderRadius: 10,
    paddingHorizontal: 11,
    height: 42,
  },
  selectText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#2B241B',
  },
  dropdownBox: {
    borderWidth: 1,
    borderColor: '#E5D8C3',
    borderRadius: 10,
    marginTop: 6,
    overflow: 'hidden',
  },
  dropdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F5EDE0',
  },
  dropdownRowActive: {
    backgroundColor: '#FBF3E2',
  },
  dropdownText: {
    fontSize: 13,
    color: '#3E3427',
  },
  dropdownTextActive: {
    color: '#A86D14',
    fontWeight: '700',
  },
  splitBox: {
    marginTop: 10,
    backgroundColor: '#FBF7EE',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  splitHeading: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#5B4D3C',
    marginBottom: 8,
  },
  splitLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#6F6558',
    marginBottom: 3,
  },
  splitInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5D8C3',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 13,
    color: '#2B241B',
  },
  warnBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 9,
    padding: 8,
  },
  warnText: {
    flex: 1,
    fontSize: 11.5,
    color: '#B45309',
    fontWeight: '600',
  },
  emptyCartBox: {
    alignItems: 'center',
    paddingVertical: 22,
    gap: 6,
  },
  emptyCartText: {
    fontSize: 13.5,
    color: '#8C7E6A',
    fontWeight: '600',
  },
  cartRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F4ECDD',
  },
  cartRowLast: {
    borderBottomWidth: 0,
    paddingBottom: 2,
  },
  cartInfo: {
    flex: 1,
  },
  cartItemName: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#14213D',
  },
  cartItemSub: {
    fontSize: 11.5,
    color: '#6F6558',
    marginTop: 2,
  },
  cartSnText: {
    fontSize: 11,
    color: '#9A6515',
    marginTop: 3,
    fontWeight: '600',
  },
  cartRight: {
    alignItems: 'flex-end',
    gap: 6,
  },
  cartLineTotal: {
    fontSize: 14,
    fontWeight: '800',
    color: '#14213D',
  },
  qtyControl: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  qtyBtn: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: '#FBF5E8',
    borderWidth: 1,
    borderColor: '#E5D8C3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#14213D',
    minWidth: 18,
    textAlign: 'center',
  },
  snEditBtn: {
    backgroundColor: '#FBF3E2',
    borderWidth: 1,
    borderColor: '#DFC38D',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  snEditText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#A86D14',
  },
  trashBtn: {
    padding: 3,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
  },
  totalLabel: {
    fontSize: 13,
    color: '#5B5144',
    fontWeight: '600',
  },
  totalVal: {
    fontSize: 13.5,
    color: '#2B241B',
    fontWeight: '700',
  },
  grandTotalRow: {
    marginTop: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#EFE4D1',
    marginBottom: 12,
  },
  grandLabel: {
    fontSize: 16,
    fontWeight: '800',
    color: '#14213D',
  },
  grandVal: {
    fontSize: 18,
    fontWeight: '800',
    color: '#A86D14',
  },
  completeWrap: {
    borderRadius: 12,
    overflow: 'hidden',
    width: '100%',
  },
  completeBtn: {
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  completeText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(20, 33, 61, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 18,
    maxHeight: '75%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F2E8D7',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#14213D',
  },
  modalSub: {
    fontSize: 12,
    color: '#6F6558',
    marginTop: 2,
  },
  snList: {
    maxHeight: 280,
    marginBottom: 14,
  },
  snRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#EFE4D1',
    marginBottom: 7,
  },
  snRowChecked: {
    backgroundColor: '#FBF3E2',
    borderColor: '#D6A245',
  },
  snText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#14213D',
  },
  modalOverlayCenter: {
    flex: 1,
    backgroundColor: 'rgba(20, 33, 61, 0.48)',
    justifyContent: 'center',
    padding: 18,
  },
  receiptCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  successIcon: {
    marginBottom: 6,
  },
  receiptTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#14213D',
  },
  receiptInvNum: {
    fontSize: 13,
    fontWeight: '700',
    color: '#A86D14',
    marginTop: 2,
    marginBottom: 12,
  },
  receiptMeta: {
    width: '100%',
    backgroundColor: '#FBF7EE',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#EADCC5',
    gap: 4,
    marginBottom: 12,
  },
  receiptMetaText: {
    fontSize: 12.5,
    color: '#4B4338',
    fontWeight: '600',
  },
  receiptTotal: {
    fontSize: 15,
    color: '#14213D',
    fontWeight: '800',
    marginTop: 4,
  },
  dispatchSuccess: {
    fontSize: 12,
    color: '#047857',
    fontWeight: '600',
    marginBottom: 8,
  },
  dispatchError: {
    fontSize: 12,
    color: '#B91C1C',
    fontWeight: '600',
    marginBottom: 8,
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
  dispatchRow: {
    flexDirection: 'row',
    gap: 8,
    width: '100%',
    marginBottom: 14,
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
    paddingVertical: 9,
    backgroundColor: '#FFFDF9',
  },
  dispatchChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2B241B',
  },
});
