import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { extractApiErrorMessage } from '@/src/api/client';
import { createItemApi, updateItemApi } from '@/src/api/items';
import type {
  InventoryItem,
  SaveItemPayload,
  StoreCustomFieldDef,
  TrackingMode,
} from '@/src/types/item';

interface ItemModalProps {
  visible: boolean;
  editingItem?: InventoryItem | null;
  storeCustomFields?: StoreCustomFieldDef[];
  onClose: () => void;
  onSaved: (item: InventoryItem, isEdit: boolean) => void;
}

const TRACKING_MODES: { value: TrackingMode; label: string }[] = [
  { value: 'quantity', label: 'Quantity Based (e.g. Groceries, Hardware, Apparel)' },
  { value: 'serial', label: 'Serial Number Tracking (Electronics, Devices)' },
  { value: 'batch', label: 'Batch Tracking' },
  { value: 'lot', label: 'Lot Tracking' },
  { value: 'batch-expiry', label: 'Batch & Expiry Tracking' },
  { value: 'non-tracked', label: 'Non-Tracked (Services / Consumables)' },
];

const UOM_OPTIONS = ['Piece', 'Kg', 'Gram', 'Liter', 'ml', 'Box', 'Pack', 'Set', 'Meter', 'Pair'];

interface AttributeEntry {
  key: string;
  label: string;
  value: string;
}

interface UnitDraft {
  serialNumber: string;
  macAddress: string;
}

export function ItemModal({
  visible,
  editingItem,
  storeCustomFields = [],
  onClose,
  onSaved,
}: ItemModalProps) {
  const isEdit = Boolean(editingItem);

  // Product Information
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [variant, setVariant] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [countryOfOrigin, setCountryOfOrigin] = useState('');
  const [description, setDescription] = useState('');

  // Inventory Tracking
  const [trackingType, setTrackingType] = useState<TrackingMode>('quantity');
  const [showTrackingPicker, setShowTrackingPicker] = useState(false);
  const [uom, setUom] = useState('Piece');
  const [showUomPicker, setShowUomPicker] = useState(false);

  // Pricing Details
  const [purchasePrice, setPurchasePrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [taxCategory, setTaxCategory] = useState('');
  const [taxRate, setTaxRate] = useState('');
  const [discountRate, setDiscountRate] = useState('');

  // Product Attributes (customFields)
  const [attributes, setAttributes] = useState<AttributeEntry[]>([
    { key: 'warranty', label: 'warranty', value: '' },
  ]);
  const [addingAttr, setAddingAttr] = useState(false);
  const [newAttrName, setNewAttrName] = useState('');
  const [newAttrValue, setNewAttrValue] = useState('');

  // Stock Settings
  const [reorderLevel, setReorderLevel] = useState('10');

  // Advanced Unit Details
  const [baseUnit, setBaseUnit] = useState('Piece');
  const [purchaseUnit, setPurchaseUnit] = useState('');
  const [salesUnit, setSalesUnit] = useState('');
  const [conversion, setConversion] = useState('');

  // Initial Stock / Additional Units
  const [quantityToAdd, setQuantityToAdd] = useState('');
  const [unitDrafts, setUnitDrafts] = useState<UnitDraft[]>([
    { serialNumber: '', macAddress: '' },
  ]);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Populate form when opening for Add or Edit
  useEffect(() => {
    if (!visible) return;
    setErrorMsg(null);
    setAddingAttr(false);
    setNewAttrName('');
    setNewAttrValue('');
    setShowTrackingPicker(false);
    setShowUomPicker(false);

    if (editingItem) {
      setName(editingItem.name || '');
      setCategory(editingItem.category || '');
      setCompanyName(editingItem.companyName || '');
      setVariant(editingItem.variant || '');
      setManufacturer(editingItem.manufacturer || '');
      setCountryOfOrigin(editingItem.countryOfOrigin || '');
      setDescription(editingItem.description || '');

      const mode = editingItem.trackingType || 'quantity';
      setTrackingType(mode);
      const currentUom = editingItem.unitOfMeasurement || editingItem.unitDetails?.baseUnit || 'Piece';
      setUom(currentUom);
      setBaseUnit(editingItem.unitDetails?.baseUnit || currentUom);
      setPurchaseUnit(editingItem.unitDetails?.purchaseUnit || '');
      setSalesUnit(editingItem.unitDetails?.salesUnit || '');
      setConversion(editingItem.unitDetails?.conversion || '');

      setPurchasePrice(
        editingItem.pricing?.purchasePrice ? String(editingItem.pricing.purchasePrice) : ''
      );
      const sp = editingItem.pricing?.sellingPrice ?? editingItem.price ?? 0;
      setSellingPrice(sp ? String(sp) : '');
      setTaxCategory(editingItem.pricing?.taxCategory || '');
      setTaxRate(editingItem.pricing?.tax ? String(editingItem.pricing.tax) : '');
      setDiscountRate(editingItem.pricing?.discount ? String(editingItem.pricing.discount) : '');

      const rl = editingItem.stockSettings?.reorderLevel ?? editingItem.shortageThreshold ?? 10;
      setReorderLevel(String(rl));

      // Merge store custom fields + existing item customFields + warranty default
      const existingCf = (editingItem.customFields || {}) as Record<string, unknown>;
      const entriesMap = new Map<string, AttributeEntry>();
      entriesMap.set('warranty', {
        key: 'warranty',
        label: 'warranty',
        value: existingCf.warranty !== undefined ? String(existingCf.warranty ?? '') : '',
      });
      storeCustomFields.forEach((f) => {
        const val = existingCf[f.name];
        entriesMap.set(f.name, {
          key: f.name,
          label: f.label || f.name,
          value: val !== undefined && val !== null ? String(val) : '',
        });
      });
      Object.entries(existingCf).forEach(([k, v]) => {
        if (!entriesMap.has(k)) {
          entriesMap.set(k, {
            key: k,
            label: k,
            value: v !== undefined && v !== null ? String(v) : '',
          });
        }
      });
      setAttributes(Array.from(entriesMap.values()));

      setQuantityToAdd('');
      setUnitDrafts([{ serialNumber: '', macAddress: '' }]);
      return;
    }

    // Fresh Add Product state
    setName('');
    setCategory('');
    setCompanyName('');
    setVariant('');
    setManufacturer('');
    setCountryOfOrigin('');
    setDescription('');
    setTrackingType('quantity');
    setUom('Piece');
    setBaseUnit('Piece');
    setPurchaseUnit('');
    setSalesUnit('');
    setConversion('');
    setPurchasePrice('');
    setSellingPrice('');
    setTaxCategory('');
    setTaxRate('');
    setDiscountRate('');
    setReorderLevel('10');
    setQuantityToAdd('');
    setUnitDrafts([{ serialNumber: '', macAddress: '' }]);

    const defaultAttrs = new Map<string, AttributeEntry>();
    defaultAttrs.set('warranty', { key: 'warranty', label: 'warranty', value: '' });
    storeCustomFields.forEach((f) => {
      defaultAttrs.set(f.name, {
        key: f.name,
        label: f.label || f.name,
        value: '',
      });
    });
    setAttributes(Array.from(defaultAttrs.values()));
  }, [visible, editingItem, storeCustomFields]);

  const isQuantityMode = trackingType === 'quantity' || trackingType === 'non-tracked';

  // Live Inventory Summary Calculations
  const parsedSelling = useMemo(() => {
    const val = parseFloat(sellingPrice);
    return Number.isFinite(val) && val > 0 ? val : 0;
  }, [sellingPrice]);

  const parsedReorder = useMemo(() => {
    const val = parseInt(reorderLevel, 10);
    return Number.isFinite(val) && val >= 0 ? val : 10;
  }, [reorderLevel]);

  const pendingUnitsCount = useMemo(() => {
    if (isQuantityMode) {
      const q = parseInt(quantityToAdd, 10);
      return Number.isFinite(q) && q > 0 ? q : 0;
    }
    return unitDrafts.filter((u) => u.serialNumber.trim() || u.macAddress.trim()).length;
  }, [isQuantityMode, quantityToAdd, unitDrafts]);

  const summaryStockUnits = (editingItem?.availableStock || 0) + pendingUnitsCount;
  const summaryInventoryValue = summaryStockUnits * parsedSelling;

  const selectedTrackingLabel =
    TRACKING_MODES.find((m) => m.value === trackingType)?.label || TRACKING_MODES[0].label;

  const handleUomSelect = (selected: string) => {
    setUom(selected);
    setBaseUnit(selected);
    setShowUomPicker(false);
  };

  const handleAttributeValueChange = (key: string, value: string) => {
    setAttributes((prev) =>
      prev.map((attr) => (attr.key === key ? { ...attr, value } : attr))
    );
  };

  const handleRemoveAttribute = (key: string) => {
    setAttributes((prev) => prev.filter((attr) => attr.key !== key));
  };

  const handleConfirmNewAttribute = () => {
    const cleanLabel = newAttrName.trim();
    if (!cleanLabel) {
      setErrorMsg('Please enter an attribute name before adding.');
      return;
    }
    const cleanKey = cleanLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || cleanLabel;

    setAttributes((prev) => {
      const existing = prev.find((a) => a.key === cleanKey);
      if (existing) {
        return prev.map((a) =>
          a.key === cleanKey ? { ...a, value: newAttrValue.trim() } : a
        );
      }
      return [...prev, { key: cleanKey, label: cleanLabel, value: newAttrValue.trim() }];
    });
    setNewAttrName('');
    setNewAttrValue('');
    setAddingAttr(false);
    setErrorMsg(null);
  };

  const handleUnitDraftChange = (index: number, field: keyof UnitDraft, val: string) => {
    setUnitDrafts((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: val } : row))
    );
  };

  const handleAddUnitRow = () => {
    setUnitDrafts((prev) => [...prev, { serialNumber: '', macAddress: '' }]);
  };

  const handleRemoveUnitRow = (index: number) => {
    setUnitDrafts((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== index) : prev));
  };

  const handleSave = async () => {
    if (!name.trim()) {
      setErrorMsg('Product Name is required.');
      return;
    }
    if (!category.trim()) {
      setErrorMsg('Category is required.');
      return;
    }
    const sellingNum = parseFloat(sellingPrice);
    if (!Number.isFinite(sellingNum) || sellingNum < 0) {
      setErrorMsg('Please enter a valid Selling Price.');
      return;
    }

    const purchaseNum = parseFloat(purchasePrice) || 0;
    const taxNum = parseFloat(taxRate) || 0;
    const discountNum = parseFloat(discountRate) || 0;
    const reorderNum = parseInt(reorderLevel, 10);
    const validReorder = Number.isFinite(reorderNum) && reorderNum >= 0 ? reorderNum : 10;

    const customFieldsPayload: Record<string, unknown> = {};
    attributes.forEach((attr) => {
      if (attr.value.trim() !== '') {
        customFieldsPayload[attr.key] = attr.value.trim();
      }
    });

    const payload: SaveItemPayload = {
      name: name.trim(),
      category: category.trim(),
      trackingType,
      companyName: companyName.trim(),
      variant: variant.trim(),
      manufacturer: manufacturer.trim(),
      countryOfOrigin: countryOfOrigin.trim(),
      description: description.trim(),
      unitOfMeasurement: uom.trim() || 'Piece',
      unitDetails: {
        baseUnit: baseUnit.trim() || uom.trim() || 'Piece',
        purchaseUnit: purchaseUnit.trim(),
        salesUnit: salesUnit.trim(),
        conversion: conversion.trim(),
      },
      price: sellingNum,
      pricing: {
        purchasePrice: purchaseNum,
        sellingPrice: sellingNum,
        mrp: sellingNum,
        taxCategory: taxCategory.trim(),
        tax: taxNum,
        discount: discountNum,
      },
      shortageThreshold: validReorder,
      stockSettings: {
        reorderLevel: validReorder,
        reorderQuantity: 50,
      },
      customFields: customFieldsPayload,
    };

    if (isQuantityMode) {
      const qtyNum = parseInt(quantityToAdd, 10);
      if (Number.isFinite(qtyNum) && qtyNum > 0) {
        payload.bulkQuantity = qtyNum;
      }
    } else {
      const cleanedUnits = unitDrafts
        .map((u) => ({
          serialNumber: u.serialNumber.trim() || undefined,
          macAddress: u.macAddress.trim() || undefined,
        }))
        .filter((u) => u.serialNumber || u.macAddress);
      if (cleanedUnits.length > 0) {
        payload.inventoryUnits = cleanedUnits;
      }
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const saved =
        isEdit && editingItem
          ? await updateItemApi(editingItem._id, payload)
          : await createItemApi(payload);
      onSaved(saved, isEdit);
      onClose();
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err, 'Failed to save product. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {/* Modal Header */}
          <View style={styles.header}>
            <View style={styles.headerTextWrap}>
              <Text style={styles.headerTitle}>
                {isEdit ? 'EDIT PRODUCT' : 'ADD PRODUCT'}
              </Text>
              <Text style={styles.headerSubtitle}>
                Create product definition and assign inventory units
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <MaterialIcons name="close" size={22} color="#14213D" />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {errorMsg ? (
              <View style={styles.errorBanner}>
                <MaterialIcons name="error-outline" size={18} color="#B91C1C" />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            {/* 1. Product Information */}
            <View style={styles.sectionCard}>
              <SectionHeader title="Product Information" icon="inventory" />

              <FieldLabel label="Product Name" required />
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="e.g. Boat Buds"
                placeholderTextColor="#9D9282"
                style={styles.input}
              />

              <FieldLabel label="Category" required />
              <TextInput
                value={category}
                onChangeText={setCategory}
                placeholder="e.g. Earbuds"
                placeholderTextColor="#9D9282"
                style={styles.input}
              />

              <View style={styles.twoColRow}>
                <View style={styles.col}>
                  <FieldLabel label="Brand" />
                  <TextInput
                    value={companyName}
                    onChangeText={setCompanyName}
                    placeholder="e.g. Boat"
                    placeholderTextColor="#9D9282"
                    style={styles.input}
                  />
                </View>
                <View style={styles.col}>
                  <FieldLabel label="Variant / Series" />
                  <TextInput
                    value={variant}
                    onChangeText={setVariant}
                    placeholder="e.g. 75 ml, Red, XL, Collection"
                    placeholderTextColor="#9D9282"
                    style={styles.input}
                  />
                </View>
              </View>

              <View style={styles.twoColRow}>
                <View style={styles.col}>
                  <FieldLabel label="Manufacturer" />
                  <TextInput
                    value={manufacturer}
                    onChangeText={setManufacturer}
                    placeholder="e.g. Acme Corp"
                    placeholderTextColor="#9D9282"
                    style={styles.input}
                  />
                </View>
                <View style={styles.col}>
                  <FieldLabel label="Country of Origin" />
                  <TextInput
                    value={countryOfOrigin}
                    onChangeText={setCountryOfOrigin}
                    placeholder="e.g. India"
                    placeholderTextColor="#9D9282"
                    style={styles.input}
                  />
                </View>
              </View>

              <FieldLabel label="Description" />
              <TextInput
                value={description}
                onChangeText={setDescription}
                placeholder="Brief product description..."
                placeholderTextColor="#9D9282"
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                style={[styles.input, styles.textArea]}
              />
            </View>

            {/* 2. Inventory Tracking */}
            <View style={styles.sectionCard}>
              <SectionHeader title="Inventory Tracking" icon="qr-code-scanner" />

              <FieldLabel label="Tracking Mode" required />
              <Pressable
                onPress={() => setShowTrackingPicker((prev) => !prev)}
                style={styles.selectBox}
              >
                <Text style={styles.selectValue} numberOfLines={2}>
                  {selectedTrackingLabel}
                </Text>
                <MaterialIcons
                  name={showTrackingPicker ? 'keyboard-arrow-up' : 'keyboard-arrow-down'}
                  size={22}
                  color="#8C6220"
                />
              </Pressable>

              {showTrackingPicker && (
                <View style={styles.dropdownList}>
                  {TRACKING_MODES.map((mode) => {
                    const active = trackingType === mode.value;
                    return (
                      <Pressable
                        key={mode.value}
                        onPress={() => {
                          setTrackingType(mode.value);
                          setShowTrackingPicker(false);
                        }}
                        style={[styles.dropdownItem, active && styles.dropdownItemActive]}
                      >
                        <Text
                          style={[
                            styles.dropdownItemText,
                            active && styles.dropdownItemTextActive,
                          ]}
                        >
                          {mode.label}
                        </Text>
                        {active && (
                          <MaterialIcons name="check" size={16} color="#A86D14" />
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              )}

              <FieldLabel label="Base Unit of Measurement (UOM)" />
              <Pressable
                onPress={() => setShowUomPicker((prev) => !prev)}
                style={styles.selectBox}
              >
                <Text style={styles.selectValue}>{uom}</Text>
                <MaterialIcons
                  name={showUomPicker ? 'keyboard-arrow-up' : 'keyboard-arrow-down'}
                  size={22}
                  color="#8C6220"
                />
              </Pressable>

              {showUomPicker && (
                <View style={styles.chipWrap}>
                  {UOM_OPTIONS.map((unit) => {
                    const active = uom === unit;
                    return (
                      <Pressable
                        key={unit}
                        onPress={() => handleUomSelect(unit)}
                        style={[styles.uomChip, active && styles.uomChipActive]}
                      >
                        <Text
                          style={[styles.uomChipText, active && styles.uomChipTextActive]}
                        >
                          {unit}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>

            {/* 3. Pricing Details */}
            <View style={styles.sectionCard}>
              <SectionHeader title="Pricing Details" icon="currency-rupee" />

              <View style={styles.twoColRow}>
                <View style={styles.col}>
                  <FieldLabel label="Purchase Price" />
                  <TextInput
                    value={purchasePrice}
                    onChangeText={setPurchasePrice}
                    placeholder="0.00"
                    placeholderTextColor="#9D9282"
                    keyboardType="decimal-pad"
                    style={styles.input}
                  />
                </View>
                <View style={styles.col}>
                  <FieldLabel label="Selling Price" required />
                  <TextInput
                    value={sellingPrice}
                    onChangeText={setSellingPrice}
                    placeholder="0.00"
                    placeholderTextColor="#9D9282"
                    keyboardType="decimal-pad"
                    style={styles.input}
                  />
                </View>
              </View>

              <FieldLabel label="Tax Category" />
              <TextInput
                value={taxCategory}
                onChangeText={setTaxCategory}
                placeholder="e.g. GST 18%"
                placeholderTextColor="#9D9282"
                style={styles.input}
              />

              <View style={styles.twoColRow}>
                <View style={styles.col}>
                  <FieldLabel label="Tax Rate (%)" />
                  <TextInput
                    value={taxRate}
                    onChangeText={setTaxRate}
                    placeholder="18"
                    placeholderTextColor="#9D9282"
                    keyboardType="decimal-pad"
                    style={styles.input}
                  />
                </View>
                <View style={styles.col}>
                  <FieldLabel label="Discount (%)" />
                  <TextInput
                    value={discountRate}
                    onChangeText={setDiscountRate}
                    placeholder="5"
                    placeholderTextColor="#9D9282"
                    keyboardType="decimal-pad"
                    style={styles.input}
                  />
                </View>
              </View>
            </View>

            {/* 4. Inventory Summary */}
            <View style={[styles.sectionCard, styles.summaryCard]}>
              <SectionHeader title="Inventory Summary" icon="analytics" />
              <View style={styles.summaryGrid}>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Product</Text>
                  <Text style={styles.summaryValue} numberOfLines={1}>
                    {name.trim() || '—'}
                  </Text>
                </View>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Current Stock</Text>
                  <Text style={styles.summaryValue}>{summaryStockUnits} Units</Text>
                </View>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Low Stock Alert</Text>
                  <Text style={styles.summaryValue}>At {parsedReorder} units</Text>
                </View>
                <View style={[styles.summaryRow, styles.summaryLastRow]}>
                  <Text style={styles.summaryLabel}>Inventory Value</Text>
                  <Text style={[styles.summaryValue, styles.summaryValueGold]}>
                    ₹ {summaryInventoryValue.toFixed(2)}
                  </Text>
                </View>
              </View>
            </View>

            {/* 5. Product Attributes */}
            <View style={styles.sectionCard}>
              <SectionHeader title="Product Attributes" icon="tune" />

              {attributes.map((attr) => (
                <View key={attr.key} style={styles.attrItem}>
                  <View style={styles.attrHeader}>
                    <Text style={styles.attrLabel}>{attr.label}</Text>
                    {attr.key !== 'warranty' && (
                      <Pressable
                        onPress={() => handleRemoveAttribute(attr.key)}
                        hitSlop={8}
                      >
                        <MaterialIcons name="delete-outline" size={17} color="#B91C1C" />
                      </Pressable>
                    )}
                  </View>
                  <TextInput
                    value={attr.value}
                    onChangeText={(val) => handleAttributeValueChange(attr.key, val)}
                    placeholder={`Enter ${attr.label}...`}
                    placeholderTextColor="#9D9282"
                    style={styles.input}
                  />
                </View>
              ))}

              {addingAttr ? (
                <View style={styles.newAttrBox}>
                  <Text style={styles.newAttrTitle}>New Attribute</Text>
                  <TextInput
                    value={newAttrName}
                    onChangeText={setNewAttrName}
                    placeholder="Attribute name (e.g. Color, Wattage)"
                    placeholderTextColor="#9D9282"
                    style={styles.input}
                  />
                  <TextInput
                    value={newAttrValue}
                    onChangeText={setNewAttrValue}
                    placeholder="Attribute value"
                    placeholderTextColor="#9D9282"
                    style={styles.input}
                  />
                  <View style={styles.newAttrActions}>
                    <Pressable
                      onPress={() => {
                        setAddingAttr(false);
                        setNewAttrName('');
                        setNewAttrValue('');
                      }}
                      style={styles.smallCancelBtn}
                    >
                      <Text style={styles.smallCancelText}>Cancel</Text>
                    </Pressable>
                    <Pressable onPress={handleConfirmNewAttribute} style={styles.smallAddBtn}>
                      <Text style={styles.smallAddText}>Add Attribute</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Pressable
                  onPress={() => setAddingAttr(true)}
                  style={styles.addAttrBtn}
                >
                  <MaterialIcons name="add" size={18} color="#A86D14" />
                  <Text style={styles.addAttrText}>Add New Attribute</Text>
                </Pressable>
              )}
            </View>

            {/* 6. Stock Settings */}
            <View style={styles.sectionCard}>
              <SectionHeader title="Stock Settings" icon="notifications-active" />

              <FieldLabel label="Reorder Level" required />
              <Text style={styles.helperText}>(Alerts when stock drops to this)</Text>
              <TextInput
                value={reorderLevel}
                onChangeText={setReorderLevel}
                placeholder="10"
                placeholderTextColor="#9D9282"
                keyboardType="number-pad"
                style={styles.input}
              />
            </View>

            {/* 7. Advanced Unit Details */}
            <View style={styles.sectionCard}>
              <SectionHeader title="Advanced Unit Details" icon="straighten" />

              <View style={styles.twoColRow}>
                <View style={styles.col}>
                  <FieldLabel label="Base Unit" />
                  <TextInput
                    value={baseUnit}
                    onChangeText={setBaseUnit}
                    placeholder="Piece"
                    placeholderTextColor="#9D9282"
                    style={styles.input}
                  />
                </View>
                <View style={styles.col}>
                  <FieldLabel label="Purchase Unit" />
                  <TextInput
                    value={purchaseUnit}
                    onChangeText={setPurchaseUnit}
                    placeholder="e.g. Box"
                    placeholderTextColor="#9D9282"
                    style={styles.input}
                  />
                </View>
              </View>

              <View style={styles.twoColRow}>
                <View style={styles.col}>
                  <FieldLabel label="Sales Unit" />
                  <TextInput
                    value={salesUnit}
                    onChangeText={setSalesUnit}
                    placeholder="e.g. Piece"
                    placeholderTextColor="#9D9282"
                    style={styles.input}
                  />
                </View>
                <View style={styles.col}>
                  <FieldLabel label="Conversion" />
                  <TextInput
                    value={conversion}
                    onChangeText={setConversion}
                    placeholder="e.g. 1 Box = 10 Piece"
                    placeholderTextColor="#9D9282"
                    style={styles.input}
                  />
                </View>
              </View>
            </View>

            {/* 8. Initial Stock */}
            <View style={styles.sectionCard}>
              <SectionHeader
                title={isEdit ? 'Add Additional Stock' : 'Initial Stock'}
                icon="add-box"
              />
              <Text style={styles.helperText}>
                {isQuantityMode
                  ? 'Enter the total quantity to add to inventory directly.'
                  : 'Add unique serial numbers or MAC addresses for each unit.'}
              </Text>

              {isQuantityMode ? (
                <>
                  <FieldLabel label="Quantity to Add" />
                  <TextInput
                    value={quantityToAdd}
                    onChangeText={setQuantityToAdd}
                    placeholder="e.g. 50"
                    placeholderTextColor="#9D9282"
                    keyboardType="number-pad"
                    style={styles.input}
                  />
                </>
              ) : (
                <View style={styles.unitList}>
                  {unitDrafts.map((unit, idx) => (
                    <View key={idx} style={styles.unitRow}>
                      <View style={styles.unitInputs}>
                        <TextInput
                          value={unit.serialNumber}
                          onChangeText={(v) =>
                            handleUnitDraftChange(idx, 'serialNumber', v)
                          }
                          placeholder={`Serial Number #${idx + 1}`}
                          placeholderTextColor="#9D9282"
                          autoCapitalize="characters"
                          style={[styles.input, styles.unitInput]}
                        />
                        <TextInput
                          value={unit.macAddress}
                          onChangeText={(v) =>
                            handleUnitDraftChange(idx, 'macAddress', v)
                          }
                          placeholder="MAC Address (optional)"
                          placeholderTextColor="#9D9282"
                          autoCapitalize="characters"
                          style={[styles.input, styles.unitInput]}
                        />
                      </View>
                      {unitDrafts.length > 1 && (
                        <Pressable
                          onPress={() => handleRemoveUnitRow(idx)}
                          hitSlop={8}
                          style={styles.removeUnitBtn}
                        >
                          <MaterialIcons name="close" size={18} color="#B91C1C" />
                        </Pressable>
                      )}
                    </View>
                  ))}
                  <Pressable onPress={handleAddUnitRow} style={styles.addAttrBtn}>
                    <MaterialIcons name="add" size={18} color="#A86D14" />
                    <Text style={styles.addAttrText}>Add Another Unit</Text>
                  </Pressable>
                </View>
              )}
            </View>
          </ScrollView>

          {/* Footer Action Bar */}
          <View style={styles.footerBar}>
            <Pressable
              onPress={onClose}
              disabled={saving}
              style={styles.cancelBtn}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </Pressable>

            <Pressable
              onPress={handleSave}
              disabled={saving}
              style={[styles.saveWrap, saving && { opacity: 0.72 }]}
            >
              <LinearGradient
                colors={['#D59B38', '#BA7B1C']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.saveBtn}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveBtnText}>Save Product &amp; Inventory</Text>
                )}
              </LinearGradient>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function SectionHeader({
  title,
  icon,
}: {
  title: string;
  icon: React.ComponentProps<typeof MaterialIcons>['name'];
}) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionHeaderLeft}>
        <MaterialIcons name="drag-indicator" size={18} color="#B9A68B" />
        <MaterialIcons name={icon} size={18} color="#C58B2A" />
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
    </View>
  );
}

function FieldLabel({ label, required = false }: { label: string; required?: boolean }) {
  return (
    <Text style={styles.label}>
      {label}
      {required ? <Text style={styles.requiredMark}> *</Text> : null}
    </Text>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FAF4E8',
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EADCC5',
  },
  headerTextWrap: {
    flex: 1,
    paddingRight: 12,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#14213D',
    letterSpacing: 0.6,
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#6F6558',
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FBF5E8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 28,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    padding: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    color: '#B91C1C',
    fontWeight: '600',
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 15,
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  summaryCard: {
    backgroundColor: '#FFFDF8',
    borderColor: '#DFC38D',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3E9D8',
  },
  sectionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#14213D',
  },
  label: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#3E3427',
    marginBottom: 5,
    marginTop: 6,
  },
  requiredMark: {
    color: '#DC2626',
  },
  helperText: {
    fontSize: 12,
    color: '#7A6E5D',
    marginBottom: 8,
  },
  input: {
    backgroundColor: '#FFFDF9',
    borderWidth: 1.2,
    borderColor: '#E5D8C3',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#2B241B',
    marginBottom: 6,
  },
  textArea: {
    minHeight: 74,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
  },
  col: {
    flex: 1,
  },
  selectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFDF9',
    borderWidth: 1.2,
    borderColor: '#E5D8C3',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 6,
  },
  selectValue: {
    flex: 1,
    fontSize: 13.5,
    color: '#2B241B',
    fontWeight: '600',
    marginRight: 8,
  },
  dropdownList: {
    borderWidth: 1,
    borderColor: '#E5D8C3',
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    marginBottom: 8,
    overflow: 'hidden',
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F6EFE2',
  },
  dropdownItemActive: {
    backgroundColor: '#FBF3E2',
  },
  dropdownItemText: {
    flex: 1,
    fontSize: 13,
    color: '#3E3427',
  },
  dropdownItemTextActive: {
    fontWeight: '700',
    color: '#A86D14',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
    marginBottom: 6,
  },
  uomChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E5D8C3',
    backgroundColor: '#FFFDF9',
  },
  uomChipActive: {
    borderColor: '#C58B2A',
    backgroundColor: '#FBF3E2',
  },
  uomChipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#5C5142',
  },
  uomChipTextActive: {
    color: '#A86D14',
    fontWeight: '700',
  },
  summaryGrid: {
    backgroundColor: '#FBF7EE',
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#EDE1CA',
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#EFE4D0',
  },
  summaryLastRow: {
    borderBottomWidth: 0,
  },
  summaryLabel: {
    fontSize: 12.5,
    color: '#6F6558',
    fontWeight: '600',
  },
  summaryValue: {
    fontSize: 13.5,
    color: '#14213D',
    fontWeight: '700',
    maxWidth: '58%',
  },
  summaryValueGold: {
    color: '#A86D14',
    fontSize: 15,
    fontWeight: '800',
  },
  attrItem: {
    marginBottom: 4,
  },
  attrHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
    marginTop: 4,
  },
  attrLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#3E3427',
    textTransform: 'capitalize',
  },
  addAttrBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1.2,
    borderStyle: 'dashed',
    borderColor: '#C58B2A',
    backgroundColor: '#FBF6EA',
    borderRadius: 11,
    paddingVertical: 10,
    marginTop: 6,
  },
  addAttrText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#A86D14',
  },
  newAttrBox: {
    backgroundColor: '#FBF7EE',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E6D6B9',
    marginTop: 6,
  },
  newAttrTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#14213D',
    marginBottom: 6,
  },
  newAttrActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 4,
  },
  smallCancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D6C8B2',
  },
  smallCancelText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#6F6558',
  },
  smallAddBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#C58B2A',
  },
  smallAddText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  unitList: {
    gap: 6,
  },
  unitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FBF7EE',
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  unitInputs: {
    flex: 1,
  },
  unitInput: {
    marginBottom: 4,
  },
  removeUnitBtn: {
    padding: 4,
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#EADCC5',
  },
  cancelBtn: {
    paddingHorizontal: 18,
    height: 46,
    borderRadius: 12,
    borderWidth: 1.2,
    borderColor: '#D7C8B0',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFDF9',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#5B5144',
  },
  saveWrap: {
    flex: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  saveBtn: {
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  saveBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
