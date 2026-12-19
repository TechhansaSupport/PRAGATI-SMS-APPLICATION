import { StatusBar } from 'expo-status-bar';
import { Platform, StyleSheet, Text, View } from 'react-native';

export default function ModalScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>PRAGATI SMS</Text>
      <View style={styles.separator} />
      <Text style={styles.subtitle}>Store Management System</Text>

      {/* Use a light status bar on iOS to account for the black space above the modal */}
      <StatusBar style={Platform.OS === 'ios' ? 'light' : 'auto'} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FAF4E8',
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#14213D',
  },
  subtitle: {
    fontSize: 13,
    color: '#6F6558',
  },
  separator: {
    marginVertical: 20,
    height: 1,
    width: '60%',
    backgroundColor: '#EADCC5',
  },
});
