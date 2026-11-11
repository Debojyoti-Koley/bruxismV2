  package expo.modules.bruxanalyzer

  import android.content.Context
  import android.os.SystemClock
  import android.util.Log
  import org.json.JSONObject
  import java.io.File
  import java.text.SimpleDateFormat
  import java.util.Date
  import java.util.Locale

  private const val TAG = "BruxAnalyzer"
  private const val PROGRESS_INTERVAL_MS = 250L

  data class JobStatus(
    val jobId: String,
    val stage: String,
    val progress: Double,
    val fileName: String
  ) {
    fun toMap(): Map<String, Any?> = mapOf(
      "jobId" to jobId,
      "stage" to stage,
      "progress" to progress,
      "fileName" to fileName
    )
  }

  data class JobResult(
    val jobId: String,
    val fileName: String,
    val status: String, // "done" | "error"
    val error: String?,
    val count: Int,
    val episodes: Int,
    val possible: Int,
    val durationSec: Double,
    val analyzedAt: String
  ) {
    fun toMap(): Map<String, Any?> {
      val m = mutableMapOf<String, Any?>(
        "jobId" to jobId,
        "fileName" to fileName,
        "status" to status,
        "count" to count,
        "episodes" to episodes,
        "possible" to possible,
        "durationSec" to durationSec,
        "analyzedAt" to analyzedAt
      )
      if (error != null) m["error"] = error
      return m
    }

    fun toJson(): JSONObject = JSONObject().apply {
      put("jobId", jobId)
      put("fileName", fileName)
      put("status", status)
      if (error != null) put("error", error)
      put("count", count)
      put("episodes", episodes)
      put("possible", possible)
      put("durationSec", durationSec)
      put("analyzedAt", analyzedAt)
    }

    companion object {
      fun fromJson(o: JSONObject) = JobResult(
        jobId = o.getString("jobId"),
        fileName = o.getString("fileName"),
        status = o.getString("status"),
        error = if (o.has("error")) o.getString("error") else null,
        count = o.getInt("count"),
        episodes = o.getInt("episodes"),
        possible = o.getInt("possible"),
        durationSec = o.getDouble("durationSec"),
        analyzedAt = o.getString("analyzedAt")
      )

      fun failure(jobId: String, fileName: String, message: String) =
        JobResult(jobId, fileName, "error", message, 0, 0, 0, 0.0, nowIso())

      fun nowIso(): String =
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.US).format(Date())
    }
  }

  object JobStore {
    interface Emitter {
      fun progress(event: Map<String, Any?>)
      fun complete(result: Map<String, Any?>)
    }

    private val lock = Any()
    private var current: JobStatus? = null
    private var emitter: Emitter? = null
    private var lastEmitMs = 0L
    private var lastEmitStage = ""

    fun setEmitter(e: Emitter?) = synchronized(lock) { emitter = e }

    fun clearEmitter(e: Emitter?) = synchronized(lock) {
      if (emitter === e) emitter = null
    }

    /** Returns false when a job is already running. */
    fun tryBegin(jobId: String, fileName: String): Boolean = synchronized(lock) {
      if (current != null) return false
      current = JobStatus(jobId, "uploading", 0.0, fileName)
      lastEmitMs = 0L
      lastEmitStage = ""
      true
    }

    fun abort(jobId: String) = synchronized(lock) {
      if (current?.jobId == jobId) current = null
    }

    fun status(): JobStatus? = synchronized(lock) { current }

    /** Updates state always; emits onProgress at most every 250 ms (and on stage change / 100%). */
    fun update(jobId: String, stage: String, progress: Double) {
      var toEmit: Map<String, Any?>? = null
      var target: Emitter? = null
      synchronized(lock) {
        val cur = current
        if (cur == null || cur.jobId != jobId) return
        val next = cur.copy(stage = stage, progress = progress)
        current = next
        val now = SystemClock.elapsedRealtime()
        if (stage != lastEmitStage || progress >= 1.0 || now - lastEmitMs >= PROGRESS_INTERVAL_MS) {
          lastEmitStage = stage
          lastEmitMs = now
          toEmit = next.toMap()
          target = emitter
        }
      }
      val map = toEmit
      val t = target
      if (map != null && t != null) {
        try {
          t.progress(map)
        } catch (e: Exception) {
          Log.w(TAG, "progress emit failed", e)
        }
      }
    }

    /** Stores the result, clears the running job, emits onComplete. Returns false if the job is no longer current. */
    fun complete(context: Context, result: JobResult): Boolean {
      var target: Emitter? = null
      synchronized(lock) {
        val cur = current
        if (cur == null || cur.jobId != result.jobId) return false
        try {
          writeResultFile(context, result)
        } catch (e: Exception) {
          Log.e(TAG, "Could not write result file", e)
        }
        current = null
        target = emitter
      }
      val t = target
      if (t != null) {
        try {
          t.complete(result.toMap())
        } catch (e: Exception) {
          Log.w(TAG, "complete emit failed", e)
        }
      }
      return true
    }

    fun failCurrent(context: Context, message: String) {
      val cur = status() ?: return
      complete(context, JobResult.failure(cur.jobId, cur.fileName, message))
    }

    fun pendingResults(context: Context): List<Map<String, Any?>> {
      val files = resultsDir(context).listFiles { f -> f.name.endsWith(".json") } ?: return emptyList()
      return files.sortedBy { it.lastModified() }.mapNotNull { f ->
        try {
          JobResult.fromJson(JSONObject(f.readText())).toMap()
        } catch (e: Exception) {
          Log.w(TAG, "Skipping unreadable result ${f.name}", e)
          null
        }
      }
    }

    fun acknowledge(context: Context, jobId: String) {
      val safe = jobId.filter { it.isLetterOrDigit() || it == '-' }
      if (safe.isEmpty()) return
      File(resultsDir(context), "$safe.json").delete()
    }

    private fun resultsDir(context: Context): File =
      File(context.filesDir, "brux/results").apply { mkdirs() }

    private fun writeResultFile(context: Context, r: JobResult) {
      val dir = resultsDir(context)
      val tmp = File(dir, "${r.jobId}.json.tmp")
      tmp.writeText(r.toJson().toString())
      if (!tmp.renameTo(File(dir, "${r.jobId}.json"))) {
        throw IllegalStateException("rename failed")
      }
    }
  }
