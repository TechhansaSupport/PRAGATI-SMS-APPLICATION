import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Billing } from '@/src/components/Billing';

export default function BillingScreen() {
  return (
    <View style={styles.container}>
      <Billing />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAF4E8',
  },
});
