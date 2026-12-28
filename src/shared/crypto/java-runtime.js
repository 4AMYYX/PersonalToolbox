// Java 8+ runtime included in generated examples. Bouncy Castle supplies
// SM2, SM3, SM4, Keccak, SHAKE and the extended SHA variants.
export const JAVA_RUNTIME = String.raw`
    static final java.nio.charset.Charset UTF8 = java.nio.charset.StandardCharsets.UTF_8;
    static final java.security.SecureRandom RANDOM = new java.security.SecureRandom();
    static final java.util.Base64.Encoder B64 = java.util.Base64.getEncoder();
    static final java.util.Base64.Decoder D64 = java.util.Base64.getDecoder();
    static { java.security.Security.addProvider(new org.bouncycastle.jce.provider.BouncyCastleProvider()); }

    static class Result {
        final String text;
        final byte[] bytes;
        final boolean preferBytes;
        Result(String text, byte[] bytes, boolean preferBytes) {
            this.text = text; this.bytes = bytes; this.preferBytes = preferBytes;
        }
    }
    static String env(String name) {
        String value = System.getenv(name);
        if (value == null) throw new IllegalArgumentException("Missing environment variable: " + name);
        return value;
    }
    static String value(String text) {
        if (text != null && text.matches("\\{[A-Za-z_][A-Za-z0-9_.-]{0,63}\\}"))
            return env(text.substring(1, text.length() - 1));
        return text == null ? "" : text;
    }
    static byte[] utf(String s) { return s.getBytes(UTF8); }
    static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder();
        for (byte b : bytes) out.append(String.format(java.util.Locale.ROOT, "%02x", b & 255));
        return out.toString();
    }
    static byte[] decode(String text, String format) {
        if ("utf8".equals(format)) return utf(text);
        if ("hex".equals(format)) {
            String s = text.replaceAll("\\s", "");
            if ((s.length() & 1) != 0 || !s.matches("[0-9a-fA-F]*")) throw new IllegalArgumentException("Invalid hex");
            byte[] out = new byte[s.length() / 2];
            for (int i = 0; i < out.length; i++) out[i] = (byte) Integer.parseInt(s.substring(i*2, i*2+2), 16);
            return out;
        }
        String s = text.replaceAll("\\s", "");
        if ("base64url".equals(format)) return java.util.Base64.getUrlDecoder().decode(s);
        if ("base64".equals(format)) return D64.decode(s);
        throw new IllegalArgumentException("Unknown format: " + format);
    }
    static String encode(byte[] bytes, String format, String letterCase, boolean padding) {
        if ("utf8".equals(format)) return new String(bytes, UTF8);
        if ("hex".equals(format)) {
            String s = hex(bytes); return "upper".equals(letterCase) ? s.toUpperCase(java.util.Locale.ROOT) : s;
        }
        String s = B64.encodeToString(bytes);
        if ("base64url".equals(format)) s = s.replace('+', '-').replace('/', '_');
        else if (!"base64".equals(format)) throw new IllegalArgumentException("Unknown format: " + format);
        return padding ? s : s.replaceAll("=+$", "");
    }
    static byte[] source(Result previous, String source) {
        if ("bytes".equals(source) || (source.isEmpty() && previous.preferBytes)) {
            if (previous.bytes == null) throw new IllegalArgumentException("Previous step has no byte result");
            return previous.bytes;
        }
        return utf(previous.text);
    }
    static org.bouncycastle.crypto.Digest digest(String name) {
        switch (name) {
            case "md5": return new org.bouncycastle.crypto.digests.MD5Digest();
            case "sha1": return new org.bouncycastle.crypto.digests.SHA1Digest();
            case "sha224": return new org.bouncycastle.crypto.digests.SHA224Digest();
            case "sha256": return new org.bouncycastle.crypto.digests.SHA256Digest();
            case "sha384": return new org.bouncycastle.crypto.digests.SHA384Digest();
            case "sha512": return new org.bouncycastle.crypto.digests.SHA512Digest();
            case "sha512-224": return new org.bouncycastle.crypto.digests.SHA512tDigest(224);
            case "sha512-256": return new org.bouncycastle.crypto.digests.SHA512tDigest(256);
            case "sm3": return new org.bouncycastle.crypto.digests.SM3Digest();
            default:
                if (name.startsWith("sha3-")) return new org.bouncycastle.crypto.digests.SHA3Digest(Integer.parseInt(name.substring(5)));
                if (name.startsWith("keccak")) return new org.bouncycastle.crypto.digests.KeccakDigest(Integer.parseInt(name.substring(6)));
                if (name.startsWith("shake")) return new org.bouncycastle.crypto.digests.SHAKEDigest(Integer.parseInt(name.substring(5)));
                throw new IllegalArgumentException("Unknown digest: " + name);
        }
    }
    static Result hash(String name, byte[] input, String format, String letterCase, int length, String slice) {
        org.bouncycastle.crypto.Digest d = digest(name);
        d.update(input, 0, input.length);
        byte[] bytes;
        if (d instanceof org.bouncycastle.crypto.digests.SHAKEDigest) {
            bytes = new byte[length];
            ((org.bouncycastle.crypto.digests.SHAKEDigest)d).doFinal(bytes, 0, length);
        } else { bytes = new byte[d.getDigestSize()]; d.doFinal(bytes, 0); }
        String text = encode(bytes, format, letterCase, true);
        if ("md5".equals(name) && length == 16) {
            int start = "first".equals(slice) ? 0 : "last".equals(slice) ? 16 : 8;
            text = encode(bytes, "hex", letterCase, true).substring(start, start + 16);
            bytes = decode(text, "hex");
        }
        return new Result(text, bytes, false);
    }
    static Result hmac(String name, byte[] input, String key, String keyFormat, String format, String letterCase) {
        byte[] k = decode(key, keyFormat);
        if (k.length == 0) throw new IllegalArgumentException("Empty HMAC key");
        org.bouncycastle.crypto.macs.HMac mac = new org.bouncycastle.crypto.macs.HMac(digest(name));
        mac.init(new org.bouncycastle.crypto.params.KeyParameter(k));
        mac.update(input, 0, input.length);
        byte[] out = new byte[mac.getMacSize()]; mac.doFinal(out, 0);
        return new Result(encode(out, format, letterCase, true), out, false);
    }
    static Result base64(byte[] input, boolean decrypt, String variant, boolean padding) {
        String format = "url".equals(variant) ? "base64url" : "base64";
        if (decrypt) {
            byte[] bytes = decode(new String(input, UTF8), format);
            return new Result(new String(bytes, UTF8), bytes, true);
        }
        String text = encode(input, format, "lower", padding);
        return new Result(text, utf(text), false);
    }
    static Result hexStep(byte[] input, boolean decrypt, String letterCase) {
        if (decrypt) {
            byte[] bytes = decode(new String(input, UTF8), "hex");
            return new Result(new String(bytes, UTF8), bytes, true);
        }
        String text = encode(input, "hex", letterCase, true);
        return new Result(text, utf(text), false);
    }
    static String urlEncode(String text, String variant) {
        String allowed = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.";
        allowed += "form".equals(variant) ? "*" : "!~*'()";
        if ("uri".equals(variant)) allowed += ";,/?:@&=+$#";
        StringBuilder out = new StringBuilder();
        for (byte b : utf(text)) {
            int n = b & 255;
            if (n < 128 && allowed.indexOf((char)n) >= 0) out.append((char)n);
            else if (n == 32 && "form".equals(variant)) out.append('+');
            else out.append(String.format(java.util.Locale.ROOT, "%%%02X", n));
        }
        return out.toString();
    }
    static String urlDecode(String text, String variant) throws Exception {
        if ("form".equals(variant)) text = text.replace('+', ' ');
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < text.length();) {
            if (text.charAt(i) != '%') { out.append(text.charAt(i++)); continue; }
            java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
            while (i < text.length() && text.charAt(i) == '%') {
                if (i + 2 >= text.length()) throw new IllegalArgumentException("Invalid URL escape");
                if (!text.substring(i+1, i+3).matches("[0-9a-fA-F]{2}")) throw new IllegalArgumentException("Invalid URL escape");
                int n = Integer.parseInt(text.substring(i+1, i+3), 16);
                if ("uri".equals(variant) && ";/?:@&=+$,#".indexOf((char)n) >= 0) {
                    if (bytes.size() > 0) break;
                    out.append(text, i, i+3); i += 3; continue;
                }
                bytes.write(n); i += 3;
            }
            if (bytes.size() > 0) out.append(UTF8.newDecoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
                .decode(java.nio.ByteBuffer.wrap(bytes.toByteArray())));
        }
        return out.toString();
    }
    static Result url(byte[] input, boolean decrypt, String variant) throws Exception {
        String text = new String(input, UTF8);
        String out = decrypt ? urlDecode(text, variant) : urlEncode(text, variant);
        return new Result(out, utf(out), false);
    }
    static String jdkHashName(String name) {
        switch (name) {
            case "md5": return "MD5"; case "sha1": return "SHA-1"; case "sha224": return "SHA-224";
            case "sha256": return "SHA-256"; case "sha384": return "SHA-384"; case "sha512": return "SHA-512";
            default: throw new IllegalArgumentException("Unknown hash");
        }
    }
    static Result jdkHash(String name, byte[] input, String format, String letterCase, int length, String slice) throws Exception {
        byte[] bytes = java.security.MessageDigest.getInstance(jdkHashName(name)).digest(input);
        String text = encode(bytes, format, letterCase, true);
        if ("md5".equals(name) && length == 16) {
            int start = "first".equals(slice) ? 0 : "last".equals(slice) ? 16 : 8;
            text = encode(bytes, "hex", letterCase, true).substring(start, start + 16);
            bytes = decode(text, "hex");
        }
        return new Result(text, bytes, false);
    }
    static Result jdkHmac(String name, byte[] input, String key, String keyFormat, String format, String letterCase) throws Exception {
        byte[] k = decode(key, keyFormat);
        if (k.length == 0) throw new IllegalArgumentException("Empty HMAC key");
        String algorithm = "Hmac" + jdkHashName(name).replace("-", "");
        javax.crypto.Mac mac = javax.crypto.Mac.getInstance(algorithm);
        mac.init(new javax.crypto.spec.SecretKeySpec(k, algorithm));
        byte[] bytes = mac.doFinal(input);
        return new Result(encode(bytes, format, letterCase, true), bytes, false);
    }
    static String jsonQuote(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                case '\b': b.append("\\b"); break;
                case '\f': b.append("\\f"); break;
                default: if (c < 32) b.append(String.format(java.util.Locale.ROOT, "\\u%04x", (int)c)); else b.append(c);
            }
        }
        return b.append('"').toString();
    }
    static String json(java.util.Map<String,String> map) {
        StringBuilder b = new StringBuilder("{"); boolean first = true;
        for (java.util.Map.Entry<String,String> e : map.entrySet()) {
            if (!first) b.append(','); first = false;
            b.append(jsonQuote(e.getKey())).append(':');
            b.append("version".equals(e.getKey()) ? e.getValue() : jsonQuote(e.getValue()));
        }
        return b.append('}').toString();
    }
    static java.util.Map<String,String> parseEnvelope(String json) {
        java.util.Map<String,String> out = new java.util.HashMap<>();
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\"([A-Za-z]+)\"\\s*:\\s*(\"(?:\\\\.|[^\"\\\\])*\"|[0-9]+)").matcher(json);
        while (m.find()) {
            String v = m.group(2);
            if (v.startsWith("\"")) {
                StringBuilder b = new StringBuilder();
                for (int i = 1; i < v.length()-1; i++) {
                    char c = v.charAt(i);
                    if (c == '\\') {
                        c = v.charAt(++i);
                        switch (c) {
                            case 'n': c = '\n'; break; case 'r': c = '\r'; break; case 't': c = '\t'; break;
                            case 'b': c = '\b'; break; case 'f': c = '\f'; break;
                            case 'u': c = (char)Integer.parseInt(v.substring(i+1, i+5), 16); i += 4; break;
                        }
                    }
                    b.append(c);
                }
                v = b.toString();
            }
            out.put(m.group(1), v);
        }
        return out;
    }
`;
