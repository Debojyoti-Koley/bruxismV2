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
import Svg, { Circle, G, Line, Polyline, Text as SvgText } from 'react-native-svg';

import { deleteResult, getAllResults, type SavedRow } from '../db';

type Props = { reloadKey: number };

const HEIGHT = 280;
const PAD_LEFT = 40;
const PAD_RIGHT = 16;
const PAD_TOP = 16;
const PAD_BOTTOM = 84; // room for vertical date labels
const MIN_STEP = 36; // min px per distinct date
const MAX_STEP = 80; // max px per distinct date (few dates)
const SPREAD = 8; // +/- px spread for several points on the same date
const TICK = 4;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseDate(d: string): { y: number; m: number; day: number } {
    const [y, m, day] = d.split('-').map(Number);
    return { y, m, day };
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

    const geometry = useMemo(() => {
        if (rows.length === 0 || layoutWidth <= 0) return null;

        // Distinct dates in order (rows are sorted by rec_date), evenly spaced.
        const dates = Array.from(new Set(rows.map((r) => r.rec_date)));
        const n = dates.length;
        const avail = Math.max(0, layoutWidth - PAD_LEFT - PAD_RIGHT);
        const step = Math.min(MAX_STEP, Math.max(MIN_STEP, avail / n));
        const width = PAD_LEFT + PAD_RIGHT + n * step;

        const maxCount = Math.max(...rows.map((r) => r.count));
        const yMax = Math.ceil(Math.max(5, maxCount) / 5) * 5;

        const plotLeft = PAD_LEFT;
        const plotRight = width - PAD_RIGHT;
        const plotTop = PAD_TOP;
        const plotBottom = HEIGHT - PAD_BOTTOM;

        const dateIndex = new Map<string, number>();
        dates.forEach((d, i) => dateIndex.set(d, i));
        const xOfIndex = (i: number) => plotLeft + step / 2 + i * step;
        const yOf = (c: number) => plotBottom - (c / yMax) * (plotBottom - plotTop);

        // Points: spread several results of the same date by +/- SPREAD px.
        const groupSize = new Map<string, number>();
        rows.forEach((r) => groupSize.set(r.rec_date, (groupSize.get(r.rec_date) ?? 0) + 1));
        const seenInGroup = new Map<string, number>();
        const points = rows.map((r) => {
            const n2 = groupSize.get(r.rec_date) ?? 1;
            const k = seenInGroup.get(r.rec_date) ?? 0;
            seenInGroup.set(r.rec_date, k + 1);
            const offset = n2 > 1 ? -SPREAD + k * ((2 * SPREAD) / (n2 - 1)) : 0;
            const x = xOfIndex(dateIndex.get(r.rec_date) ?? 0) + offset;
            return { row: r, x, y: yOf(r.count), hitR: 18 };
        });
        // Tap area: up to 18 px, but never larger than half the distance to a neighbour.
        points.forEach((p, i) => {
            let nn = Infinity;
            for (const j of [i - 1, i + 1]) {
                const q = points[j];
                if (q) nn = Math.min(nn, Math.hypot(p.x - q.x, p.y - q.y));
            }
            p.hitR = Math.min(18, Math.max(4, nn / 2));
        });

        // One label per distinct date; year on the first label and where the year changes.
        let prevYear: number | null = null;
        const xLabels = dates.map((d, i) => {
            const { y, m, day } = parseDate(d);
            const showYear = prevYear === null || y !== prevYear;
            prevYear = y;
            return {
                key: d,
                x: xOfIndex(i),
                text: `${day} ${MONTHS[m - 1]}${showYear ? ` ${y}` : ''}`,
            };
        });

        return { yMax, plotLeft, plotRight, plotBottom, points, yOf, xLabels, width };
    }, [rows, layoutWidth]);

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
    const scrolling = geometry ? geometry.width > layoutWidth : false;

    const svg = geometry ? (
        <Svg width={geometry.width} height={HEIGHT}>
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
                <Line
                    key={`tk${l.key}`}
                    x1={l.x}
                    x2={l.x}
                    y1={geometry.plotBottom}
                    y2={geometry.plotBottom + TICK}
                    stroke="#9ca3af"
                    strokeWidth={1}
                />
            ))}
            {geometry.xLabels.map((l) => {
                // Rotated -90 degrees: the text starts under the tick and reads bottom to top.
                const ax = l.x + 4;
                const ay = geometry.plotBottom + 10;
                return (
                    <G key={`xl${l.key}`} rotation={-90} origin={`${ax}, ${ay}`}>
                        <SvgText
                            x={ax}
                            y={ay}
                            fontSize={11}
                            fill="#6b7280"
                            textAnchor="end"
                        >
                            {l.text}
                        </SvgText>
                    </G>
                );
            })}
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
                    r={p.hitR}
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