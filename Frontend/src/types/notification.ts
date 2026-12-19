export type StoreNotificationType = 'item_added' | 'item_sold' | 'wastage_added';

export interface StoreNotification {
  _id: string;
  storeId: string;
  type: StoreNotificationType;
  title: string;
  message: string;
  actor: string;
  referenceId: string;
  metadata?: Record<string, unknown>;
  read: boolean;
  pushed: boolean;
  createdAt: string;
}

export interface GetNotificationsResponse {
  success: boolean;
  unreadCount: number;
  pushEnabled: boolean;
  count: number;
  data: StoreNotification[];
}
