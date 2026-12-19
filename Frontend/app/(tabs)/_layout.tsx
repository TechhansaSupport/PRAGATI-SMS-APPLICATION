import { Tabs } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { Navbar } from '@/src/components/Navbar';
import { NotificationBell } from '@/src/components/NotificationBell';
import { ProfileMenu } from '@/src/components/ProfileMenu';

export default function TabLayout() {
  return (
    <Tabs
      tabBar={(props) => <Navbar {...props} />}
      screenOptions={{
        headerStyle: { backgroundColor: '#FFFFFF' },
        headerTintColor: '#14213D',
        headerTitleStyle: { fontWeight: '800' },
        headerShadowVisible: false,
        headerRight: () => (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <NotificationBell />
            <ProfileMenu />
          </View>
        ),
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
        }}
      />
      <Tabs.Screen
        name="items"
        options={{
          title: 'Manage Items',
        }}
      />
      <Tabs.Screen
        name="billing"
        options={{
          title: 'POS Billing',
        }}
      />
      <Tabs.Screen
        name="invoices"
        options={{
          title: 'Invoices',
        }}
      />
      <Tabs.Screen
        name="returns"
        options={{
          title: 'Replace / Refund',
        }}
      />
    </Tabs>
  );
}
