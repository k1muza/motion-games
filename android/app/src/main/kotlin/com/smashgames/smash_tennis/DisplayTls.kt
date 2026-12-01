package com.smashgames.smash_tennis

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.util.Base64
import org.bouncycastle.asn1.DERNull
import org.bouncycastle.asn1.pkcs.PKCSObjectIdentifiers
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.asn1.x509.*
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder
import org.bouncycastle.cert.jcajce.JcaX509ExtensionUtils
import org.bouncycastle.operator.ContentSigner
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.OutputStream
import java.math.BigInteger
import java.security.*
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.util.Date

/** Installation-specific CA: non-exportable Android Keystore signing key,
 * public certificate in noBackupFilesDir. Leaf keys are issued in memory.
 * Only the public CA certificate may be served to the TV. */
internal class DisplayTls(context: Context) {
    // v2: the CA carries Name Constraints. v1 CAs were unconstrained and are
    // discarded so they can never sign again.
    private val rootFile = AtomicFile(File(context.noBackupFilesDir, "motion-display-ca-v2.der"))
    private val alias = "motion-games-display-ca-v2"
    private val legacyRootFile = File(context.noBackupFilesDir, "motion-display-ca.der")
    private val legacyAlias = "motion-games-display-ca-v1"
    private val random = SecureRandom()
    private val day = 86_400_000L

    private fun parse(bytes: ByteArray): X509Certificate =
        CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream(bytes)) as X509Certificate
    private fun serial(): BigInteger = BigInteger(159, random).setBit(158)
    private fun pem(label: String, bytes: ByteArray): ByteArray {
        val body = Base64.encodeToString(bytes, Base64.NO_WRAP).chunked(64).joinToString("\n")
        return ("-----BEGIN $label-----\n$body\n-----END $label-----\n").toByteArray(Charsets.US_ASCII)
    }

    // Use Android's signing provider with the non-exportable Keystore key.
    // Do not globally replace Android's crypto providers.
    private fun signer(key: PrivateKey): ContentSigner {
        val signature = Signature.getInstance("SHA256withRSA")
        signature.initSign(key)
        val buffer = ByteArrayOutputStream()
        return object : ContentSigner {
            override fun getAlgorithmIdentifier() =
                AlgorithmIdentifier(PKCSObjectIdentifiers.sha256WithRSAEncryption, DERNull.INSTANCE)
            override fun getOutputStream(): OutputStream = buffer
            override fun getSignature(): ByteArray {
                signature.update(buffer.toByteArray())
                return signature.sign()
            }
        }
    }

    /** Limits what the CA can vouch for once the TV trusts it: the only
     * permitted DNS subtree is the reserved `.invalid` TLD (RFC 6761), so it
     * can never sign for a real hostname. Leaf certificates name IPs only.
     *
     * IP-address subtrees are deliberately omitted: BoringSSL's X509 verifier
     * rejects any chain whose critical name constraints contain them
     * ("unsupported name constraint type"), which would break secure TV on
     * browsers using it. See test/secure_display_test.dart. */
    private fun localOnlyConstraints(): NameConstraints =
        NameConstraints(arrayOf(GeneralSubtree(GeneralName(GeneralName.dNSName, "invalid"))), null)

    @Synchronized
    fun issue(addresses: List<String>): Map<String, Any> {
        val ips = addresses.distinct().filter { value ->
            val parts = value.split(".")
            val octets = parts.mapNotNull { it.toIntOrNull() }
            parts.size == 4 && octets.size == 4 && octets.all { it in 0..255 } &&
                (octets[0] == 10 || (octets[0] == 192 && octets[1] == 168) ||
                    (octets[0] == 172 && octets[1] in 16..31))
        }
        require(ips.isNotEmpty()) { "Connect to private Wi-Fi before enabling secure TV display." }
        val now = System.currentTimeMillis()
        val notBefore = Date(now - day)
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        if (store.containsAlias(legacyAlias)) store.deleteEntry(legacyAlias)
        legacyRootFile.delete()
        if (!store.containsAlias(alias)) {
            check(!rootFile.baseFile.exists()) { "Local CA key is missing. Remove the old TV CA and reset app data." }
            val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore")
            generator.initialize(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY)
                .setKeySize(2048)
                .setDigests(KeyProperties.DIGEST_SHA256)
                .setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PKCS1)
                .setCertificateSubject(javax.security.auth.x500.X500Principal("CN=Motion Games Local CA"))
                .setCertificateSerialNumber(serial())
                .setCertificateNotBefore(notBefore)
                .setCertificateNotAfter(Date(now + 5 * 365 * day))
                .build())
            generator.generateKeyPair()
        }
        val caKey = store.getKey(alias, null) as PrivateKey
        val caPublic = store.getCertificate(alias).publicKey
        val ext = JcaX509ExtensionUtils()
        val ca = if (rootFile.baseFile.exists()) {
            parse(rootFile.readFully()).also {
                // Compare encodings: the parsed key and the Keystore key come from
                // different providers, so PublicKey.equals is not reliable.
                check(it.publicKey.encoded.contentEquals(caPublic.encoded) && it.basicConstraints >= 0) {
                    "Local CA certificate does not match its key."
                }
                it.verify(caPublic)
            }
        } else {
            val name = X500Name("CN=Motion Games Local CA")
            val builder = JcaX509v3CertificateBuilder(name, serial(), notBefore, Date(now + 5 * 365 * day), name, caPublic)
            builder.addExtension(Extension.basicConstraints, true, BasicConstraints(0))
            builder.addExtension(Extension.keyUsage, true, KeyUsage(KeyUsage.keyCertSign or KeyUsage.cRLSign))
            builder.addExtension(Extension.subjectKeyIdentifier, false, ext.createSubjectKeyIdentifier(caPublic))
            builder.addExtension(Extension.nameConstraints, true, localOnlyConstraints())
            val cert = parse(builder.build(signer(caKey)).encoded)
            val stream = rootFile.startWrite()
            try { stream.write(cert.encoded); rootFile.finishWrite(stream) }
            catch (e: Exception) { rootFile.failWrite(stream); throw e }
            cert
        }
        ca.checkValidity(Date(now))
        val expires = minOf(now + 30 * day, ca.notAfter.time)
        require(expires > now + day) { "Local CA expires soon. Remove the old TV CA and reset app data." }
        val leafPair = KeyPairGenerator.getInstance("RSA").apply { initialize(2048, random) }.generateKeyPair()
        val issuer = X500Name.getInstance(ca.subjectX500Principal.encoded)
        val builder = JcaX509v3CertificateBuilder(issuer, serial(), notBefore, Date(expires), X500Name("CN=Motion Games TV"), leafPair.public)
        builder.addExtension(Extension.basicConstraints, true, BasicConstraints(false))
        builder.addExtension(Extension.keyUsage, true, KeyUsage(KeyUsage.digitalSignature or KeyUsage.keyEncipherment))
        builder.addExtension(Extension.extendedKeyUsage, false, ExtendedKeyUsage(KeyPurposeId.id_kp_serverAuth))
        builder.addExtension(Extension.subjectKeyIdentifier, false, ext.createSubjectKeyIdentifier(leafPair.public))
        builder.addExtension(Extension.authorityKeyIdentifier, false, ext.createAuthorityKeyIdentifier(ca))
        builder.addExtension(Extension.subjectAlternativeName, false,
            GeneralNames((ips + "127.0.0.1").map { GeneralName(GeneralName.iPAddress, it) }.toTypedArray()))
        val leaf = parse(builder.build(signer(caKey)).encoded)
        leaf.verify(caPublic)
        val fingerprint = MessageDigest.getInstance("SHA-256").digest(ca.encoded)
            .joinToString(":") { "%02X".format(it.toInt() and 0xff) }
        return mapOf(
            "chain" to (pem("CERTIFICATE", leaf.encoded) + pem("CERTIFICATE", ca.encoded)),
            "key" to pem("PRIVATE KEY", leafPair.private.encoded),
            "ca" to ca.encoded,
            "fingerprint" to fingerprint,
            "expiresAt" to expires
        )
    }
}
