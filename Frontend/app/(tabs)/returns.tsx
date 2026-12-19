import React from 'react';
import { StyleSheet, View } from 'react-native';

import { ReturnRefundModal } from '@/src/components/ReturnRefundModal';

export default function ReturnsScreen() {
  return (
    <View style={styles.container}>
      <ReturnRefundModal />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAF4E8',
  },
});
