package com.gabbycss.quadbasket

import android.webkit.JavascriptInterface
import org.json.JSONException
import org.json.JSONObject

/** window.QBNative. Calls arrive on a background thread. */
class Bridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun post(json: String) {
        val message = try {
            JSONObject(json)
        } catch (e: JSONException) {
            return
        }
        when (message.optString("type")) {
            // Files are written here, off the main thread.
            "save" -> Exports.text(activity, message.optString("name"), message.optString("mime"), message.optString("text"))
            "copyAsset" -> Exports.asset(activity, message.optString("path"), message.optString("name"), message.optString("mime"))
            else -> activity.runOnUiThread { activity.handle(message) }
        }
    }
}
