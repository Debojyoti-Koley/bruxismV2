package expo.modules.bruxanalyzer

import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.content.ContextCompat
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID

private const val TAG = "BruxAnalyzer"

class BruxAnalyzerModule : Module() {
  private var emitter: JobStore.Emitter? = null

  private fun requireContext(): Context =
    appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun send(name: String, body: Map<String, Any?>) {
    try {
      sendEvent(name, body)
    } catch (e: Exception) {
      Log.w(TAG, "sendEvent($name) failed", e)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("BruxAnalyzer")

    Events("onProgress", "onComplete")

    OnCreate {
      val e = object : JobStore.Emitter {
        override fun progress(event: Map<String, Any?>) = send("onProgress", event)
        override fun complete(result: Map<String, Any?>) = send("onComplete", result)
      }
      emitter = e
      JobStore.setEmitter(e)
    }

    OnDestroy {
      JobStore.clearEmitter(emitter)
      emitter = null
    }

    AsyncFunction("startJob") { uri: String, fileName: String ->
      val context = requireContext()
      val jobId = UUID.randomUUID().toString()
      if (!JobStore.tryBegin(jobId, fileName)) {
        throw CodedException("JOB_RUNNING", "An analysis is already running.", null)
      }
      try {
        val intent = Intent(context, JobService::class.java)
          .putExtra(JobService.EXTRA_JOB_ID, jobId)
          .putExtra(JobService.EXTRA_URI, uri)
          .putExtra(JobService.EXTRA_FILE_NAME, fileName)
        ContextCompat.startForegroundService(context, intent)
      } catch (e: Exception) {
        JobStore.abort(jobId)
        throw CodedException(
          "SERVICE_START_FAILED",
          e.message ?: "Could not start the analysis service.",
          e
        )
      }
      jobId
    }

    Function("getStatus") {
      JobStore.status()?.toMap()
    }

    AsyncFunction("getPendingResults") {
      JobStore.pendingResults(requireContext())
    }

    AsyncFunction("acknowledgeResult") { jobId: String ->
      JobStore.acknowledge(requireContext(), jobId)
    }
  }
}
