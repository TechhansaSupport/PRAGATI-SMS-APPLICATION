import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { loginWithSlugApi, normalizeSlugInput, verifyStoreApi } from '@/src/api/auth';
import { extractApiErrorMessage } from '@/src/api/client';
import { LoginBackdrop } from '@/src/components/LoginBackdrop';
import { useAuthStore } from '@/src/store/authStore';

type LoginStep = 1 | 2;

const COLORS = {
  navy: '#14213D',
  text: '#2B241B',
  muted: '#6F6558',
  gold: '#C58B2A',
  goldDark: '#A86D14',
  goldLight: '#E8C57B',
  goldSoft: '#FBF3E2',
  border: '#E7DCC9',
  cardBg: 'rgba(255, 255, 255, 0.96)',
  errorBg: '#FEF2F2',
  errorBorder: '#FECACA',
  errorText: '#B91C1C',
  successBg: '#ECFDF5',
  successBorder: '#A7F3D0',
  successText: '#047857',
};

export default function MultiTenantLoginScreen() {
  const {
    verifiedStore,
    rememberedSlug,
    rememberedUsername,
    rememberMe: storedRememberMe,
    sessionNotice,
    setVerifiedStore,
    clearVerifiedStore,
    setAuthenticatedSession,
    setSessionNotice,
  } = useAuthStore();

  const [step, setStep] = useState<LoginStep>(1);
  const [slugInput, setSlugInput] = useState(rememberedSlug || '');
  const [username, setUsername] = useState(rememberedUsername || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(storedRememberMe);

  const [verifying, setVerifying] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [forgotPasswordHint, setForgotPasswordHint] = useState(false);

  useEffect(() => {
    if (rememberedSlug && !slugInput) {
      setSlugInput(rememberedSlug);
    }
    if (rememberedUsername && !username) {
      setUsername(rememberedUsername);
    }
    setRememberMe(storedRememberMe);
  }, [rememberedSlug, rememberedUsername, storedRememberMe, slugInput, username]);

  // Keep UI consistent if verified tenant state was cleared externally
  useEffect(() => {
    if (!verifiedStore && step > 1) {
      setStep(1);
    }
  }, [verifiedStore, step]);

  const handleSlugTextChange = (text: string) => {
    setSlugInput(text);
    setErrorMessage(null);
    if (sessionNotice) setSessionNotice(null);
    if (verifiedStore && normalizeSlugInput(text) !== verifiedStore.slug) {
      clearVerifiedStore();
    }
  };

  const handleChangeSlug = () => {
    clearVerifiedStore();
    setPassword('');
    setErrorMessage(null);
    setForgotPasswordHint(false);
    setStep(1);
  };

  const handleVerifyStore = async () => {
    const cleanedSlug = normalizeSlugInput(slugInput);
    if (!cleanedSlug) {
      setErrorMessage('Please enter your Store Slug to continue.');
      return;
    }

    setErrorMessage(null);
    setSessionNotice(null);
    setVerifying(true);
    clearVerifiedStore();

    try {
      const result = await verifyStoreApi(cleanedSlug);
      if (!result.success || !result.verified || !result.store) {
        setErrorMessage(result.message || 'Could not verify this store slug.');
        return;
      }

      setSlugInput(result.store.slug);
      setVerifiedStore(result.store);
      setStep(2);
    } catch (err) {
      setErrorMessage(
        extractApiErrorMessage(err, 'Store not found. Please check your store slug and try again.')
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleLogin = async () => {
    if (!verifiedStore) {
      setErrorMessage('Please verify your store slug first.');
      setStep(1);
      return;
    }

    const trimmedUsername = username.trim();
    if (!trimmedUsername) {
      setErrorMessage('Please enter your User ID or Staff Email.');
      return;
    }
    if (!password) {
      setErrorMessage('Please enter your password.');
      return;
    }

    setErrorMessage(null);
    setSessionNotice(null);
    setLoggingIn(true);

    try {
      const response = await loginWithSlugApi({
        slug: verifiedStore.slug,
        username: trimmedUsername,
        password,
      });

      if (!response.success || !response.token) {
        setErrorMessage(response.message || response.error || 'Authentication failed.');
        return;
      }

      const normalizedRole = response.role === 'frontdesk' ? 'frontdesk' : 'store_admin';
      const canonicalSlug =
        response.store?.slug || response.store?.storeId || verifiedStore.slug;

      await setAuthenticatedSession({
        token: response.token,
        role: normalizedRole,
        slug: normalizeSlugInput(canonicalSlug),
        store: response.store ?? {
          storeId: verifiedStore.storeId,
          slug: verifiedStore.slug,
          name: verifiedStore.name,
          code: verifiedStore.code,
        },
        user: response.user ?? null,
        rememberMe,
        username: trimmedUsername,
      });
    } catch (err) {
      setErrorMessage(
        extractApiErrorMessage(err, 'Invalid credentials. Please verify your username and password.')
      );
    } finally {
      setLoggingIn(false);
    }
  };

  const renderBadgeIcon = () => {
    if (step === 1) return 'storefront';
    return 'groups';
  };

  const displayedError = errorMessage || sessionNotice;

  return (
    <View style={styles.root}>
      <LoginBackdrop />

      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Top Branding */}
            <View style={styles.brandSection}>
              <View style={styles.logoRing}>
                <Image
                  source={require('@/assets/images/logo.png')}
                  style={styles.logoImage}
                  resizeMode="contain"
                />
              </View>

              <Text style={styles.brandTitle}>PRAGATI SMS</Text>

              <View style={styles.subtitleRow}>
                <View style={styles.goldLine} />
                <Text style={styles.brandSubtitle}>Store Management System</Text>
                <View style={styles.goldLine} />
              </View>

              <Text style={styles.tagline}>Smart Store. Better Business.</Text>
              <Svg width={150} height={12} viewBox="0 0 150 12" style={styles.taglineSwoop}>
                <Path
                  d="M4,8 Q75,1 146,6"
                  stroke={COLORS.gold}
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  fill="none"
                  opacity={0.75}
                />
              </Svg>
            </View>

            {/* Elevated White Login Card */}
            <View style={styles.cardWrapper}>
              {/* Overlapping Circular Gold Badge */}
              <View style={styles.cardBadgeOuter}>
                <LinearGradient
                  colors={['#E3B866', '#C58B2A']}
                  style={styles.cardBadgeInner}
                >
                  <MaterialIcons name={renderBadgeIcon()} size={26} color="#FFFFFF" />
                </LinearGradient>
              </View>

              <View style={styles.card}>
                {/* 2-Step Indicator */}
                <View style={styles.stepperRow}>
                  {([
                    { num: 1, label: 'Store' },
                    { num: 2, label: 'Sign In' },
                  ] as const).map((item, idx) => {
                    const isActive = step === item.num;
                    const isDone = step > item.num;
                    return (
                      <React.Fragment key={item.num}>
                        <View style={styles.stepChip}>
                          <View
                            style={[
                              styles.stepDot,
                              isActive && styles.stepDotActive,
                              isDone && styles.stepDotDone,
                            ]}
                          >
                            {isDone ? (
                              <MaterialIcons name="check" size={11} color="#FFFFFF" />
                            ) : (
                              <Text
                                style={[
                                  styles.stepNum,
                                  (isActive || isDone) && styles.stepNumActive,
                                ]}
                              >
                                {item.num}
                              </Text>
                            )}
                          </View>
                          <Text
                            style={[
                              styles.stepLabel,
                              isActive && styles.stepLabelActive,
                            ]}
                          >
                            {item.label}
                          </Text>
                        </View>
                        {idx < 1 && <View style={styles.stepConnector} />}
                      </React.Fragment>
                    );
                  })}
                </View>

                {/* Error / Session Notice Banner */}
                {displayedError ? (
                  <View style={styles.errorBanner}>
                    <MaterialIcons name="error-outline" size={18} color={COLORS.errorText} />
                    <Text style={styles.errorText}>{displayedError}</Text>
                  </View>
                ) : null}

                {/* STEP 1: Store Identification */}
                {step === 1 && (
                  <View style={styles.stepContainer}>
                    <Text style={styles.cardTitle}>Identify Store</Text>
                    <Text style={styles.cardSubtitle}>
                      Enter your unique store slug to connect
                    </Text>

                    <View style={styles.inputBox}>
                      <MaterialIcons
                        name="storefront"
                        size={20}
                        color={COLORS.gold}
                        style={styles.inputIcon}
                      />
                      <TextInput
                        value={slugInput}
                        onChangeText={handleSlugTextChange}
                        placeholder="Store Slug (e.g. megamart)"
                        placeholderTextColor="#9D9282"
                        autoCapitalize="none"
                        autoCorrect={false}
                        returnKeyType="done"
                        onSubmitEditing={handleVerifyStore}
                        editable={!verifying}
                        style={styles.inputField}
                      />
                      {slugInput.length > 0 && !verifying && (
                        <Pressable
                          onPress={() => handleSlugTextChange('')}
                          hitSlop={8}
                          accessibilityLabel="Clear store slug"
                        >
                          <MaterialIcons name="close" size={18} color="#9D9282" />
                        </Pressable>
                      )}
                    </View>

                    <Pressable
                      onPress={handleVerifyStore}
                      disabled={verifying}
                      style={({ pressed }) => [
                        styles.ctaWrap,
                        pressed && !verifying && styles.ctaPressed,
                        verifying && styles.ctaDisabled,
                      ]}
                    >
                      <LinearGradient
                        colors={['#D59B38', '#BA7B1C']}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 0 }}
                        style={styles.ctaButton}
                      >
                        {verifying ? (
                          <View style={styles.loadingRow}>
                            <ActivityIndicator size="small" color="#FFFFFF" />
                            <Text style={styles.ctaText}>Verifying Store...</Text>
                          </View>
                        ) : (
                          <View style={styles.ctaInner}>
                            <Text style={styles.ctaText}>Verify Store</Text>
                            <MaterialIcons name="arrow-forward" size={19} color="#FFFFFF" />
                          </View>
                        )}
                      </LinearGradient>
                    </Pressable>
                  </View>
                )}

                {/* STEP 2: User Authentication */}
                {step === 2 && verifiedStore && (
                  <View style={styles.stepContainer}>
                    {/* Verified Tenant Identity Pill */}
                    <View style={styles.tenantPill}>
                      <View style={styles.tenantPillLeft}>
                        <MaterialIcons name="verified" size={16} color={COLORS.goldDark} />
                        <View style={styles.tenantTextWrap}>
                          <Text style={styles.tenantName} numberOfLines={1}>
                            {verifiedStore.name}
                          </Text>
                          <Text style={styles.tenantSlug}>@{verifiedStore.slug}</Text>
                        </View>
                      </View>
                      <Pressable onPress={handleChangeSlug} hitSlop={8}>
                        <Text style={styles.changeSlugLink}>Change</Text>
                      </Pressable>
                    </View>

                    <Text style={styles.cardTitle}>Welcome Back!</Text>
                    <Text style={styles.cardSubtitle}>
                      Sign in to continue to your account
                    </Text>

                    {/* Username / Email Input */}
                    <View style={styles.inputBox}>
                      <MaterialIcons
                        name="person"
                        size={20}
                        color={COLORS.gold}
                        style={styles.inputIcon}
                      />
                      <TextInput
                        value={username}
                        onChangeText={(text) => {
                          setUsername(text);
                          setErrorMessage(null);
                        }}
                        placeholder="User ID / Email"
                        placeholderTextColor="#9D9282"
                        autoCapitalize="none"
                        autoCorrect={false}
                        keyboardType="email-address"
                        returnKeyType="next"
                        editable={!loggingIn}
                        style={styles.inputField}
                      />
                    </View>

                    {/* Password Input */}
                    <View style={styles.inputBox}>
                      <MaterialIcons
                        name="lock"
                        size={20}
                        color={COLORS.gold}
                        style={styles.inputIcon}
                      />
                      <TextInput
                        value={password}
                        onChangeText={(text) => {
                          setPassword(text);
                          setErrorMessage(null);
                        }}
                        placeholder="Password"
                        placeholderTextColor="#9D9282"
                        secureTextEntry={!showPassword}
                        autoCapitalize="none"
                        autoCorrect={false}
                        returnKeyType="done"
                        onSubmitEditing={handleLogin}
                        editable={!loggingIn}
                        style={styles.inputField}
                      />
                      <Pressable
                        onPress={() => setShowPassword((prev) => !prev)}
                        hitSlop={10}
                        accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                      >
                        <MaterialIcons
                          name={showPassword ? 'visibility' : 'visibility-off'}
                          size={20}
                          color="#8C8070"
                        />
                      </Pressable>
                    </View>

                    {/* Remember Me & Forgot Password */}
                    <View style={styles.optionsRow}>
                      <Pressable
                        onPress={() => setRememberMe((prev) => !prev)}
                        style={styles.rememberRow}
                        hitSlop={8}
                      >
                        <View
                          style={[
                            styles.checkbox,
                            rememberMe && styles.checkboxChecked,
                          ]}
                        >
                          {rememberMe && (
                            <MaterialIcons name="check" size={13} color="#FFFFFF" />
                          )}
                        </View>
                        <Text style={styles.rememberText}>Remember Me</Text>
                      </Pressable>

                      <Pressable
                        onPress={() => setForgotPasswordHint((prev) => !prev)}
                        hitSlop={8}
                      >
                        <Text style={styles.forgotText}>Forgot Password?</Text>
                      </Pressable>
                    </View>

                    {forgotPasswordHint && (
                      <View style={styles.hintBox}>
                        <Text style={styles.hintText}>
                          Frontdesk staff can ask their Store Admin to reset credentials. Store
                          Admins can contact Techhansa Pragati support.
                        </Text>
                      </View>
                    )}

                    {/* Login CTA */}
                    <Pressable
                      onPress={handleLogin}
                      disabled={loggingIn}
                      style={({ pressed }) => [
                        styles.ctaWrap,
                        pressed && !loggingIn && styles.ctaPressed,
                        loggingIn && styles.ctaDisabled,
                      ]}
                    >
                      <LinearGradient
                        colors={['#D59B38', '#BA7B1C']}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 0 }}
                        style={styles.ctaButton}
                      >
                        {loggingIn ? (
                          <View style={styles.loadingRow}>
                            <ActivityIndicator size="small" color="#FFFFFF" />
                            <Text style={styles.ctaText}>Signing In...</Text>
                          </View>
                        ) : (
                          <View style={styles.ctaInner}>
                            <Text style={styles.ctaText}>Login</Text>
                            <MaterialIcons name="arrow-forward" size={19} color="#FFFFFF" />
                          </View>
                        )}
                      </LinearGradient>
                    </Pressable>
                  </View>
                )}
              </View>
            </View>

            {/* Footer */}
            <View style={styles.footerSection}>
              <View style={styles.trustBadgeRow}>
                <MaterialIcons name="verified-user" size={18} color={COLORS.gold} />
              </View>
              <View style={styles.trustLineRow}>
                <View style={styles.footerDivider} />
                <Text style={styles.trustText}>Secure &amp; Trusted Platform</Text>
                <View style={styles.footerDivider} />
              </View>
              <View style={styles.poweredRow}>
                <View style={styles.poweredDivider} />
                <Text style={styles.poweredText}>Powered by Techhansa Solutions</Text>
                <View style={styles.poweredDivider} />
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FAF3E4',
  },
  safeArea: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 18,
    alignItems: 'center',
  },
  brandSection: {
    alignItems: 'center',
    marginTop: 4,
    marginBottom: 24,
  },
  logoRing: {
    width: 84,
    height: 84,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  logoImage: {
    width: 84,
    height: 84,
  },
  brandTitle: {
    fontSize: 27,
    fontWeight: '800',
    color: COLORS.navy,
    letterSpacing: 1.1,
  },
  subtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  goldLine: {
    width: 28,
    height: 1.2,
    backgroundColor: COLORS.goldLight,
  },
  brandSubtitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#4B4338',
  },
  tagline: {
    marginTop: 8,
    fontSize: 12.5,
    fontStyle: 'italic',
    color: '#5A4F42',
  },
  taglineSwoop: {
    marginTop: 2,
  },
  cardWrapper: {
    width: '100%',
    maxWidth: 420,
    marginTop: 12,
    alignItems: 'center',
  },
  cardBadgeOuter: {
    zIndex: 2,
    marginBottom: -26,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#FFFFFF',
    padding: 4,
    shadowColor: '#8B621D',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 6,
  },
  cardBadgeInner: {
    flex: 1,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: '100%',
    backgroundColor: COLORS.cardBg,
    borderRadius: 24,
    paddingTop: 38,
    paddingBottom: 24,
    paddingHorizontal: 22,
    borderWidth: 1,
    borderColor: '#EFE4D1',
    shadowColor: '#6B4C18',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.12,
    shadowRadius: 22,
    elevation: 7,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  stepChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  stepDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#D6C8B2',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  stepDotActive: {
    borderColor: COLORS.gold,
    backgroundColor: COLORS.goldSoft,
  },
  stepDotDone: {
    borderColor: COLORS.gold,
    backgroundColor: COLORS.gold,
  },
  stepNum: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#9A8D7B',
  },
  stepNumActive: {
    color: COLORS.goldDark,
  },
  stepLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#9A8D7B',
  },
  stepLabelActive: {
    color: COLORS.navy,
  },
  stepConnector: {
    width: 18,
    height: 1.5,
    backgroundColor: '#E5D9C5',
    marginHorizontal: 6,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.errorBg,
    borderWidth: 1,
    borderColor: COLORS.errorBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    color: COLORS.errorText,
    fontWeight: '500',
    lineHeight: 17,
  },
  stepContainer: {
    width: '100%',
  },
  cardTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.navy,
    textAlign: 'center',
  },
  cardSubtitle: {
    fontSize: 13,
    color: COLORS.muted,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 18,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1.2,
    borderColor: COLORS.border,
    borderRadius: 13,
    paddingHorizontal: 13,
    height: 50,
    marginBottom: 13,
  },
  inputIcon: {
    marginRight: 10,
  },
  inputField: {
    flex: 1,
    fontSize: 14.5,
    color: COLORS.text,
    paddingVertical: 8,
  },
  verifiedCard: {
    backgroundColor: '#FBF7EE',
    borderWidth: 1.2,
    borderColor: '#E6D4B2',
    borderRadius: 15,
    padding: 15,
    marginBottom: 18,
  },
  verifiedTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.successBg,
    borderWidth: 1,
    borderColor: COLORS.successBorder,
    borderRadius: 20,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  verifiedBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.successText,
  },
  verifiedSlugText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.goldDark,
  },
  verifiedStoreName: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.navy,
    marginBottom: 10,
  },
  metaGrid: {
    flexDirection: 'row',
    gap: 12,
  },
  metaItem: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#EDE2CE',
  },
  metaLabel: {
    fontSize: 10.5,
    color: COLORS.muted,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  metaValue: {
    fontSize: 12.5,
    color: COLORS.text,
    fontWeight: '700',
    marginTop: 2,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 10,
  },
  locationText: {
    fontSize: 12.5,
    color: COLORS.muted,
    fontWeight: '500',
  },
  tenantPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.goldSoft,
    borderWidth: 1,
    borderColor: '#E8D5B0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 14,
  },
  tenantPillLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginRight: 8,
  },
  tenantTextWrap: {
    flex: 1,
  },
  tenantName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.navy,
  },
  tenantSlug: {
    fontSize: 11.5,
    color: COLORS.goldDark,
    fontWeight: '600',
  },
  changeSlugLink: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.goldDark,
    textDecorationLine: 'underline',
  },
  optionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    marginBottom: 16,
  },
  rememberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#CBBBA2',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    borderColor: COLORS.gold,
    backgroundColor: COLORS.gold,
  },
  rememberText: {
    fontSize: 12.5,
    color: '#4B4338',
    fontWeight: '500',
  },
  forgotText: {
    fontSize: 12.5,
    color: COLORS.goldDark,
    fontWeight: '600',
  },
  hintBox: {
    backgroundColor: COLORS.goldSoft,
    borderRadius: 10,
    padding: 10,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#EAD8B4',
  },
  hintText: {
    fontSize: 12,
    color: '#5B4D3C',
    lineHeight: 17,
  },
  ctaWrap: {
    borderRadius: 13,
    overflow: 'hidden',
    shadowColor: '#8B5A12',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.24,
    shadowRadius: 10,
    elevation: 4,
  },
  ctaPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  ctaDisabled: {
    opacity: 0.72,
  },
  ctaButton: {
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  ctaInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  ctaText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  secondaryLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 14,
    paddingVertical: 6,
  },
  secondaryLinkText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.goldDark,
  },
  footerSection: {
    alignItems: 'center',
    marginTop: 22,
    width: '100%',
    maxWidth: 420,
  },
  trustBadgeRow: {
    marginBottom: 4,
  },
  trustLineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  footerDivider: {
    width: 34,
    height: 1,
    backgroundColor: '#E0D0B4',
  },
  trustText: {
    fontSize: 12,
    color: '#5B5144',
    fontWeight: '600',
  },
  poweredRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  poweredDivider: {
    width: 24,
    height: 1,
    backgroundColor: '#D6B882',
  },
  poweredText: {
    fontSize: 11.5,
    color: '#5B4D3C',
    fontWeight: '600',
  },
});
