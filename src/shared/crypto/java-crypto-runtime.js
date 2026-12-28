export const JAVA_CRYPTO_RUNTIME = String.raw`
    static Result symmetric(String kind, boolean decrypt, byte[] input, boolean raw,
            java.util.Map<String,String> p) throws Exception {
        String mode = p.get("mode"), format = p.get("format");
        byte[] key = decode(value(p.get("key")), p.get("keyFormat"));
        if (!("sm4".equals(kind) ? key.length == 16 : key.length == 16 || key.length == 24 || key.length == 32))
            throw new IllegalArgumentException("Invalid " + kind + " key length");
        byte[] iv = null, tag = null, payload = input;
        java.util.Map<String,String> envelope = null;
        if (decrypt && new String(input, UTF8).trim().startsWith("{")) {
            envelope = parseEnvelope(new String(input, UTF8));
            if (!"1".equals(envelope.get("version")) || !kind.equals(envelope.get("algorithm")))
                throw new IllegalArgumentException("Invalid cipher envelope");
            mode = envelope.get("mode"); format = envelope.get("encoding");
            payload = decode(envelope.get("ciphertext"), format);
            if (envelope.containsKey("iv")) iv = decode(envelope.get("iv"), "hex");
            if (envelope.containsKey("tag")) tag = decode(envelope.get("tag"), "hex");
        } else if (decrypt && !raw) payload = decode(new String(input, UTF8), format);
        int ivLength = "gcm".equals(mode) ? 12 : "ecb".equals(mode) ? 0 : 16;
        if (iv == null && ivLength > 0) {
            if (!decrypt && "true".equals(p.get("autoIv"))) { iv = new byte[ivLength]; RANDOM.nextBytes(iv); }
            else iv = decode(value(p.get("iv")), p.get("ivFormat"));
        }
        if (ivLength > 0 && (iv == null || iv.length != ivLength)) throw new IllegalArgumentException("Invalid IV length");
        String padding = envelope != null && envelope.containsKey("padding") ? envelope.get("padding") : p.get("padding");
        String pad = ("cbc".equals(mode) || "ecb".equals(mode)) && !"none".equals(padding) ? "PKCS7Padding" : "NoPadding";
        javax.crypto.Cipher cipher = javax.crypto.Cipher.getInstance(
            kind.toUpperCase(java.util.Locale.ROOT) + "/" + mode.toUpperCase(java.util.Locale.ROOT) + "/" + pad, "BC");
        javax.crypto.spec.SecretKeySpec secret = new javax.crypto.spec.SecretKeySpec(key, kind.toUpperCase(java.util.Locale.ROOT));
        int op = decrypt ? javax.crypto.Cipher.DECRYPT_MODE : javax.crypto.Cipher.ENCRYPT_MODE;
        if ("gcm".equals(mode)) {
            cipher.init(op, secret, new javax.crypto.spec.GCMParameterSpec(128, iv));
            String aad = envelope != null && envelope.containsKey("aad") ? envelope.get("aad") : value(p.get("aad"));
            if (!aad.isEmpty()) cipher.updateAAD(utf(aad));
            if (decrypt) {
                if (tag == null) tag = decode(value(p.get("tag")), "hex");
                if (tag.length != 16) throw new IllegalArgumentException("Invalid GCM tag");
                payload = join(payload, tag);
            }
        } else if (ivLength > 0) cipher.init(op, secret, new javax.crypto.spec.IvParameterSpec(iv));
        else cipher.init(op, secret);
        byte[] out = cipher.doFinal(payload);
        if (decrypt) return new Result(new String(out, UTF8), out, true);
        java.util.Map<String,String> pack = new java.util.LinkedHashMap<>();
        pack.put("version", "1"); pack.put("algorithm", kind); pack.put("mode", mode); pack.put("encoding", format);
        byte[] ciphertext = out;
        if ("gcm".equals(mode)) ciphertext = java.util.Arrays.copyOf(out, out.length - 16);
        pack.put("ciphertext", encode(ciphertext, format, "lower", true));
        if (ivLength > 0) pack.put("iv", hex(iv));
        if ("gcm".equals(mode)) {
            pack.put("tag", hex(java.util.Arrays.copyOfRange(out, out.length - 16, out.length)));
            String aad = value(p.get("aad")); if (!aad.isEmpty()) pack.put("aad", aad);
        }
        if (("cbc".equals(mode) || "ecb".equals(mode)) && "none".equals(padding)) pack.put("padding", "none");
        return new Result(json(pack), ciphertext, false);
    }
    static byte[] join(byte[] a, byte[] b) {
        byte[] out = java.util.Arrays.copyOf(a, a.length + b.length);
        System.arraycopy(b, 0, out, a.length, b.length); return out;
    }
    static java.security.Key rsaKey(String pem, boolean privateKey, String password) throws Exception {
        Object obj;
        try (org.bouncycastle.openssl.PEMParser parser = new org.bouncycastle.openssl.PEMParser(new java.io.StringReader(pem))) {
            obj = parser.readObject();
        }
        if (obj instanceof org.bouncycastle.openssl.PEMEncryptedKeyPair)
            obj = ((org.bouncycastle.openssl.PEMEncryptedKeyPair)obj).decryptKeyPair(
                new org.bouncycastle.openssl.jcajce.JcePEMDecryptorProviderBuilder().setProvider("BC").build(password.toCharArray()));
        if (obj instanceof org.bouncycastle.pkcs.PKCS8EncryptedPrivateKeyInfo)
            obj = ((org.bouncycastle.pkcs.PKCS8EncryptedPrivateKeyInfo)obj).decryptPrivateKeyInfo(
                new org.bouncycastle.openssl.jcajce.JceOpenSSLPKCS8DecryptorProviderBuilder().setProvider("BC").build(password.toCharArray()));
        org.bouncycastle.openssl.jcajce.JcaPEMKeyConverter converter =
            new org.bouncycastle.openssl.jcajce.JcaPEMKeyConverter().setProvider("BC");
        if (obj instanceof org.bouncycastle.openssl.PEMKeyPair) {
            java.security.KeyPair pair = converter.getKeyPair((org.bouncycastle.openssl.PEMKeyPair)obj);
            return privateKey ? pair.getPrivate() : pair.getPublic();
        }
        if (privateKey && obj instanceof org.bouncycastle.asn1.pkcs.PrivateKeyInfo)
            return converter.getPrivateKey((org.bouncycastle.asn1.pkcs.PrivateKeyInfo)obj);
        if (!privateKey && obj instanceof org.bouncycastle.asn1.x509.SubjectPublicKeyInfo)
            return converter.getPublicKey((org.bouncycastle.asn1.x509.SubjectPublicKeyInfo)obj);
        throw new IllegalArgumentException("Invalid RSA PEM key");
    }
    static String hashName(String hash) {
        switch (hash) {
            case "sha1": return "SHA-1"; case "sha224": return "SHA-224"; case "sha256": return "SHA-256";
            case "sha384": return "SHA-384"; case "sha512": return "SHA-512";
            default: throw new IllegalArgumentException("Invalid RSA hash");
        }
    }
    static Result rsa(String operation, byte[] input, boolean raw, java.util.Map<String,String> p) throws Exception {
        boolean decrypt = "decrypt".equals(operation), sign = "sign".equals(operation), verify = "verify".equals(operation);
        java.security.Key key = rsaKey(value(p.get("key")), decrypt || sign, value(p.get("password")));
        String format = p.get("format"), hash = hashName(p.get("hash"));
        boolean pkcs = "pkcs1".equals(p.get("padding"));
        if (sign || verify) {
            java.security.Signature sig;
            if (pkcs) sig = java.security.Signature.getInstance(hash.replace("-", "") + "withRSA", "BC");
            else {
                sig = java.security.Signature.getInstance("RSASSA-PSS", "BC");
                int size = java.security.MessageDigest.getInstance(hash, "BC").getDigestLength();
                sig.setParameter(new java.security.spec.PSSParameterSpec(hash, "MGF1",
                    new java.security.spec.MGF1ParameterSpec(hash), size, 1));
            }
            if (sign) {
                sig.initSign((java.security.PrivateKey)key); sig.update(input);
                return new Result(encode(sig.sign(), format, "lower", true), null, false);
            }
            sig.initVerify((java.security.PublicKey)key); sig.update(input);
            return new Result(String.valueOf(sig.verify(decode(value(p.get("signature")), format))), null, false);
        }
        javax.crypto.Cipher cipher = javax.crypto.Cipher.getInstance("RSA/ECB/" + (pkcs ? "PKCS1Padding" : "OAEPPadding"), "BC");
        int op = decrypt ? javax.crypto.Cipher.DECRYPT_MODE : javax.crypto.Cipher.ENCRYPT_MODE;
        if (pkcs) cipher.init(op, key);
        else cipher.init(op, key, new javax.crypto.spec.OAEPParameterSpec(hash, "MGF1",
            new java.security.spec.MGF1ParameterSpec(hash), javax.crypto.spec.PSource.PSpecified.DEFAULT));
        byte[] out = cipher.doFinal(decrypt && !raw ? decode(new String(input, UTF8), format) : input);
        return decrypt ? new Result(new String(out, UTF8), out, true) : new Result(encode(out, format, "lower", true), out, false);
    }
    static org.bouncycastle.crypto.params.ECDomainParameters sm2Domain() {
        org.bouncycastle.asn1.x9.X9ECParameters c = org.bouncycastle.asn1.gm.GMNamedCurves.getByName("sm2p256v1");
        return new org.bouncycastle.crypto.params.ECDomainParameters(c.getCurve(), c.getG(), c.getN(), c.getH());
    }
    static Result sm2(String operation, byte[] input, boolean raw, java.util.Map<String,String> p) throws Exception {
        boolean decrypt = "decrypt".equals(operation), sign = "sign".equals(operation), verify = "verify".equals(operation);
        String key = value(p.get("key")).replaceFirst("^(0x|0X)", "").trim(), format = p.get("format");
        org.bouncycastle.crypto.params.ECDomainParameters domain = sm2Domain();
        org.bouncycastle.crypto.CipherParameters kp = decrypt || sign
            ? new org.bouncycastle.crypto.params.ECPrivateKeyParameters(new java.math.BigInteger(key, 16), domain)
            : new org.bouncycastle.crypto.params.ECPublicKeyParameters(domain.getCurve().decodePoint(decode(key, "hex")), domain);
        if (sign || verify) {
            org.bouncycastle.crypto.signers.SM2Signer signer = new org.bouncycastle.crypto.signers.SM2Signer();
            org.bouncycastle.crypto.CipherParameters params = sign ? new org.bouncycastle.crypto.params.ParametersWithRandom(kp, RANDOM) : kp;
            signer.init(sign, new org.bouncycastle.crypto.params.ParametersWithID(params, utf(value(p.get("userId")))));
            signer.update(input, 0, input.length);
            return sign ? new Result(encode(signer.generateSignature(), format, "lower", true), null, false)
                : new Result(String.valueOf(signer.verifySignature(decode(value(p.get("signature")), format))), null, false);
        }
        org.bouncycastle.crypto.engines.SM2Engine engine = new org.bouncycastle.crypto.engines.SM2Engine(
            "c1c2c3".equals(p.get("order")) ? org.bouncycastle.crypto.engines.SM2Engine.Mode.C1C2C3
                : org.bouncycastle.crypto.engines.SM2Engine.Mode.C1C3C2);
        engine.init(!decrypt, decrypt ? kp : new org.bouncycastle.crypto.params.ParametersWithRandom(kp, RANDOM));
        byte[] data = decrypt && !raw ? decode(new String(input, UTF8), format) : input;
        if (decrypt && !"true".equals(p.get("prefix"))) data = join(new byte[] {4}, data);
        byte[] out = engine.processBlock(data, 0, data.length);
        if (decrypt) return new Result(new String(out, UTF8), out, true);
        if (!"true".equals(p.get("prefix"))) out = java.util.Arrays.copyOfRange(out, 1, out.length);
        return new Result(encode(out, format, "lower", true), out, false);
    }
`;
