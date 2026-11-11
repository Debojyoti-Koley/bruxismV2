package expo.modules.bruxanalyzer

import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

interface SampleSink {
    /** Called once, before the first samples, with the source sample rate. */
    fun onFormat(sampleRate: Int)
    /** Mono float samples in -1..1. The buffer is reused; copy or consume immediately. */
    fun onSamples(samples: FloatArray, count: Int)
}

object AudioDecoder {
    const val MIN_RATE = 16000
    const val ERR_TYPE = "Choose an MP3 or WAV file."
    const val ERR_RATE = "Sample rate must be at least 16 kHz."
    private const val ERR_WAV = "Could not read this WAV file."
    private const val ERR_MP3 = "Could not read this MP3 file."
    private const val ERR_FORMAT = "Unsupported WAV format."

    fun extensionOf(fileName: String): String = fileName.substringAfterLast('.', "").lowercase()

    fun isSupported(fileName: String): Boolean = extensionOf(fileName).let { it == "wav" || it == "mp3" }

    /** Progress is 0..1, or -1 if unknown. */
    fun decode(
        file: File,
        fileName: String,
        sink: SampleSink,
        isCancelled: () -> Boolean,
        onProgress: (Float) -> Unit
    ) {
        when (extensionOf(fileName)) {
            "wav" -> decodeWav(file, sink, isCancelled, onProgress)
            "mp3" -> decodeMp3(file, sink, isCancelled, onProgress)
            else -> throw AnalysisException(ERR_TYPE)
        }
    }

    // ---------------------------------------------------------------- WAV

    private fun u16(b: ByteArray, o: Int): Int =
        (b[o].toInt() and 0xFF) or ((b[o + 1].toInt() and 0xFF) shl 8)

    private fun u32(b: ByteArray, o: Int): Long =
        (u16(b, o).toLong()) or (u16(b, o + 2).toLong() shl 16)

    private fun decodeWav(file: File, sink: SampleSink, isCancelled: () -> Boolean, onProgress: (Float) -> Unit) {
        try {
            RandomAccessFile(file, "r").use { raf ->
                val fileLen = raf.length()
                if (fileLen < 12) throw AnalysisException(ERR_WAV)
                val head = ByteArray(12)
                raf.readFully(head)
                if (String(head, 0, 4, Charsets.US_ASCII) != "RIFF" ||
                    String(head, 8, 4, Charsets.US_ASCII) != "WAVE"
                ) throw AnalysisException(ERR_WAV)

                var format = -1
                var channels = 0
                var rate = 0
                var bits = 0
                var dataStart = -1L
                var dataSize = 0L

                val ch = ByteArray(8)
                var pos = 12L
                while (pos + 8 <= fileLen) {
                    raf.seek(pos)
                    raf.readFully(ch)
                    val id = String(ch, 0, 4, Charsets.US_ASCII)
                    val size = u32(ch, 4)
                    val body = pos + 8
                    if (id == "fmt ") {
                        if (size < 16 || body + size > fileLen) throw AnalysisException(ERR_WAV)
                        val f = ByteArray(minOf(size, 40L).toInt())
                        raf.readFully(f)
                        format = u16(f, 0)
                        channels = u16(f, 2)
                        rate = u32(f, 4).toInt()
                        bits = u16(f, 14)
                        if (format == 0xFFFE) {
                            if (f.size < 26) throw AnalysisException(ERR_WAV)
                            format = u16(f, 24) // first 2 bytes of the sub-format GUID
                        }
                    } else if (id == "data") {
                        dataStart = body
                        dataSize = if (size == 0L || size == 0xFFFFFFFFL || body + size > fileLen)
                            fileLen - body else size
                        break
                    }
                    pos = body + size + (size and 1L) // chunks are padded to even sizes
                }

                if (format < 0 || dataStart < 0 || channels < 1 || rate <= 0) throw AnalysisException(ERR_WAV)

                // mode: 0 = int16, 1 = int24, 2 = int32, 3 = float32
                val mode = when {
                    format == 1 && bits == 16 -> 0
                    format == 1 && bits == 24 -> 1
                    format == 1 && bits == 32 -> 2
                    format == 3 && bits == 32 -> 3
                    else -> throw AnalysisException(ERR_FORMAT)
                }
                if (rate < MIN_RATE) throw AnalysisException(ERR_RATE)

                val frameBytes = channels * (bits / 8)
                sink.onFormat(rate)

                raf.seek(dataStart)
                val framesPerBlock = maxOf(1, 65536 / frameBytes)
                val bytes = ByteArray(framesPerBlock * frameBytes)
                val bb = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
                val out = FloatArray(framesPerBlock)

                var remaining = dataSize
                while (remaining >= frameBytes) {
                    if (isCancelled()) throw JobCancelledException()
                    val toRead = (minOf(remaining, bytes.size.toLong()).toInt() / frameBytes) * frameBytes
                    raf.readFully(bytes, 0, toRead)
                    val frames = toRead / frameBytes
                    bb.clear()
                    for (i in 0 until frames) {
                        var sum = 0f
                        for (c in 0 until channels) {
                            sum += when (mode) {
                                0 -> bb.short / 32768f
                                1 -> {
                                    val b0 = bb.get().toInt() and 0xFF
                                    val b1 = bb.get().toInt() and 0xFF
                                    val b2 = bb.get().toInt() and 0xFF
                                    (((b0 or (b1 shl 8) or (b2 shl 16)) shl 8) shr 8) / 8388608f
                                }
                                2 -> bb.int / 2147483648f
                                else -> bb.float
                            }
                        }
                        out[i] = sum / channels
                    }
                    sink.onSamples(out, frames)
                    remaining -= toRead
                    onProgress((dataSize - remaining).toFloat() / dataSize)
                }
                onProgress(1f)
            }
        } catch (e: Exception) {
            if (e is AnalysisException || e is JobCancelledException) throw e
            throw AnalysisException(ERR_WAV)
        }
    }

    // ---------------------------------------------------------------- MP3

    private fun intOr(f: MediaFormat, key: String, default: Int): Int =
        if (f.containsKey(key)) f.getInteger(key) else default

    private fun decodeMp3(file: File, sink: SampleSink, isCancelled: () -> Boolean, onProgress: (Float) -> Unit) {
        val extractor = MediaExtractor()
        var codec: MediaCodec? = null
        try {
            extractor.setDataSource(file.absolutePath)
            var trackIndex = -1
            var inFormat: MediaFormat? = null
            for (i in 0 until extractor.trackCount) {
                val f = extractor.getTrackFormat(i)
                if (f.getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true) {
                    trackIndex = i
                    inFormat = f
                    break
                }
            }
            if (trackIndex < 0 || inFormat == null) throw AnalysisException(ERR_MP3)
            extractor.selectTrack(trackIndex)

            val mime = inFormat.getString(MediaFormat.KEY_MIME)!!
            val durationUs = if (inFormat.containsKey(MediaFormat.KEY_DURATION))
                inFormat.getLong(MediaFormat.KEY_DURATION) else 0L

            var rate = intOr(inFormat, MediaFormat.KEY_SAMPLE_RATE, 0)
            var channels = intOr(inFormat, MediaFormat.KEY_CHANNEL_COUNT, 1)
            var encoding = AudioFormat.ENCODING_PCM_16BIT
            if (rate in 1 until MIN_RATE) throw AnalysisException(ERR_RATE)

            val c = MediaCodec.createDecoderByType(mime)
            codec = c
            c.configure(inFormat, null, null, 0)
            c.start()

            val info = MediaCodec.BufferInfo()
            var inputDone = false
            var outputDone = false
            var lastSampleUs = 0L
            var announcedRate = 0
            var mono = FloatArray(8192)

            while (!outputDone) {
                if (isCancelled()) throw JobCancelledException()

                if (!inputDone) {
                    val idx = c.dequeueInputBuffer(10_000)
                    if (idx >= 0) {
                        val ib = c.getInputBuffer(idx)!!
                        val size = extractor.readSampleData(ib, 0)
                        if (size < 0) {
                            c.queueInputBuffer(idx, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                            inputDone = true
                        } else {
                            lastSampleUs = extractor.sampleTime
                            c.queueInputBuffer(idx, 0, size, lastSampleUs, 0)
                            extractor.advance()
                        }
                    }
                }

                val out = c.dequeueOutputBuffer(info, 10_000)
                if (out == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    val nf = c.outputFormat
                    rate = intOr(nf, MediaFormat.KEY_SAMPLE_RATE, rate)
                    channels = intOr(nf, MediaFormat.KEY_CHANNEL_COUNT, channels)
                    encoding = intOr(nf, MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
                } else if (out >= 0) {
                    if (info.size > 0) {
                        if (rate <= 0 || channels <= 0) throw AnalysisException(ERR_MP3)
                        if (announcedRate == 0) {
                            if (rate < MIN_RATE) throw AnalysisException(ERR_RATE)
                            sink.onFormat(rate)
                            announcedRate = rate
                        } else if (rate != announcedRate) {
                            throw AnalysisException(ERR_MP3)
                        }
                        val buf = c.getOutputBuffer(out)!!
                        buf.position(info.offset)
                        buf.limit(info.offset + info.size)
                        buf.order(ByteOrder.nativeOrder())
                        val frames: Int
                        if (encoding == AudioFormat.ENCODING_PCM_FLOAT) {
                            val fb = buf.asFloatBuffer()
                            frames = fb.remaining() / channels
                            if (mono.size < frames) mono = FloatArray(frames)
                            for (i in 0 until frames) {
                                var sum = 0f
                                for (k in 0 until channels) sum += fb.get()
                                mono[i] = sum / channels
                            }
                        } else {
                            val sb = buf.asShortBuffer()
                            frames = sb.remaining() / channels
                            if (mono.size < frames) mono = FloatArray(frames)
                            for (i in 0 until frames) {
                                var sum = 0f
                                for (k in 0 until channels) sum += sb.get() / 32768f
                                mono[i] = sum / channels
                            }
                        }
                        sink.onSamples(mono, frames)
                        onProgress(if (durationUs > 0) (lastSampleUs.toFloat() / durationUs).coerceIn(0f, 1f) else -1f)
                    }
                    c.releaseOutputBuffer(out, false)
                    if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outputDone = true
                }
            }
            onProgress(1f)
        } catch (e: Exception) {
            if (e is AnalysisException || e is JobCancelledException) throw e
            throw AnalysisException(ERR_MP3)
        } finally {
            try { codec?.stop() } catch (_: Exception) {}
            try { codec?.release() } catch (_: Exception) {}
            try { extractor.release() } catch (_: Exception) {}
        }
    }
}