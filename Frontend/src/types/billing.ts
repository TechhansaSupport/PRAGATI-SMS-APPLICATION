export type PaymentMethod = 'Cash' | 'UPI' | 'Card' | 'Split Payment';

export type SinglePaymentMethod = 'Cash' | 'UPI' | 'Card';

export interface SplitPaymentEntry {
  method: SinglePaymentMethod;
  amount: number;
}

export interface InvoiceItemPayload {
  id: string;
  name: string;
  serialNumber?: string;
  category?: string;
  price: number;
  quantity: number;
  taxRate: number;
  discountRate: number;
  unitOfMeasurement?: string;
  brand?: string;
  variant?: string;
  manufacturer?: string;
  countryOfOrigin?: string;
  description?: string;
  customFields?: Record<string, unknown>;
  specifications?: Record<string, string>;
}

export interface CartItem extends InvoiceItemPayload {
  availableStock: number;
  isSerialized: boolean;
  selectedSerials: string[];
}

export interface CreateInvoicePayload {
  invoiceNumber: string;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  paymentMethod: PaymentMethod;
  splitPayments?: SplitPaymentEntry[];
  subtotal: number;
  discountTotal: number;
  tax: number;
  total: number;
  items: InvoiceItemPayload[];
}

export interface InvoiceRecord {
  _id: string;
  storeId: string;
  invoiceNumber: string;
  date: string;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  paymentMethod: string;
  splitPayments?: SplitPaymentEntry[];
  subtotal: number;
  discountTotal: number;
  tax: number;
  total: number;
  items: (InvoiceItemPayload & {
    _id?: string;
    alreadyReturnedQty?: number;
    remainingReturnableQty?: number;
    isFullyReturned?: boolean;
    returnedSerials?: string[];
    lastReturn?: {
      recordNumber: string;
      type: 'refund' | 'replacement';
      createdAt: string;
      refundAmount?: number;
      additionalPayment?: number;
      condition?: 'good' | 'defective';
    } | null;
  })[];
  billedBy?: string;
  status: string;
  downloadToken?: string;
  returnRecord?: ReturnRecord;
  returnRecords?: ReturnRecord[];
  hasReturns?: boolean;
  isFullyReturned?: boolean;
}

export type ReturnOperationType = 'replacement' | 'refund';
export type ReturnItemCondition = 'good' | 'defective';

export interface ProcessReturnPayload {
  type: ReturnOperationType;
  originalInvoiceNumber: string;
  returnedItem: {
    itemId: string;
    name: string;
    category?: string;
    brand?: string;
    variant?: string;
    quantity: number;
    serialNumber?: string;
  };
  replacementItem?: {
    itemId: string;
    name: string;
    category?: string;
    brand?: string;
    variant?: string;
    serialNumber?: string;
  };
  condition: ReturnItemCondition;
  defectReason?: string;
  defectNote?: string;
  additionalPaymentMethod?: SinglePaymentMethod;
  refundMethod?: SinglePaymentMethod;
  notes?: string;
}

export interface ReturnRecord {
  _id: string;
  storeId: string;
  recordNumber: string;
  type: ReturnOperationType;
  originalInvoiceNumber: string;
  originalInvoiceDate?: string;
  customer: {
    name: string;
    phone: string;
    email: string;
  };
  returnedItem: {
    itemId: string;
    name: string;
    category?: string;
    brand?: string;
    variant?: string;
    originalPrice: number;
    quantity: number;
    serialNumber?: string;
    condition: ReturnItemCondition;
    defectReason?: string;
    defectNote?: string;
  };
  replacementItem?: {
    itemId: string;
    name: string;
    category?: string;
    brand?: string;
    variant?: string;
    price: number;
    quantity: number;
    serialNumber?: string;
  };
  financials: {
    originalAmount: number;
    replacementAmount: number;
    priceDifference: number;
    additionalPayment: number;
    additionalPaymentMethod: string;
    refundAmount: number;
    refundMethod: string;
  };
  processedBy: string;
  status: string;
  replacementInvoiceNumber?: string;
  notes?: string;
  downloadToken?: string;
  createdAt: string;
}
