import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  LinearGradient as SvgGradient,
  Path,
  Rect,
  Stop,
} from 'react-native-svg';

export function LoginBackdrop() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <LinearGradient
        colors={['#FFFDF8', '#FAF3E4', '#F6EAD2']}
        locations={[0, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />

      {/* Top-left flowing golden waves */}
      <Svg
        width="100%"
        height="260"
        viewBox="0 0 400 260"
        preserveAspectRatio="none"
        style={styles.topWaves}
      >
        <Defs>
          <SvgGradient id="topGold1" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#D79E3B" stopOpacity="0.45" />
            <Stop offset="100%" stopColor="#F2D492" stopOpacity="0.06" />
          </SvgGradient>
          <SvgGradient id="topGold2" x1="0%" y1="0%" x2="100%" y2="80%">
            <Stop offset="0%" stopColor="#C88A2B" stopOpacity="0.28" />
            <Stop offset="100%" stopColor="#F7E5BE" stopOpacity="0" />
          </SvgGradient>
        </Defs>
        <Path
          d="M0,0 L165,0 C120,42 82,78 0,104 Z"
          fill="url(#topGold1)"
        />
        <Path
          d="M0,18 C72,40 128,16 190,0 L235,0 C156,42 78,94 0,136 Z"
          fill="url(#topGold2)"
        />
      </Svg>

      {/* Sunlit Storefront & City Skyline Illustration behind the card */}
      <View style={styles.skylineWrap}>
        <Svg width="100%" height="210" viewBox="0 0 400 210" preserveAspectRatio="xMidYMax slice">
          <Defs>
            <SvgGradient id="skyFade" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor="#EFE0BE" stopOpacity="0.25" />
              <Stop offset="100%" stopColor="#E6CE9E" stopOpacity="0.6" />
            </SvgGradient>
          </Defs>

          {/* Subtle city silhouettes */}
          <Rect x="24" y="66" width="28" height="114" rx="2" fill="#EAD9B8" opacity="0.45" />
          <Rect x="60" y="48" width="34" height="132" rx="2" fill="#E8D4AE" opacity="0.42" />
          <Rect x="102" y="74" width="26" height="106" rx="2" fill="#EAD9B8" opacity="0.38" />
          <Rect x="136" y="54" width="38" height="126" rx="2" fill="#E7D3AC" opacity="0.4" />
          <Rect x="182" y="78" width="28" height="102" rx="2" fill="#EAD9B8" opacity="0.36" />

          {/* Left watermark shopping cart circle */}
          <Circle cx="56" cy="54" r="30" fill="#F4E6C9" opacity="0.82" />
          <Path
            d="M42,43 L47,43 L51,58 L67,58 L70,48 L49,48"
            stroke="#C79748"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            opacity="0.7"
          />
          <Circle cx="52.5" cy="63" r="2.2" fill="#C79748" opacity="0.7" />
          <Circle cx="65" cy="63" r="2.2" fill="#C79748" opacity="0.7" />

          {/* Right Storefront Illustration */}
          <Rect x="220" y="66" width="164" height="116" rx="6" fill="url(#skyFade)" />
          <Rect x="228" y="92" width="148" height="88" fill="#FAF0DC" opacity="0.85" />
          {/* Store Awning */}
          <Path d="M214,66 L390,66 L396,92 L208,92 Z" fill="#D59B3E" opacity="0.75" />
          <Path d="M234,66 L252,66 L248,92 L230,92 Z" fill="#FFF7E8" opacity="0.8" />
          <Path d="M272,66 L290,66 L288,92 L270,92 Z" fill="#FFF7E8" opacity="0.8" />
          <Path d="M310,66 L328,66 L328,92 L310,92 Z" fill="#FFF7E8" opacity="0.8" />
          <Path d="M348,66 L366,66 L368,92 L350,92 Z" fill="#FFF7E8" opacity="0.8" />
          {/* Store Windows & Door */}
          <Rect x="240" y="106" width="38" height="44" rx="3" fill="#E8D2A6" opacity="0.75" />
          <Rect x="286" y="106" width="38" height="44" rx="3" fill="#E8D2A6" opacity="0.75" />
          <Rect x="334" y="106" width="32" height="72" rx="3" fill="#DFC38D" opacity="0.8" />

          {/* Soft golden trees */}
          <Circle cx="16" cy="140" r="14" fill="#DFBA73" opacity="0.55" />
          <Circle cx="386" cy="142" r="14" fill="#DFBA73" opacity="0.55" />
        </Svg>
      </View>

      {/* Bottom golden waves */}
      <Svg
        width="100%"
        height="130"
        viewBox="0 0 400 130"
        preserveAspectRatio="none"
        style={styles.bottomWaves}
      >
        <Defs>
          <SvgGradient id="botGold1" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#E4BA6C" stopOpacity="0.45" />
            <Stop offset="50%" stopColor="#C88A2B" stopOpacity="0.72" />
            <Stop offset="100%" stopColor="#EED196" stopOpacity="0.52" />
          </SvgGradient>
          <SvgGradient id="botGold2" x1="0%" y1="100%" x2="100%" y2="0%">
            <Stop offset="0%" stopColor="#C88A2B" stopOpacity="0.35" />
            <Stop offset="100%" stopColor="#F5E1B8" stopOpacity="0.65" />
          </SvgGradient>
        </Defs>
        <Path
          d="M0,48 C95,92 185,22 295,46 C345,57 375,32 400,20 L400,130 L0,130 Z"
          fill="url(#botGold2)"
        />
        <Path
          d="M0,76 C105,30 205,104 318,62 C355,48 380,44 400,48 L400,130 L0,130 Z"
          fill="url(#botGold1)"
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  topWaves: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  skylineWrap: {
    position: 'absolute',
    top: '22%',
    left: 0,
    right: 0,
    opacity: 0.92,
  },
  bottomWaves: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
});
