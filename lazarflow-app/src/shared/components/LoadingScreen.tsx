import React, { useEffect } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { UserRound } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, LinearGradient as Stroke, Stop } from 'react-native-svg';
import Animated, {
  cancelAnimation, Easing, useAnimatedProps, useAnimatedStyle, useReducedMotion,
  useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import { Theme } from '../../styles/theme';

const Arc = Animated.createAnimatedComponent(Circle);
const radius = 64;
const length = 2 * Math.PI * radius;

function ProgressDial({ percent, matching }: { percent?: number; matching?: boolean }) {
  const spinning = percent == null;
  const reducedMotion = useReducedMotion();
  const rotation = useSharedValue(0);
  const fill = useSharedValue(percent ?? 28);

  useEffect(() => {
    rotation.value = spinning && !reducedMotion
      ? withRepeat(withTiming(360, { duration: 1450, easing: Easing.linear }), -1)
      : 0;
    return () => cancelAnimation(rotation);
  }, [spinning, reducedMotion, rotation]);

  useEffect(() => {
    fill.value = percent == null || reducedMotion || percent === 0
      ? percent ?? 28
      : withTiming(percent, { duration: 240, easing: Easing.out(Easing.cubic) });
  }, [percent, reducedMotion, fill]);

  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${rotation.value - 90}deg` }] }));
  // Move the two teammates together on the same clock as the ring.
  const left = useAnimatedStyle(() => ({
    transform: [{ translateX: -21 - 4 * (1 - Math.cos(rotation.value * Math.PI / 180)) }],
  }));
  const right = useAnimatedStyle(() => ({
    transform: [{ translateX: 21 + 4 * (1 - Math.cos(rotation.value * Math.PI / 180)) }],
  }));
  const arc = useAnimatedProps(() => ({
    strokeDashoffset: length * (1 - fill.value / 100),
    opacity: fill.value === 0 ? 0 : 1,
  }));

  return (
    <View style={s.dial} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Svg width={176} height={176} style={StyleSheet.absoluteFill}>
        <Circle cx={88} cy={88} r={80} fill="none" stroke="#B7CEED"
          strokeWidth={3} strokeDasharray={[1.5, 2 * Math.PI * 80 / 60 - 1.5]} />
        <Circle cx={88} cy={88} r={radius} fill="white" stroke="#DFEAFA" strokeWidth={7} />
      </Svg>
      <Animated.View style={[StyleSheet.absoluteFill, spin]}>
        <Svg width={176} height={176}>
          <Defs>
            <Stroke id="progress" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0" stopColor="#56C2FE" />
              <Stop offset="1" stopColor="#1658E6" />
            </Stroke>
          </Defs>
          <Arc cx={88} cy={88} r={radius} fill="none" stroke="url(#progress)"
            strokeWidth={7} strokeLinecap="round" strokeDasharray={[length, length]} animatedProps={arc} />
        </Svg>
      </Animated.View>
      {matching ? (
        <View style={s.team}>
          <Animated.View style={[s.teammate, left]}>
            <UserRound size={34} color="#509FF4" fill="#D9EDFF" />
          </Animated.View>
          <Animated.View style={[s.teammate, right]}>
            <UserRound size={34} color="#509FF4" fill="#D9EDFF" />
          </Animated.View>
          <UserRound size={48} color="#1658E6" fill="#B9DAFF" />
        </View>
      ) : (
        <Image source={require('../../../assets/logo.png')} style={spinning ? s.logo : s.smallLogo}
          resizeMode="contain" accessible={false} />
      )}
      {!spinning && (
        <Text style={s.percent} maxFontSizeMultiplier={1.15}>
          {percent}<Text style={s.unit}>%</Text>
        </Text>
      )}
    </View>
  );
}

interface LoadingScreenProps {
  title: string;
  matching?: boolean;
  hint?: string;
  percent?: number;
  children?: React.ReactNode;
}

export function LoadingScreen({ title, hint, percent, matching, children }: LoadingScreenProps) {
  const value = percent != null && Number.isFinite(percent) ? Math.max(0, Math.min(100, Math.floor(percent))) : undefined;
  return (
    <LinearGradient colors={['#FFFFFF', '#EFF6FF', '#FFFFFF']} style={s.screen}>
      <View style={s.body} accessible accessibilityRole="progressbar" accessibilityLabel={title}
        accessibilityHint={hint} accessibilityState={{ busy: true }}
        accessibilityValue={value == null ? undefined : { min: 0, max: 100, now: value }}>
        <ProgressDial matching={matching} percent={value} />
        <Text style={s.title}>{title}</Text>
        {hint && <Text style={s.hint}>{hint}</Text>}
      </View>
      {children}
    </LinearGradient>
  );
}

const s = StyleSheet.create({
  screen: { flexGrow: 1, flexShrink: 0, alignItems: 'center', justifyContent: 'center', paddingVertical: 32 },
  body: { width: '100%', alignItems: 'center', paddingHorizontal: 22 },
  dial: { width: 176, height: 176, alignItems: 'center', justifyContent: 'center' },
  team: { alignItems: 'center', justifyContent: 'center' },
  teammate: { position: 'absolute', bottom: 2 },
  logo: { width: 86, height: 86 },
  smallLogo: { width: 40, height: 40 },
  percent: { fontFamily: Theme.fonts.outfit.bold, fontSize: 35, lineHeight: 42, color: '#12294A',
    fontVariant: ['tabular-nums'], marginTop: -5 },
  unit: { fontSize: 20, color: Theme.colors.accentHover },
  title: { textAlign: 'center', fontFamily: Theme.fonts.outfit.bold, fontSize: 25, color: '#12294A', marginTop: 18 },
  hint: { maxWidth: 310, textAlign: 'center', fontFamily: Theme.fonts.inter.regular, fontSize: 14,
    lineHeight: 21, color: '#4D627D', marginTop: 8 },
});
