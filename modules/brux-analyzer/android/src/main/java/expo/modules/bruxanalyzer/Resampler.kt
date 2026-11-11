package expo.modules.bruxanalyzer

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/** Streaming resampler to 16 kHz. Call process() per chunk, then finish() once. */
class Resampler(srcRate: Int, private val emit: (FloatArray, Int) -> Unit) {
    companion object {
        const val OUT_RATE = 16000
    }

    /** Number of 16 kHz samples produced so far. */
    var outputSamples = 0L
        private set

    private val passThrough = srcRate == OUT_RATE
    private val s1 = if (passThrough) null else Biquad(srcRate, 0.5411961)
    private val s2 = if (passThrough) null else Biquad(srcRate, 1.3065630)
    private val ratio = srcRate.toDouble() / OUT_RATE

    private var inIndex = 0L
    private var nextOut = 0L
    private var prev = 0.0

    private val outBuf = FloatArray(8192)
    private var outFill = 0

    fun process(samples: FloatArray, count: Int) {
        if (passThrough) {
            outputSamples += count
            emit(samples, count)
            return
        }
        val a = s1!!
        val b = s2!!
        for (i in 0 until count) {
            val x = b.process(a.process(samples[i].toDouble()))
            val k = inIndex
            while (true) {
                val p = nextOut * ratio
                if (p > k) break
                val y = if (k == 0L) x else prev + (x - prev) * (p - (k - 1))
                push(y.toFloat())
                nextOut++
            }
            prev = x
            inIndex++
        }
    }

    fun finish() {
        if (outFill > 0) {
            emit(outBuf, outFill)
            outFill = 0
        }
    }

    private fun push(v: Float) {
        outBuf[outFill++] = v
        outputSamples++
        if (outFill == outBuf.size) {
            emit(outBuf, outFill)
            outFill = 0
        }
    }

    /** RBJ low-pass biquad, cutoff 7000 Hz, Direct Form II Transposed. */
    private class Biquad(fs: Int, q: Double) {
        private val b0: Double
        private val b1: Double
        private val b2: Double
        private val a1: Double
        private val a2: Double
        private var z1 = 0.0
        private var z2 = 0.0

        init {
            val w = 2.0 * PI * 7000.0 / fs
            val c = cos(w)
            val alpha = sin(w) / (2.0 * q)
            val a0 = 1.0 + alpha
            b0 = ((1.0 - c) / 2.0) / a0
            b1 = (1.0 - c) / a0
            b2 = b0
            a1 = (-2.0 * c) / a0
            a2 = (1.0 - alpha) / a0
        }

        fun process(x: Double): Double {
            val y = b0 * x + z1
            z1 = b1 * x - a1 * y + z2
            z2 = b2 * x - a2 * y
            return y
        }
    }
}