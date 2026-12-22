package ai.localix.code.phone

import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject

/** Answers the call with what `work` gives, or with why it could not. */
internal fun Invoke.answer(work: () -> JSObject) {
  try {
    resolve(work())
  } catch (error: Exception) {
    reject(error.message ?: error.javaClass.simpleName)
  }
}
