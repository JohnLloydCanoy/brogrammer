const fs = require("fs");
const path = require("path");
const { withDangerousMod, withMainApplication } = require("@expo/config-plugins");

const KOTLIN_PACKAGE = "com.brogrammer.mobile.tls";
const KOTLIN_REL_PATH = path.join(
  "android",
  "app",
  "src",
  "main",
  "java",
  "com",
  "brogrammer",
  "mobile",
  "tls",
  "BrogrammerTlsPinning.kt",
);
const DEBUG_MANIFEST_REL_PATH = path.join(
  "android",
  "app",
  "src",
  "debug",
  "AndroidManifest.xml",
);

const KOTLIN_SOURCE = `package ${KOTLIN_PACKAGE}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.network.OkHttpClientFactory
import com.facebook.react.modules.network.OkHttpClientProvider
import com.facebook.react.modules.network.ReactCookieJarContainer
import com.facebook.react.uimanager.ViewManager
import okhttp3.OkHttpClient
import okhttp3.internal.tls.OkHostnameVerifier
import java.net.InetSocketAddress
import java.net.Socket
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.ConcurrentHashMap
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLEngine
import javax.net.ssl.SSLSocket
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509ExtendedTrustManager
import javax.net.ssl.X509TrustManager

object BrogrammerTlsPinRegistry {
    private val HEX_64_RE = Regex("^[0-9a-fA-F]{64}$")
    private val pins = ConcurrentHashMap<String, ByteArray>()

    private fun key(host: String, port: Int): String = "\${host.trim().trim('[', ']').lowercase()}:\$port"

    fun setPin(host: String, port: Int, fingerprintHex: String) {
        val cleanHost = host.trim().trim('[', ']').lowercase()
        val cleanFp = fingerprintHex.trim()
        require(cleanHost.isNotEmpty()) { "TLS pin host must be non-empty." }
        require(port in 1..65535) { "TLS pin port must be in 1..65535." }
        require(HEX_64_RE.matches(cleanFp)) { "TLS pin fingerprint must be 64 hex characters." }
        val bytes = ByteArray(32)
        for (i in 0 until 32) {
            bytes[i] = cleanFp.substring(i * 2, i * 2 + 2).toInt(16).toByte()
        }
        pins[key(cleanHost, port)] = bytes
    }

    fun getPin(host: String?, port: Int): ByteArray? {
        if (host.isNullOrBlank() || port !in 1..65535) return null
        return pins[key(host, port)]
    }

    fun clearPin(host: String, port: Int) {
        if (host.isNotBlank() && port in 1..65535) {
            pins.remove(key(host, port))
        }
    }

    fun clearAllPins() {
        pins.clear()
    }

    fun matchesLeafCert(cert: X509Certificate, expectedSha256: ByteArray): Boolean {
        val actual = MessageDigest.getInstance("SHA-256").digest(cert.encoded)
        return MessageDigest.isEqual(actual, expectedSha256)
    }
}

class BrogrammerOkHttpClientFactory : OkHttpClientFactory {
    private val systemTrustManager: X509TrustManager = run {
        val factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
        factory.init(null as KeyStore?)
        factory.trustManagers.filterIsInstance<X509TrustManager>().first()
    }

    private fun resolvePinForSocket(socket: Socket?): ByteArray? {
        val sslSocket = socket as? SSLSocket ?: return null
        val remote = sslSocket.remoteSocketAddress as? InetSocketAddress
        val host = remote?.address?.hostAddress ?: remote?.hostString ?: sslSocket.inetAddress?.hostAddress
        val port = remote?.port ?: sslSocket.port
        return BrogrammerTlsPinRegistry.getPin(host, port)
    }

    private fun resolvePinForEngine(engine: SSLEngine?): ByteArray? {
        if (engine == null) return null
        return BrogrammerTlsPinRegistry.getPin(engine.peerHost, engine.peerPort)
    }

    private fun verifyPinned(chain: Array<out X509Certificate>?, expected: ByteArray) {
        if (chain.isNullOrEmpty()) {
            throw CertificateException("Empty server certificate chain for pinned Brogrammer host.")
        }
        val leaf = chain[0]
        if (!BrogrammerTlsPinRegistry.matchesLeafCert(leaf, expected)) {
            throw CertificateException("Server TLS certificate fingerprint does not match pinned host.")
        }
    }

    private val trustManager = object : X509ExtendedTrustManager() {
        override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {
            systemTrustManager.checkClientTrusted(chain, authType)
        }

        override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?, socket: Socket?) {
            systemTrustManager.checkClientTrusted(chain, authType)
        }

        override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?, engine: SSLEngine?) {
            systemTrustManager.checkClientTrusted(chain, authType)
        }

        override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
            systemTrustManager.checkServerTrusted(chain, authType)
        }

        override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?, socket: Socket?) {
            val expected = resolvePinForSocket(socket)
            if (expected != null) {
                verifyPinned(chain, expected)
            } else {
                systemTrustManager.checkServerTrusted(chain, authType)
            }
        }

        override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?, engine: SSLEngine?) {
            val expected = resolvePinForEngine(engine)
            if (expected != null) {
                verifyPinned(chain, expected)
            } else {
                systemTrustManager.checkServerTrusted(chain, authType)
            }
        }

        override fun getAcceptedIssuers(): Array<X509Certificate> = systemTrustManager.acceptedIssuers
    }

    private val hostnameVerifier = HostnameVerifier { hostname, session ->
        val expected = BrogrammerTlsPinRegistry.getPin(hostname, session.peerPort)
        if (expected != null) {
            val leaf = session.peerCertificates.firstOrNull() as? X509Certificate ?: return@HostnameVerifier false
            BrogrammerTlsPinRegistry.matchesLeafCert(leaf, expected)
        } else {
            OkHostnameVerifier.verify(hostname, session)
        }
    }

    override fun createNewNetworkModuleClient(): OkHttpClient {
        val sslContext = SSLContext.getInstance("TLS")
        sslContext.init(null, arrayOf(trustManager), SecureRandom())
        return OkHttpClientProvider.createClientBuilder()
            .sslSocketFactory(sslContext.socketFactory, trustManager)
            .hostnameVerifier(hostnameVerifier)
            .cookieJar(ReactCookieJarContainer())
            .build()
    }
}

class BrogrammerTlsPinningModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "BrogrammerTlsPinning"

    @ReactMethod
    fun setPin(host: String, port: Int, fingerprintHex: String) {
        BrogrammerTlsPinRegistry.setPin(host, port, fingerprintHex)
    }

    @ReactMethod
    fun clearPin(host: String, port: Int) {
        BrogrammerTlsPinRegistry.clearPin(host, port)
    }

    @ReactMethod
    fun clearAllPins() {
        BrogrammerTlsPinRegistry.clearAllPins()
    }
}

class BrogrammerTlsPinningPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
        listOf(BrogrammerTlsPinningModule(reactContext))

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
        emptyList()
}
`;

const DEBUG_MANIFEST_XML = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
    <application
        android:usesCleartextTraffic="true"
        tools:replace="android:usesCleartextTraffic" />
</manifest>
`;

function injectMainApplication(contents) {
  let out = contents;
  const imports = [
    "import com.facebook.react.modules.network.OkHttpClientProvider",
    `import ${KOTLIN_PACKAGE}.BrogrammerOkHttpClientFactory`,
    `import ${KOTLIN_PACKAGE}.BrogrammerTlsPinningPackage`,
  ];
  for (const imp of imports) {
    if (!out.includes(imp)) {
      out = out.replace(/^(package [^\n]+\n)/m, `$1\n${imp}`);
    }
  }

  if (!out.includes("add(BrogrammerTlsPinningPackage())")) {
    out = out.replace(
      /(PackageList\(this\)\.packages\.apply\s*\{)/,
      "$1\n          add(BrogrammerTlsPinningPackage())",
    );
  }

  if (!out.includes("OkHttpClientProvider.setOkHttpClientFactory(BrogrammerOkHttpClientFactory())")) {
    out = out.replace(
      /(override fun onCreate\(\)\s*\{\s*\n\s*super\.onCreate\(\))/,
      "$1\n    OkHttpClientProvider.setOkHttpClientFactory(BrogrammerOkHttpClientFactory())",
    );
  }

  return out;
}

function withBrogrammerTlsPinning(config) {
  config = withDangerousMod(config, [
    "android",
    (modConfig) => {
      const root = modConfig.modRequest.projectRoot;
      const ktPath = path.join(root, KOTLIN_REL_PATH);
      fs.mkdirSync(path.dirname(ktPath), { recursive: true });
      fs.writeFileSync(ktPath, KOTLIN_SOURCE, "utf8");

      const debugManifestPath = path.join(root, DEBUG_MANIFEST_REL_PATH);
      fs.mkdirSync(path.dirname(debugManifestPath), { recursive: true });
      fs.writeFileSync(debugManifestPath, DEBUG_MANIFEST_XML, "utf8");
      return modConfig;
    },
  ]);

  config = withMainApplication(config, (modConfig) => {
    if (modConfig.modResults.language === "kt") {
      modConfig.modResults.contents = injectMainApplication(modConfig.modResults.contents);
    }
    return modConfig;
  });

  return config;
}

module.exports = withBrogrammerTlsPinning;
module.exports.injectMainApplication = injectMainApplication;
