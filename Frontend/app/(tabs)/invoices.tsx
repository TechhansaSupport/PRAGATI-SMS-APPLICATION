import React from 'react';
import { StyleSheet, View } from 'react-native';

import { HistoryLogs } from '@/src/components/HistoryLogs';

export default function InvoicesScreen() {
  return (
    <View style={styles.container}>
      <HistoryLogs />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAF4E8',
  },
});
