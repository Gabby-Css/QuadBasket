package com.gabbycss.quadbasket

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.URL
import java.security.KeyStore
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.net.ssl.HttpsURLConnection

/** The two things the page cannot do itself for a broker account: call Exness, and keep its key safe. */
object Broker {
    private val pool = Executors.newFixedThreadPool(3)
    private val hosts = Regex("^[a-z0-9.-]+\\.(exness\\.com|exness-api\\.com)$")
    private val methods = setOf("GET", "POST", "PATCH", "DELETE")
    // Public token data for the research tools. Read only: GET, no key, nothing about the user is sent.
    private val publicHosts = setOf("api.geckoterminal.com", "api.dexscreener.com", "api.rugcheck.xyz", "lite-api.jup.ag")
    private const val LIMIT = 4_000_000
    private const val ALIAS = "quadbasket.broker"

    fun http(activity: MainActivity, message: JSONObject) {
        val answer = JSONObject().put("type", "http").put("id", message.optLong("id"))
        pool.execute {
            try {
                call(message, answer)
            } catch (e: Exception) {
                answer.put("error", e.javaClass.simpleName)
            }
            activity.runOnUiThread { activity.send(answer) }
        }
    }

    private fun call(message: JSONObject, answer: JSONObject) {
        val url = URL(message.optString("url"))
        val method = message.optString("method")
        require(
            url.protocol == "https" && url.userInfo == null && (url.port == -1 || url.port == 443) &&
                if (hosts.matches(url.host)) method in methods else url.host in publicHosts && method == "GET"
        )
        val connection = url.openConnection() as HttpsURLConnection
        try {
            connection.requestMethod = method
            // A redirect would carry the signed headers to another server.
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 15_000
            connection.readTimeout = 20_000
            connection.useCaches = false
            val headers = message.optJSONObject("headers") ?: JSONObject()
            for (name in headers.keys()) {
                if (name.startsWith("EXN-") || name == "Content-Type") connection.setRequestProperty(name, headers.optString(name))
            }
            if (message.has("body")) {
                connection.doOutput = true
                connection.outputStream.use { it.write(message.optString("body").toByteArray()) }
            }
            val status = connection.responseCode
            val stream = if (status < 400) connection.inputStream else connection.errorStream
            answer.put("status", status).put("body", stream?.use { read(it) } ?: "")
        } finally {
            connection.disconnect()
        }
    }

    private fun read(stream: InputStream): String {
        val out = ByteArrayOutputStream()
        val chunk = ByteArray(8192)
        while (out.size() < LIMIT) {
            val n = stream.read(chunk)
            if (n < 0) break
            out.write(chunk, 0, n)
        }
        return out.toString("UTF-8")
    }

    /** Encrypted with a key that never leaves the phone's key store. App data is not backed up. */
    fun secret(context: Context, message: JSONObject): JSONObject {
        val answer = JSONObject().put("type", "secret").put("id", message.optLong("id")).put("ok", false)
        val prefs = context.getSharedPreferences("broker", Context.MODE_PRIVATE)
        try {
            when (message.optString("op")) {
                "set" -> {
                    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                    cipher.init(Cipher.ENCRYPT_MODE, key())
                    val data = cipher.doFinal(message.getString("value").toByteArray())
                    prefs.edit().putString("v", encode(cipher.iv) + "." + encode(data)).apply()
                    answer.put("ok", true)
                }
                "get" -> {
                    val stored = prefs.getString("v", null) ?: return answer.put("ok", true) // nothing stored
                    val (iv, data) = stored.split('.').map { Base64.decode(it, Base64.NO_WRAP) }
                    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                    cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
                    answer.put("value", String(cipher.doFinal(data))).put("ok", true)
                }
                "clear" -> {
                    prefs.edit().remove("v").apply()
                    answer.put("ok", true)
                }
            }
        } catch (e: Exception) {
            answer.put("ok", false)
        }
        return answer
    }

    private fun encode(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP)

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build()
        )
        return generator.generateKey()
    }
}
