package com.gabbycss.quadbasket

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.util.Log
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException

/** Puts a file in cache/exports and opens the share sheet for it. */
object Exports {
    fun text(activity: Activity, name: String, mime: String, text: String) {
        try {
            val file = target(activity, name)
            file.writeText(text)
            share(activity, file, mime)
        } catch (e: IOException) {
            Log.w("QuadBasket", "Could not save the file", e)
        }
    }

    fun asset(activity: Activity, path: String, name: String, mime: String) {
        val clean = path.removePrefix("./")
        if (clean.isEmpty() || clean.startsWith("/") || clean.split("/").contains("..")) return
        try {
            val file = target(activity, name)
            activity.assets.open("web/$clean").use { input -> file.outputStream().use { input.copyTo(it) } }
            share(activity, file, mime)
        } catch (e: IOException) {
            Log.w("QuadBasket", "Could not copy the file", e)
        }
    }

    private fun target(activity: Activity, name: String): File {
        val folder = File(activity.cacheDir, "exports")
        folder.mkdirs()
        val safe = name.replace(Regex("[^A-Za-z0-9._ ()-]"), "_").trimStart('.', ' ').take(100)
        return File(folder, safe.ifEmpty { "file.txt" })
    }

    private fun share(activity: Activity, file: File, mime: String) {
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.files", file)
        val send = Intent(Intent.ACTION_SEND)
            .setType(if (mime.matches(Regex("[\\w.+-]+/[\\w.+-]+"))) mime else "application/octet-stream")
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        send.clipData = ClipData.newRawUri(file.name, uri)
        activity.runOnUiThread {
            runCatching { activity.startActivity(Intent.createChooser(send, file.name)) }
        }
    }
}
