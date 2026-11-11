import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import type { ProgressEvent } from '../../modules/brux-analyzer';

type Props = { event: ProgressEvent };

const STAGE_LABEL: Partial<Record<ProgressEvent['stage'], string>> = {
  uploading: 'Uploading…',
  analyzing: 'Analyzing…',
};

export function ProgressCard({ event }: Props) {
  const indeterminate = event.progress < 0;
  const pct = indeterminate ? 0 : Math.round(Math.min(1, event.progress) * 100);
  const label = STAGE_LABEL[event.stage] ?? 'Working…';

  const [trackWidth, setTrackWidth] = useState(0);
  const slide = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!indeterminate) return undefined;
    slide.setValue(0);
    const loop = Animated.loop(
      Animated.timing(slide, {
        toValue: 1,
        duration: 1200,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [indeterminate, slide]);

  const segment = trackWidth * 0.4;
  const translateX = slide.interpolate({
    inputRange: [0, 1],
    outputRange: [-segment, trackWidth],
  });

  return (
    <View style={styles.card}>
      <Text style={styles.stage}>
        {indeterminate ? label : `${label} ${pct}%`}
      </Text>
      <View
        style={styles.track}
        onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
      >
        {indeterminate ? (
          <Animated.View
            style={[styles.fill, { width: segment, transform: [{ translateX }] }]}
          />
        ) : (
          <View style={[styles.fill, { width: `${pct}%` }]} />
        )}
      </View>
      <Text style={styles.file} numberOfLines={1}>
        {event.fileName}
      </Text>
      <Text style={styles.note}>
        You can leave the app. Analysis continues in the background.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
    borderRadius: 12,
    backgroundColor: '#f1f3f5',
    gap: 8,
  },
  stage: { fontSize: 18, fontWeight: '600' },
  track: {
    height: 8,
    borderRadius: 4,
    backgroundColor: '#d0d5db',
    overflow: 'hidden',
  },
  fill: { height: 8, borderRadius: 4, backgroundColor: '#2563eb' },
  file: { fontSize: 14, color: '#374151' },
  note: { fontSize: 12, color: '#6b7280' },
});
