package expo.modules.bruxanalyzer

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import java.io.File
import java.io.FileOutputStream
import java.io.IOException

/** Human-readable failure; the message is shown to the user as-is. */
class AnalysisException(message: String) : Exception(message)

/** Thrown when the job is stopped (e.g. onTimeout). */
class JobCancelledException : Exception("Cancelled")

object Importer {
    /** Copies a content:// or file:// recording into filesDir/brux/import. Progress is 0..1, or -1 if size unknown. */
    fun copy(
        context: Context,
        uriString: String,
        fileName: String,
        jobId: String,
        isCancelled: () -> Boolean,
        onProgress: (Float) -> Unit
    ): File {
        val uri = Uri.parse(uriString)
        val ext = fileName.substringAfterLast('.', "").lowercase()
        val dir = File(context.filesDir, "brux/import").apply { mkdirs() }
        val dest = File(dir, if (ext.isEmpty()) jobId else "$jobId.$ext")
        val size = querySize(context, uri)

        if (size > 0 && context.filesDir.usableSpace < size) {
            throw AnalysisException("Not enough free space to import this recording.")
        }

        try {
            val input = context.contentResolver.openInputStream(uri)
                ?: throw AnalysisException("Could not open the selected file.")
            input.use { ins ->
                FileOutputStream(dest).use { out ->
                    val buf = ByteArray(64 * 1024)
                    var total = 0L
                    onProgress(if (size > 0) 0f else -1f)
                    while (true) {
                        if (isCancelled()) throw JobCancelledException()
                        val n = ins.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        total += n
                        onProgress(if (size > 0) (total.toFloat() / size).coerceAtMost(1f) else -1f)
                    }
                }
            }
            onProgress(1f)
            return dest
        } catch (e: Throwable) {
            dest.delete()
            throw when (e) {
                is IOException ->
                    if ((e.message ?: "").contains("ENOSPC") || (e.message ?: "").contains("No space"))
                        AnalysisException("Not enough free space to import this recording.")
                    else AnalysisException("Could not copy the recording.")
                is SecurityException -> AnalysisException("Could not open the selected file.")
                else -> e
            }
        }
    }

    private fun querySize(context: Context, uri: Uri): Long {
        return try {
            if (uri.scheme == "file") {
                File(uri.path ?: return -1L).length()
            } else {
                context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { c ->
                    if (c.moveToFirst() && !c.isNull(0)) c.getLong(0) else -1L
                } ?: -1L
            }
        } catch (e: Exception) {
            -1L
        }
    }
}