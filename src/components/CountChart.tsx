import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Alert,
    LayoutChangeEvent,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import Svg, { Circle, Line, Polyline, Text as SvgText } from 'react-native-svg';

import { deleteResult, getAllResults, type SavedRow } from '../db';

type Props = { reloadKey: number };

const HEIGHT = 240;
const PAD_LEFT = 40;
const PAD_RIGHT = 16;
const PAD_TOP = 16;
const PAD_BOTTOM = 32;
const DAY_MS = 86400000;
const MAX_FIT_POINTS = 12;
const PX_PER_POINT = 48;
const MAX_X_LABELS = 6;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dateToMs(d: string): number {
    const [y, m, day] = d.split('-').map(Number);
    return Date.UTC(y, m - 1, day);
}

function msToLabel(ms: number): string {
    const d = new Date(ms);
    return `${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]}`;
}

export function CountChart({ reloadKey }: Props) {
    const [rows, setRows] = useState<SavedRow[]>([]);
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [layoutWidth, setLayoutWidth] = useState(0);
    const [localKey, setLocalKey] = useState(0);
    const [loadError, setLoadError] = useState(false);

    useEffect(() => {
        let cancelled = false;
        getAllResults()
            .then((r) => {
                if (cancelled) return;
                setLoadError(false);
                setRows(r);
                setSelectedId((id) => (id !== null && r.some((x) => x.id === id) ? id : null));
            })
            .catch((e: unknown) => {
                console.warn('[chart] load failed', e);
                if (!cancelled) setLoadError(true);
            });
        return () => {
            cancelled = true;
        };
    }, [reloadKey, localKey]);

    const onLayout = useCallback((e: LayoutChangeEvent) => {
        setLayoutWidth(Math.floor(e.nativeEvent.layout.width));
    }, []);

    const confirmDelete = useCallback((row: SavedRow) => {
        Alert.alert(
            'Delete this point?',
            `${row.count} grinding events\n${row.file_name}\n${row.rec_date}`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: () => {
                        deleteResult(row.id)
                            .then(() => setLocalKey((k) => k + 1))
                            .catch((e: unknown) => {
                                console.warn('[chart] delete failed', e);
                                Alert.alert(
                                    'Could not delete',
                                    'The point was not deleted. Try again.'
                                );
                            });
                    },
                },
            ]
        );
    }, []);

    const scrolling = rows.length > MAX_FIT_POINTS;
    const width = scrolling ? rows.length * PX_PER_POINT : layoutWidth;

    const geometry = useMemo(() => {
        if (rows.length === 0 || width <= 0) return null;

        const times = rows.map((r) => dateToMs(r.rec_date));
        const t0 = times[0] - DAY_MS / 2;
        const t1 = times[times.length - 1] + DAY_MS / 2;
        const maxCount = Math.max(...rows.map((r) => r.count));
        const yMax = Math.ceil(Math.max(5, maxCount) / 5) * 5;

        const plotLeft = PAD_LEFT;
        const plotRight = width - PAD_RIGHT;
        const plotTop = PAD_TOP;
        const plotBottom = HEIGHT - PAD_BOTTOM;

        const xOf = (ms: number) => plotLeft + ((ms - t0) / (t1 - t0)) * (plotRight - plotLeft);
        const yOf = (c: number) => plotBottom - (c / yMax) * (plotBottom - plotTop);

        const points = rows.map((r, i) => ({ row: r, x: xOf(times[i]), y: yOf(r.count) }));

        const uniqueTimes = Array.from(new Set(times));
        let labelTimes = uniqueTimes;
        if (uniqueTimes.length > MAX_X_LABELS) {
            labelTimes = [];
            for (let k = 0; k < MAX_X_LABELS; k++) {
                const idx = Math.round((k * (uniqueTimes.length - 1)) / (MAX_X_LABELS - 1));
                labelTimes.push(uniqueTimes[idx]);
            }
        }

        return {
            yMax,
            plotLeft,
            plotRight,
            plotBottom,
            points,
            yOf,
            xLabels: labelTimes.map((t) => ({ x: xOf(t), text: msToLabel(t) })),
        };
    }, [rows, width]);

    const selected = rows.find((r) => r.id === selectedId) ?? null;

    if (loadError && rows.length === 0) {
        return (
            <View style={styles.empty}>
                <Text style={styles.errorText}>Could not load saved results.</Text>
                <Pressable
                    accessibilityRole="button"
                    style={styles.retry}
                    onPress={() => setLocalKey((k) => k + 1)}
                >
                    <Text style={styles.retryText}>Try again</Text>
                </Pressable>
            </View>
        );
    }

    if (rows.length === 0) {
        return (
            <View style={styles.empty}>
                <Text style={styles.emptyText}>
                    No saved results yet. Upload a recording to add the first point.
                </Text>
            </View>
        );
    }

    const yTicks = geometry ? [0, geometry.yMax / 2, geometry.yMax] : [];

    const svg = geometry ? (
        <Svg width={width} height={HEIGHT}>
            {yTicks.map((v) => {
                const y = geometry.yOf(v);
                return (
                    <Line
                        key={`g${v}`}
                        x1={geometry.plotLeft}
                        x2={geometry.plotRight}
                        y1={y}
                        y2={y}
                        stroke="#e5e7eb"
                        strokeWidth={1}
                    />
                );
            })}
            {yTicks.map((v) => (
                <SvgText
                    key={`yl${v}`}
                    x={geometry.plotLeft - 6}
                    y={geometry.yOf(v) + 4}
                    fontSize={11}
                    fill="#6b7280"
                    textAnchor="end"
                >
                    {String(v)}
                </SvgText>
            ))}
            {geometry.xLabels.map((l) => (
                <SvgText
                    key={`xl${l.x}`}
                    x={l.x}
                    y={geometry.plotBottom + 18}
                    fontSize={11}
                    fill="#6b7280"
                    textAnchor="middle"
                >
                    {l.text}
                </SvgText>
            ))}
            {geometry.points.length > 1 ? (
                <Polyline
                    points={geometry.points.map((p) => `${p.x},${p.y}`).join(' ')}
                    fill="none"
                    stroke="#2563eb"
                    strokeWidth={2}
                />
            ) : null}
            {geometry.points.map((p) => (
                <Circle
                    key={`c${p.row.id}`}
                    cx={p.x}
                    cy={p.y}
                    r={p.row.id === selectedId ? 9 : 6}
                    fill={p.row.id === selectedId ? '#1d4ed8' : '#2563eb'}
                    stroke="#ffffff"
                    strokeWidth={2}
                />
            ))}
            {geometry.points.map((p) => (
                <Circle
                    key={`h${p.row.id}`}
                    cx={p.x}
                    cy={p.y}
                    r={18}
                    fill="transparent"
                    onPress={() => setSelectedId(p.row.id)}
                    onLongPress={() => confirmDelete(p.row)}
                />
            ))}
        </Svg>
    ) : null;

    return (
        <View>
            <View onLayout={onLayout} style={styles.chartWrap}>
                {scrolling ? (
                    <ScrollView horizontal showsHorizontalScrollIndicator>
                        {svg}
                    </ScrollView>
                ) : (
                    svg
                )}
            </View>
            <Text style={styles.hint}>Tap a point for details. Long-press a point to delete it.</Text>
            {selected ? (
                <View style={styles.card}>
                    <Text style={styles.cardCount}>{selected.count} grinding events</Text>
                    <Text style={styles.cardLine}>
                        {selected.episodes} {selected.episodes === 1 ? 'episode' : 'episodes'}
                        {', '}
                        {selected.possible} possible
                    </Text>
                    <Text style={styles.cardLine}>{selected.file_name}</Text>
                    <Text style={styles.cardLine}>{selected.rec_date}</Text>
                </View>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    chartWrap: { height: HEIGHT, width: '100%' },
    empty: { paddingVertical: 24, gap: 12 },
    emptyText: { fontSize: 15, color: '#6b7280' },
    errorText: { fontSize: 15, color: '#b91c1c' },
    retry: {
        alignSelf: 'flex-start',
        paddingVertical: 8,
        paddingHorizontal: 14,
        borderRadius: 8,
        backgroundColor: '#e5e7eb',
    },
    retryText: { fontSize: 14, fontWeight: '600', color: '#111827' },
    hint: { marginTop: 8, fontSize: 12, color: '#9ca3af' },
    card: {
        marginTop: 12,
        padding: 14,
        borderRadius: 10,
        backgroundColor: '#eff6ff',
        gap: 4,
    },
    cardCount: { fontSize: 18, fontWeight: '700', color: '#1e3a8a' },
    cardLine: { fontSize: 14, color: '#374151' },
});