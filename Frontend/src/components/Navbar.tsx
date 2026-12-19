import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { useAuthStore } from '@/src/store/authStore';

interface NavModuleItem {
  key: string;
  label: string;
  icon: React.ComponentProps<typeof MaterialIcons>['name'];
  routeName?: string;
  adminOnly?: boolean;
}

const NAV_MODULES: NavModuleItem[] = [
  { key: 'home', label: 'Home', icon: 'home', routeName: 'index' },
  { key: 'items', label: 'Manage Items', icon: 'inventory-2', routeName: 'items' },
  { key: 'billing', label: 'POS Billing', icon: 'point-of-sale', routeName: 'billing' },
  { key: 'invoices', label: 'Invoices', icon: 'receipt-long', routeName: 'invoices' },
  { key: 'returns', label: 'Returns', icon: 'assignment-return', routeName: 'returns' },
  { key: 'customers', label: 'Customers', icon: 'people' },
  { key: 'wastage', label: 'Wastage', icon: 'delete-sweep', adminOnly: true },
  { key: 'payments', label: 'Payments', icon: 'payments' },
  { key: 'staff', label: 'Staff', icon: 'badge', adminOnly: true },
  { key: 'store', label: 'Store', icon: 'storefront', adminOnly: true },
];

export function Navbar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const role = useAuthStore((s) => s.role);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2200);
    return () => clearTimeout(timer);
  }, [notice]);

  const activeRouteName = state.routes[state.index]?.name;
  const visibleItems = NAV_MODULES.filter(
    (item) => !(item.adminOnly && role === 'frontdesk')
  );

  const bottomPadding = Math.max(insets.bottom, Platform.OS === 'web' ? 8 : 6);

  return (
    <View style={[styles.wrapper, { paddingBottom: bottomPadding }]}>
      {notice ? (
        <View style={styles.toastPill}>
          <MaterialIcons name="info-outline" size={14} color="#FFFFFF" />
          <Text style={styles.toastText}>{notice}</Text>
        </View>
      ) : null}

      {/* Curved Dock Container */}
      <View style={styles.curveBar}>
        {/* Decorative Gentle Gold Curve Accent */}
        <View style={styles.curveAccentWrap} pointerEvents="none">
          <Svg width="100%" height="14" viewBox="0 0 400 14" preserveAspectRatio="none">
            <Path
              d="M0,13 Q200,0 400,13"
              stroke="#DFC18A"
              strokeWidth="1.5"
              fill="none"
            />
          </Svg>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          bounces
        >
          {visibleItems.map((item) => {
            const isRoute = Boolean(item.routeName);
            const isFocused = isRoute && activeRouteName === item.routeName;

            const handlePress = () => {
              if (!item.routeName) {
                setNotice(`${item.label} module coming next`);
                return;
              }
              const targetRoute = state.routes.find((r) => r.name === item.routeName);
              if (!targetRoute) {
                setNotice(`${item.label} is not registered yet`);
                return;
              }
              const event = navigation.emit({
                type: 'tabPress',
                target: targetRoute.key,
                canPreventDefault: true,
              });
              if (!isFocused && !event.defaultPrevented) {
                navigation.navigate(targetRoute.name);
              }
            };

            return (
              <Pressable
                key={item.key}
                onPress={handlePress}
                accessibilityRole="tab"
                accessibilityState={{ selected: isFocused }}
                style={({ pressed }) => [
                  styles.navItem,
                  pressed && styles.navItemPressed,
                ]}
              >
                {isFocused ? (
                  <LinearGradient
                    colors={['#E3B764', '#C18523']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.activeIconCircle}
                  >
                    <MaterialIcons name={item.icon} size={22} color="#FFFFFF" />
                  </LinearGradient>
                ) : (
                  <View
                    style={[
                      styles.inactiveIconCircle,
                      !isRoute && styles.upcomingIconCircle,
                    ]}
                  >
                    <MaterialIcons
                      name={item.icon}
                      size={21}
                      color={isRoute ? '#8C6220' : '#9B8F7E'}
                    />
                  </View>
                )}

                <Text
                  numberOfLines={1}
                  style={[
                    styles.navLabel,
                    isFocused && styles.navLabelActive,
                    !isRoute && styles.navLabelUpcoming,
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: '#FAF4E8',
    paddingHorizontal: 10,
    paddingTop: 2,
  },
  toastPill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#14213D',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    marginBottom: 6,
  },
  toastText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '600',
  },
  curveBar: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    borderWidth: 1,
    borderColor: '#EADCC5',
    paddingTop: 8,
    paddingBottom: 8,
    shadowColor: '#7B561B',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 10,
    overflow: 'hidden',
  },
  curveAccentWrap: {
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
  },
  scrollContent: {
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 6,
  },
  navItem: {
    minWidth: 74,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  navItemPressed: {
    opacity: 0.78,
  },
  activeIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#9C6815',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 6,
    elevation: 5,
    marginBottom: 3,
  },
  inactiveIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FBF5E8',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 3,
  },
  upcomingIconCircle: {
    backgroundColor: '#F5EFE4',
  },
  navLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#6F6558',
  },
  navLabelActive: {
    color: '#14213D',
    fontWeight: '800',
  },
  navLabelUpcoming: {
    color: '#9B8F7E',
  },
});
