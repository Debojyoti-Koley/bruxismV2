package expo.modules.bruxanalyzer

import android.util.Log
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.log10

/** Growable float list (audio is never stored, only features). */
class FloatList(initial: Int = 1 shl 15) {
    var data = FloatArray(initial)
        private set
    var size = 0
        private set

    fun add(v: Float) {
        if (size == data.size) data = data.copyOf(size * 2)
        data[size++] = v
    }
}

/**
 * Streaming feature extraction on the 16 kHz mono stream.
 * H/M/L: per-frame band energies (dB), frame 640, hop 160.
 * E: click envelope (dB) per 80-sample block.
 * Only full frames and full blocks are produced.
 */
class FeatureExtractor {
    companion object {
        const val FRAME = 640
        const val HOP = 160
        const val NFFT = 1024
        const val BLOCK = 80
        private const val TAG = "BruxAnalyzer"

        // scipy sos rows: b0, b1, b2, a0, a1, a2
        private val S1 = doubleArrayOf(0.097631072938, -0.195262145876, 0.097631072938, 1.0, 0.459539791721, 0.509089683083)
        private val S2 = doubleArrayOf(1.0, 2.0, 1.0, 1.0, 1.31010337866, 0.654763481583)
    }

    val h = FloatList()
    val m = FloatList()
    val l = FloatList()
    val e = FloatList()

    val frameCount: Int get() = h.size
    val blockCount: Int get() = e.size

    private val fft = Fft(NFFT)
    private val window = DoubleArray(FRAME) { 0.5 - 0.5 * cos(2.0 * PI * it / (FRAME - 1)) }
    private val re = DoubleArray(NFFT)
    private val im = DoubleArray(NFFT)

    private val ring = FloatArray(FRAME)
    private var pos = 0
    private var filled = 0
    private var hopCounter = 0

    // envelope biquad state (Direct Form II Transposed)
    private var z11 = 0.0
    private var z12 = 0.0
    private var z21 = 0.0
    private var z22 = 0.0
    private var blockSum = 0.0
    private var blockLen = 0

    private var maxH = Float.NEGATIVE_INFINITY
    private var maxM = Float.NEGATIVE_INFINITY
    private var maxL = Float.NEGATIVE_INFINITY

    /** Feed 16 kHz mono samples. */
    fun push(buf: FloatArray, count: Int) {
        for (idx in 0 until count) {
            val x = buf[idx]

            ring[pos] = x
            pos++
            if (pos == FRAME) pos = 0
            if (filled < FRAME) filled++
            if (filled == FRAME) {
                if (hopCounter == 0) frame()
                hopCounter++
                if (hopCounter == HOP) hopCounter = 0
            }

            envelope(x.toDouble())
        }
    }

    private fun frame() {
        var idx = pos // oldest sample
        for (n in 0 until FRAME) {
            re[n] = ring[idx] * window[n]
            im[n] = 0.0
            idx++
            if (idx == FRAME) idx = 0
        }
        for (n in FRAME until NFFT) {
            re[n] = 0.0
            im[n] = 0.0
        }
        fft.transform(re, im)

        val hv = band(320, 383)
        val mv = band(64, 255)
        val lv = band(7, 63)
        h.add(hv)
        m.add(mv)
        l.add(lv)
        if (hv > maxH) maxH = hv
        if (mv > maxM) maxM = mv
        if (lv > maxL) maxL = lv
    }

    private fun band(from: Int, to: Int): Float {
        var sum = 0.0
        for (k in from..to) sum += re[k] * re[k] + im[k] * im[k]
        return (10.0 * log10(sum + 1e-12)).toFloat()
    }

    private fun envelope(x: Double) {
        var y = S1[0] * x + z11
        z11 = S1[1] * x - S1[4] * y + z12
        z12 = S1[2] * x - S1[5] * y
        val x2 = y
        y = S2[0] * x2 + z21
        z21 = S2[1] * x2 - S2[4] * y + z22
        z22 = S2[2] * x2 - S2[5] * y

        blockSum += y * y
        blockLen++
        if (blockLen == BLOCK) {
            e.add((10.0 * log10(blockSum / BLOCK + 1e-12)).toFloat())
            blockSum = 0.0
            blockLen = 0
        }
    }

    /** Temporary Phase 4 log line. */
    fun logSummary() {
        Log.i(TAG, "features: frames=$frameCount blocks=$blockCount maxH=$maxH maxM=$maxM maxL=$maxL")
    }
}