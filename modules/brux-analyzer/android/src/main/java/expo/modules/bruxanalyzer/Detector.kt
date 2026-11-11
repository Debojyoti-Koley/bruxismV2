package expo.modules.bruxanalyzer

import android.util.Log
import java.util.Locale
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

data class DetectorResult(val count: Int, val episodes: Int, val possible: Int)

/** Noise floors, candidates, checks and episodes (spec Section 7.4 - 7.7). */
object Detector {
    private const val TAG = "BruxAnalyzer"

    private class Candidate(var start: Int, var end: Int)

    private class Scored(
        val start: Int,
        val dur: Double,
        val hp: Float,
        val mp: Float,
        val lp: Float,
        val clicks: Int,
        val verdict: String
    ) {
        val startSec: Double get() = start * 0.01
    }

    /**
     * h, m, l: one value per frame (first [frames] entries used).
     * e: one value per 5 ms block (first [blocks] entries used).
     */
    fun detect(
        h: FloatArray, m: FloatArray, l: FloatArray, frames: Int,
        e: FloatArray, blocks: Int
    ): DetectorResult {
        if (frames <= 0) return DetectorResult(0, 0, 0)

        val hr = rise(h, frames, 1000, 50)
        val mr = rise(m, frames, 1000, 50)
        val lr = rise(l, frames, 1000, 50)
        val er = rise(e, blocks, 2000, 100)

        // 7.5 candidates: hysteresis, then merge
        val raw = ArrayList<Candidate>()
        var active = false
        var s = 0
        for (i in 0 until frames) {
            if (!active) {
                if (hr[i] > 9f) {
                    active = true
                    s = i
                }
            } else if (hr[i] < 5f) {
                raw.add(Candidate(s, i))
                active = false
            }
        }
        if (active) raw.add(Candidate(s, frames))

        val merged = ArrayList<Candidate>()
        for (c in raw) {
            val prev = merged.lastOrNull()
            if (prev != null && (c.start - prev.end) * 0.01 < 0.3) {
                prev.end = c.end
            } else {
                merged.add(c)
            }
        }

        // 7.6 checks
        val bursts = ArrayList<Scored>()
        var possible = 0
        for (c in merged) {
            checkInterrupted()
            val dur = (c.end - c.start) * 0.01
            var hp = -Float.MAX_VALUE
            var mp = -Float.MAX_VALUE
            var lp = -Float.MAX_VALUE
            for (i in c.start until c.end) {
                if (hr[i] > hp) hp = hr[i]
                if (mr[i] > mp) mp = mr[i]
                if (lr[i] > lp) lp = lr[i]
            }
            val clicks = countClicks(er, blocks, c.start, c.end)

            var failed = 0
            if (!(mp >= 5f)) failed++
            if (!(lp < hp)) failed++
            if (clicks < 2) failed++
            if (!(dur >= 0.03 && dur <= 0.4)) failed++

            val verdict = when (failed) {
                0 -> "burst"
                1 -> "possible"
                else -> "rejected"
            }
            Log.i(
                TAG,
                String.format(
                    Locale.US,
                    "candidate start=%.2f dur=%.2f hp=%.1f mp=%.1f lp=%.1f clicks=%d verdict=%s",
                    c.start * 0.01, dur, hp, mp, lp, clicks, verdict
                )
            )
            val sc = Scored(c.start, dur, hp, mp, lp, clicks, verdict)
            if (verdict == "burst") bursts.add(sc)
            else if (verdict == "possible") possible++
        }

        // 7.7 episodes
        val episodes = ArrayList<ArrayList<Scored>>()
        for (b in bursts) {
            val cur = episodes.lastOrNull()
            val prev = cur?.lastOrNull()
            if (cur == null || prev == null ||
                b.startSec - (prev.startSec + prev.dur) > 3.0
            ) {
                episodes.add(arrayListOf(b))
            } else {
                cur.add(b)
            }
        }

        var count = 0
        var confirmed = 0
        for (ep in episodes) {
            if (ep.size >= 3) {
                val gaps = DoubleArray(ep.size - 1) { ep[it + 1].startSec - ep[it].startSec }
                gaps.sort()
                val mid = gaps.size / 2
                val median =
                    if (gaps.size % 2 == 1) gaps[mid] else (gaps[mid - 1] + gaps[mid]) / 2.0
                if (median >= 0.5 && median <= 2.0) {
                    confirmed++
                    count += ep.size
                    continue
                }
            }
            possible += ep.size
        }

        Log.i(
            TAG,
            "detector: candidates=${merged.size} bursts=${bursts.size} " +
                "count=$count episodes=$confirmed possible=$possible"
        )
        return DetectorResult(count, confirmed, possible)
    }

    private fun checkInterrupted() {
        if (Thread.currentThread().isInterrupted) throw InterruptedException()
    }

    /** Series minus its 20th-percentile floor (7.4). */
    private fun rise(a: FloatArray, n: Int, w: Int, stride: Int): FloatArray {
        val out = FloatArray(n)
        if (n == 0) return out
        val half = w / 2
        val evalCount = (n - 1) / stride + 1
        val floors = DoubleArray(evalCount)
        val tmp = FloatArray(w + 1)
        for (k in 0 until evalCount) {
            checkInterrupted()
            val i = k * stride
            val lo = max(0, i - half)
            val hi = min(n, i + half + 1)
            val len = hi - lo
            System.arraycopy(a, lo, tmp, 0, len)
            java.util.Arrays.sort(tmp, 0, len)
            val pos = 0.2 * (len - 1)
            val f = floor(pos).toInt()
            val frac = pos - f
            floors[k] =
                if (f + 1 < len) tmp[f] + frac * (tmp[f + 1] - tmp[f]).toDouble()
                else tmp[f].toDouble()
        }
        for (i in 0 until n) {
            val k = i / stride
            val fl = if (k >= evalCount - 1) {
                floors[evalCount - 1]
            } else {
                floors[k] + (floors[k + 1] - floors[k]) * (i - k * stride).toDouble() / stride
            }
            out[i] = (a[i] - fl).toFloat()
        }
        return out
    }

    /** Click peaks inside a candidate (7.6). */
    private fun countClicks(er: FloatArray, blocks: Int, s: Int, e: Int): Int {
        val a = s * 2
        val b = min(e * 2 + 1, blocks)
        val len = b - a
        if (len < 3) return 0
        var kept = 0
        var last = -1
        for (j in 1..len - 2) {
            val v = er[a + j]
            if (v >= 8f && v >= er[a + j - 1] && v >= er[a + j + 1]) {
                if (last < 0 || j - last >= 3) {
                    kept++
                    last = j
                } else if (v > er[a + last]) {
                    last = j
                }
            }
        }
        return kept
    }
}