export type TrackingMode =
  | 'quantity'
  | 'batch'
  | 'lot'
  | 'serial'
  | 'batch-expiry'
  | 'non-tracked';

export type InventoryUnitStatus =
  | 'available'
  | 'assigned'
  | 'in_repair'
  | 'damaged'
  | 'sold';

export interface InventoryUnit {
  _id?: string;
  itemId?: string;
  storeId?: string;
  serialNumber?: string | null;
  macAddress?: string | null;
  status: InventoryUnitStatus;
  assignedTo?: string | null;
  assignedAt?: string | null;
  createdAt?: string;
}

export interface ItemPricing {
  purchasePrice: number;
  sellingPrice: number;
  mrp: number;
  taxCategory: string;
  tax: number;
  discount: number;
}

export interface ItemUnitDetails {
  baseUnit: string;
  purchaseUnit: string;
  salesUnit: string;
  conversion: string;
}

export interface ItemStockSettings {
  reorderLevel: number;
  reorderQuantity: number;
}

export type StockStatusLabel = 'Available' | 'Shortage' | 'Out of Stock';

export interface StoreCustomFieldDef {
  name: string;
  label: string;
  type: string;
  options?: string[];
  applicableCategories?: string[];
  showOnFrontdesk?: boolean;
  showOnInvoice?: boolean;
}

export interface StoreInventoryConfig {
  storeId: string;
  name: string;
  productCustomFields?: StoreCustomFieldDef[];
  itemModalSectionOrder?: string[];
}

export interface InventoryItem {
  _id: string;
  name: string;
  category: string;
  trackingType: TrackingMode;
  sku?: string;
  barcode?: string;
  description?: string;
  unitOfMeasurement?: string;
  unitDetails?: Partial<ItemUnitDetails>;
  specifications?: Record<string, string>;
  companyName?: string;
  manufacturer?: string;
  countryOfOrigin?: string;
  variant?: string;
  modelName?: string;
  modelYear?: number | null;
  price: number;
  pricing?: Partial<ItemPricing>;
  notes?: string;
  shortageThreshold?: number;
  stockSettings?: Partial<ItemStockSettings>;
  storeId: string;
  customFields?: Record<string, unknown>;
  totalStock: number;
  availableStock: number;
  assignedStock: number;
  inRepairStock: number;
  damagedStock: number;
  wastageStock?: number;
  soldStock: number;
  status: StockStatusLabel;
  inventoryUnits?: InventoryUnit[];
  createdAt?: string;
  updatedAt?: string;
}

export interface AssetStats {
  totalAssets: number;
  activeCirculation: number;
  available: number;
  assigned: number;
  inRepair: number;
  damaged: number;
  sold: number;
}

export interface SaveItemPayload {
  name: string;
  category: string;
  trackingType: TrackingMode;
  sku?: string;
  barcode?: string;
  description?: string;
  unitOfMeasurement: string;
  unitDetails: ItemUnitDetails;
  companyName?: string;
  manufacturer?: string;
  countryOfOrigin?: string;
  variant?: string;
  price: number;
  pricing: ItemPricing;
  shortageThreshold: number;
  stockSettings: ItemStockSettings;
  customFields: Record<string, unknown>;
  bulkQuantity?: number;
  inventoryUnits?: { serialNumber?: string; macAddress?: string }[];
}
