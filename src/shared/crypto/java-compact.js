import { algorithmById, defaultParameters } from './catalog.js';
import { variableReference } from '../environment.js';
import { JAVA_RUNTIME } from './java-runtime.js';
import { JAVA_CRYPTO_RUNTIME } from './java-crypto-runtime.js';

const JDK = new Map([['md5','MD5'], ['sha1','SHA-1'], ['sha224','SHA-224'],
  ['sha256','SHA-256'], ['sha384','SHA-384'], ['sha512','SHA-512']]);

function literal(value) {
  const chars = Array.from(String(value ?? ''));
  const quote = s => JSON.stringify(s).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  if (chars.length <= 4000) return quote(chars.join(''));
  let out = 'new StringBuilder()';
  for (let i = 0; i < chars.length; i += 4000) out += '.append(' + quote(chars.slice(i, i + 4000).join('')) + ')';
  return out + '.toString()';
}

const HELPERS = {
  hex: `    private static String hex(byte[] bytes) {
        char[] digits = "0123456789abcdef".toCharArray();
        StringBuilder out = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) out.append(digits[(b >>> 4) & 15]).append(digits[b & 15]);
        return out.toString();
    }
`,
  unhex: String.raw`    private static byte[] unhex(String text) {
        String s = text.replaceAll("\\s", "");
        if ((s.length() & 1) != 0 || !s.matches("[0-9a-fA-F]*")) throw new IllegalArgumentException("Invalid hex");
        byte[] out = new byte[s.length() / 2];
        for (int i = 0; i < out.length; i++) out[i] = (byte) Integer.parseInt(s.substring(i*2, i*2+2), 16);
        return out;
    }
`,
  env: `    private static String env(String name) {
        String value = System.getenv(name);
        if (value == null) throw new IllegalArgumentException("Missing environment variable: " + name);
        return value;
    }
`,
  decodeData: String.raw`    private static byte[] decodeData(String text, String format) {
        if ("hex".equals(format)) return unhex(text);
        String clean = text.replaceAll("\\s", "");
        return "base64url".equals(format) ? java.util.Base64.getUrlDecoder().decode(clean)
            : java.util.Base64.getDecoder().decode(clean);
    }
`
};

// Advanced operations use the selected runtime methods only.
const ADVANCED_DEPS = {
  json: ['jsonQuote'], jsonQuote: [], parseEnvelope: [], rsaKey: [], sm2Domain: [], join: []
};
const runtime = new Map();
for (const part of (JAVA_RUNTIME + JAVA_CRYPTO_RUNTIME).split(/(?=^    static )/m)) {
  const first = part.split('\n')[0];
  const name = /\b([A-Za-z]\w*)\s*\(/.exec(first)?.[1];
  if (name && Object.hasOwn(ADVANCED_DEPS, name)) runtime.set(name, part);
}

export function generateCompactJava({ input = '', inputFormat = 'utf8', steps = [] }, { includeSecrets = false } = {}) {
  if (!steps.length) return '';
  const imports = new Set(['static java.nio.charset.StandardCharsets.UTF_8']);
  const helpers = new Set(), advanced = new Set(), lines = [];
  let bc = false;
  const use = name => { helpers.add(name); return name; };
  const imp = name => { imports.add(name); return name.split('.').at(-1); };
  const env = name => use('env') + '(' + literal(name) + ')';
  const value = (v, secret, index, key) => {
    const s = String(v ?? ''), ref = variableReference(s);
    if (ref) return env(ref);
    if (secret && s && !includeSecrets) return env('STEP_' + index + '_' + key.toUpperCase());
    return literal(s);
  };
  const decode = (text, format) => {
    if (format === 'utf8') return text + '.getBytes(UTF_8)';
    if (format === 'hex') return use('unhex') + '(' + text + ')';
    const b = imp('java.util.Base64');
    return b + (format === 'base64url' ? '.getUrlDecoder()' : '.getDecoder()') + '.decode((' + text + ').replaceAll("\\\\s", ""))';
  };
  const encode = (bytes, format, upper = false, padding = true) => {
    if (format === 'hex') return use('hex') + '(' + bytes + ')' + (upper ? '.toUpperCase(java.util.Locale.ROOT)' : '');
    const b = imp('java.util.Base64');
    return b + (format === 'base64url' ? '.getUrlEncoder()' : '.getEncoder()') +
      (padding ? '' : '.withoutPadding()') + '.encodeToString(' + bytes + ')';
  };
  const addAdvanced = name => {
    if (advanced.has(name)) return;
    advanced.add(name);
    for (const dep of ADVANCED_DEPS[name] || []) addAdvanced(dep);
  };
  const digestName = id => {
    if (id.startsWith('sha3-')) return 'SHA3-' + id.slice(5);
    if (id.startsWith('sha512-')) return 'SHA-512/' + id.slice(7);
    if (id.startsWith('keccak')) return 'KECCAK-' + id.slice(6);
    if (id === 'sm3') return 'SM3';
    return JDK.get(id);
  };
  const digestConstructor = id => {
    if (id.startsWith('sha3-')) return 'new org.bouncycastle.crypto.digests.SHA3Digest(' + id.slice(5) + ')';
    if (id.startsWith('sha512-')) return 'new org.bouncycastle.crypto.digests.SHA512tDigest(' + id.slice(7) + ')';
    if (id.startsWith('keccak')) return 'new org.bouncycastle.crypto.digests.KeccakDigest(' + id.slice(6) + ')';
    if (id === 'sm3') return 'new org.bouncycastle.crypto.digests.SM3Digest()';
    throw new Error('不支持的摘要算法');
  };
  lines.push('        String input = ' + value(input, false) + ';');
  lines.push('        byte[] inputBytes = ' + decode('input', inputFormat) + ';');
  let preferBytes = false;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i], a = algorithmById(step.algorithm);
    if (!a) throw new Error('未知算法');
    const p = { ...defaultParameters(a.id), ...step.parameters }, n = i + 1;
    const raw = i ? step.source === 'bytes' || (!step.source && preferBytes) : inputFormat !== 'utf8';
    const data = i ? (raw ? 'bytes' + i : 'result' + i + '.getBytes(UTF_8)') : 'inputBytes';
    const bytes = 'bytes' + n, result = 'result' + n;
    lines.push('', '        // ' + n + '. ' + a.name);
    if (a.kind === 'digest') {
      if (a.id.startsWith('shake')) {
        bc = true;
        const size = Number(p.length);
        if (!Number.isInteger(size) || size < 1 || size > 65536) throw new Error('SHAKE 输出长度无效');
        lines.push('        org.bouncycastle.crypto.digests.SHAKEDigest shake' + n + ' = new org.bouncycastle.crypto.digests.SHAKEDigest(' + a.id.slice(5) + ');',
          '        shake' + n + '.update(' + data + ', 0, ' + data + '.length);',
          '        byte[] ' + bytes + ' = new byte[' + size + '];',
          '        shake' + n + '.doFinal(' + bytes + ', 0, ' + bytes + '.length);');
      } else {
        const md = imp('java.security.MessageDigest');
        if (!JDK.has(a.id)) bc = true;
        lines.push('        byte[] ' + bytes + ' = ' + md + '.getInstance(' + literal(digestName(a.id)) +
          (JDK.has(a.id) ? '' : ', "BC"') + ').digest(' + data + ');');
      }
      if (a.id === 'md5' && Number(p.length) === 16) {
        const start = p.slice === 'first' ? 0 : p.slice === 'last' ? 8 : 4;
        lines.push('        ' + bytes + ' = java.util.Arrays.copyOfRange(' + bytes + ', ' + start + ', ' + (start + 8) + ');');
      }
      lines.push('        String ' + result + ' = ' + encode(bytes, p.format, p.letterCase === 'upper') + ';');
      preferBytes = false;
    } else if (a.kind === 'hmac') {
      const key = decode(value(p.key, true, n, 'key'), p.keyFormat);
      if (JDK.has(a.hash)) {
        const mac = imp('javax.crypto.Mac'), spec = imp('javax.crypto.spec.SecretKeySpec');
        const name = 'Hmac' + JDK.get(a.hash).replaceAll('-', '');
        lines.push('        ' + mac + ' mac' + n + ' = ' + mac + '.getInstance(' + literal(name) + ');',
          '        mac' + n + '.init(new ' + spec + '(' + key + ', ' + literal(name) + '));',
          '        byte[] ' + bytes + ' = mac' + n + '.doFinal(' + data + ');');
      } else {
        bc = true;
        lines.push('        org.bouncycastle.crypto.macs.HMac mac' + n + ' = new org.bouncycastle.crypto.macs.HMac(' + digestConstructor(a.hash) + ');',
          '        mac' + n + '.init(new org.bouncycastle.crypto.params.KeyParameter(' + key + '));',
          '        mac' + n + '.update(' + data + ', 0, ' + data + '.length);',
          '        byte[] ' + bytes + ' = new byte[mac' + n + '.getMacSize()];',
          '        mac' + n + '.doFinal(' + bytes + ', 0);');
      }
      lines.push('        String ' + result + ' = ' + encode(bytes, p.format, p.letterCase === 'upper') + ';');
      preferBytes = false;
    } else if (a.kind === 'base64' || a.kind === 'hex' || a.kind === 'url') {
      const decrypt = a.page === 'decrypt';
      if (a.kind === 'url') {
        const text = 'new String(' + data + ', UTF_8)';
        let expr;
        if (decrypt) {
          const dec = imp('java.net.URLDecoder');
          let s = text;
          if (p.variant !== 'form') s = '(' + s + ').replace("+", "%2B")';
          if (p.variant === 'uri') s = '(' + s + ').replaceAll("(?i)%((?:3B|2F|3F|3A|40|26|3D|2B|24|2C|23))", "%25$1")';
          expr = dec + '.decode(' + s + ', "UTF-8")';
        } else {
          const enc = imp('java.net.URLEncoder');
          expr = enc + '.encode(' + text + ', "UTF-8")';
          if (p.variant !== 'form') {
            expr += '.replace("+", "%20").replace("%21", "!").replace("%27", "\'").replace("%28", "(").replace("%29", ")").replace("%7E", "~")';
            if (p.variant === 'uri') for (const c of ';,/?:@&=+$#') {
              const hex = '%' + c.charCodeAt(0).toString(16).toUpperCase();
              expr += '.replace(' + literal(hex) + ', ' + literal(c) + ')';
            }
          }
        }
        lines.push('        String ' + result + ' = ' + expr + ';', '        byte[] ' + bytes + ' = ' + result + '.getBytes(UTF_8);');
        preferBytes = false;
      } else if (decrypt) {
        const fmt = a.kind === 'hex' ? 'hex' : p.variant === 'url' ? 'base64url' : 'base64';
        lines.push('        byte[] ' + bytes + ' = ' + decode('new String(' + data + ', UTF_8)', fmt) + ';',
          '        String ' + result + ' = new String(' + bytes + ', UTF_8);');
        preferBytes = true;
      } else {
        const fmt = a.kind === 'hex' ? 'hex' : p.variant === 'url' ? 'base64url' : 'base64';
        lines.push('        String ' + result + ' = ' + encode(data, fmt, p.letterCase === 'upper', p.padding !== false) + ';',
          '        byte[] ' + bytes + ' = ' + result + '.getBytes(UTF_8);');
        preferBytes = false;
      }
    } else if (a.kind === 'aes' || a.kind === 'sm4') {
      const decrypt = a.page === 'decrypt', kind = a.kind.toUpperCase(), mode = p.mode;
      if (a.kind === 'sm4') bc = true;
      const cipher = imp('javax.crypto.Cipher'), spec = imp('javax.crypto.spec.SecretKeySpec');
      const key = decode(value(p.key, true, n, 'key'), p.keyFormat);
      const pv = key => value(p[key], false, n, key);
      const fmt = literal(p.format);
      lines.push('        SecretKeySpec key' + n + ' = new SecretKeySpec(' + key + ', ' + literal(kind) + ');');
      if (!decrypt) {
        if (mode !== 'ecb') {
          const size = mode === 'gcm' ? 12 : 16;
          if (p.autoIv !== false) lines.push('        byte[] iv' + n + ' = new byte[' + size + '];',
            '        new java.security.SecureRandom().nextBytes(iv' + n + ');');
          else lines.push('        byte[] iv' + n + ' = ' + decode(pv('iv'), p.ivFormat) + ';');
        }
        const padding = ['cbc','ecb'].includes(mode) && p.padding !== 'none' ? (a.kind === 'sm4' ? 'PKCS7Padding' : 'PKCS5Padding') : 'NoPadding';
        lines.push('        Cipher cipher' + n + ' = Cipher.getInstance(' + literal(kind + '/' + mode.toUpperCase() + '/' + padding) + (a.kind === 'sm4' ? ', "BC"' : '') + ');');
        if (mode === 'gcm') lines.push('        cipher' + n + '.init(Cipher.ENCRYPT_MODE, key' + n + ', new javax.crypto.spec.GCMParameterSpec(128, iv' + n + '));',
          '        String aad' + n + ' = ' + pv('aad') + ';', '        cipher' + n + '.updateAAD(aad' + n + '.getBytes(UTF_8));');
        else if (mode !== 'ecb') lines.push('        cipher' + n + '.init(Cipher.ENCRYPT_MODE, key' + n + ', new javax.crypto.spec.IvParameterSpec(iv' + n + '));');
        else lines.push('        cipher' + n + '.init(Cipher.ENCRYPT_MODE, key' + n + ');');
        lines.push('        byte[] encrypted' + n + ' = cipher' + n + '.doFinal(' + data + ');');
        lines.push(mode === 'gcm' ? '        byte[] ' + bytes + ' = java.util.Arrays.copyOf(encrypted' + n + ', encrypted' + n + '.length - 16);'
          : '        byte[] ' + bytes + ' = encrypted' + n + ';');
        addAdvanced('json');
        lines.push('        java.util.Map<String,String> pack' + n + ' = new java.util.LinkedHashMap<>();',
          '        pack' + n + '.put("version", "1");', '        pack' + n + '.put("algorithm", ' + literal(a.kind) + ');',
          '        pack' + n + '.put("mode", ' + literal(mode) + ');', '        pack' + n + '.put("encoding", ' + fmt + ');',
          '        pack' + n + '.put("ciphertext", ' + encode(bytes, p.format) + ');');
        if (mode !== 'ecb') lines.push('        pack' + n + '.put("iv", ' + use('hex') + '(iv' + n + '));');
        if (mode === 'gcm') lines.push('        pack' + n + '.put("tag", ' + use('hex') + '(java.util.Arrays.copyOfRange(encrypted' + n + ', encrypted' + n + '.length - 16, encrypted' + n + '.length)));',
          '        if (!aad' + n + '.isEmpty()) pack' + n + '.put("aad", aad' + n + ');');
        if (['cbc','ecb'].includes(mode) && p.padding === 'none') lines.push('        pack' + n + '.put("padding", "none");');
        lines.push('        String ' + result + ' = json(pack' + n + ');');
      } else {
        // A cipher envelope can carry the mode, IV, tag and encoding used at encryption time.
        addAdvanced('parseEnvelope');
        lines.push('        String cipherText' + n + ' = new String(' + data + ', UTF_8);',
          '        java.util.Map<String,String> envelope' + n + ' = cipherText' + n + '.trim().startsWith("{") ? parseEnvelope(cipherText' + n + ') : null;',
          '        String mode' + n + ' = envelope' + n + ' == null ? ' + literal(mode) + ' : envelope' + n + '.get("mode");',
          '        String format' + n + ' = envelope' + n + ' == null ? ' + fmt + ' : envelope' + n + '.get("encoding");',
          '        String padding' + n + ' = envelope' + n + ' == null ? ' + literal(p.padding) + ' : envelope' + n + '.getOrDefault("padding", ' + literal(p.padding) + ');',
          '        byte[] ciphertext' + n + ' = envelope' + n + ' != null ? decodeData(envelope' + n + '.get("ciphertext"), format' + n + ') : ' +
            (raw ? data : 'decodeData(cipherText' + n + ', format' + n + ')') + ';');
        use('decodeData'); use('unhex');
        lines.push('        String paddingMode' + n + ' = ("cbc".equals(mode' + n + ') || "ecb".equals(mode' + n + ')) && !"none".equals(padding' + n + ') ? ' +
          literal(a.kind === 'sm4' ? 'PKCS7Padding' : 'PKCS5Padding') + ' : "NoPadding";',
          '        Cipher cipher' + n + ' = Cipher.getInstance(' + literal(kind + '/') + ' + mode' + n + '.toUpperCase(java.util.Locale.ROOT) + "/" + paddingMode' + n + (a.kind === 'sm4' ? ', "BC"' : '') + ');',
          '        if ("ecb".equals(mode' + n + ')) cipher' + n + '.init(Cipher.DECRYPT_MODE, key' + n + ');',
          '        else {',
          '            byte[] iv' + n + ' = envelope' + n + ' != null && envelope' + n + '.containsKey("iv") ? unhex(envelope' + n + '.get("iv")) : ' + decode(pv('iv'), p.ivFormat) + ';',
          '            if ("gcm".equals(mode' + n + ')) {',
          '                cipher' + n + '.init(Cipher.DECRYPT_MODE, key' + n + ', new javax.crypto.spec.GCMParameterSpec(128, iv' + n + '));',
          '                String aad' + n + ' = envelope' + n + ' == null ? ' + pv('aad') + ' : envelope' + n + '.getOrDefault("aad", "");',
          '                cipher' + n + '.updateAAD(aad' + n + '.getBytes(UTF_8));',
          '                byte[] tag' + n + ' = unhex(envelope' + n + ' != null && envelope' + n + '.containsKey("tag") ? envelope' + n + '.get("tag") : ' + pv('tag') + ');',
          '                ciphertext' + n + ' = join(ciphertext' + n + ', tag' + n + ');',
          '            } else cipher' + n + '.init(Cipher.DECRYPT_MODE, key' + n + ', new javax.crypto.spec.IvParameterSpec(iv' + n + '));',
          '        }', '        byte[] ' + bytes + ' = cipher' + n + '.doFinal(ciphertext' + n + ');',
          '        String ' + result + ' = new String(' + bytes + ', UTF_8);');
        use('unhex'); addAdvanced('join');
      }
      preferBytes = decrypt;
    } else if (a.kind === 'rsa') {
      bc = true; addAdvanced('rsaKey');
      const op = a.operation || a.page, privateKey = op === 'sign' || op === 'decrypt';
      const key = value(p.key, privateKey, n, 'key'), password = value(p.password, true, n, 'password');
      lines.push('        java.security.Key key' + n + ' = rsaKey(' + key + ', ' + String(privateKey) + ', ' + password + ');');
      const hash = ({ sha1:'SHA-1', sha224:'SHA-224', sha256:'SHA-256', sha384:'SHA-384', sha512:'SHA-512' })[p.hash];
      const pkcs = p.padding === 'pkcs1';
      if (op === 'sign' || op === 'verify') {
        lines.push('        java.security.Signature sig' + n + ' = java.security.Signature.getInstance(' +
          literal(pkcs ? hash.replace('-', '') + 'withRSA' : 'RSASSA-PSS') + ', "BC");');
        if (!pkcs) lines.push('        sig' + n + '.setParameter(new java.security.spec.PSSParameterSpec(' + literal(hash) +
          ', "MGF1", new java.security.spec.MGF1ParameterSpec(' + literal(hash) + '), java.security.MessageDigest.getInstance(' + literal(hash) + ', "BC").getDigestLength(), 1));');
        lines.push('        sig' + n + (op === 'sign' ? '.initSign((java.security.PrivateKey)' : '.initVerify((java.security.PublicKey)') + 'key' + n + ');',
          '        sig' + n + '.update(' + data + ');');
        if (op === 'sign') lines.push('        byte[] ' + bytes + ' = sig' + n + '.sign();', '        String ' + result + ' = ' + encode(bytes, p.format) + ';');
        else lines.push('        String ' + result + ' = String.valueOf(sig' + n + '.verify(' + decode(value(p.signature), p.format) + '));',
          '        byte[] ' + bytes + ' = null;');
      } else {
        const cipher = imp('javax.crypto.Cipher');
        lines.push('        Cipher cipher' + n + ' = Cipher.getInstance(' + literal('RSA/ECB/' + (pkcs ? 'PKCS1Padding' : 'OAEPPadding')) + ', "BC");');
        const init = '        cipher' + n + '.init(Cipher.' + (op === 'decrypt' ? 'DECRYPT_MODE' : 'ENCRYPT_MODE') + ', key' + n;
        lines.push(init + (pkcs ? '' : ', new javax.crypto.spec.OAEPParameterSpec(' + literal(hash) + ', "MGF1", new java.security.spec.MGF1ParameterSpec(' + literal(hash) + '), javax.crypto.spec.PSource.PSpecified.DEFAULT)') + ');',
          '        byte[] ' + bytes + ' = cipher' + n + '.doFinal(' +
            (op === 'decrypt' && !raw ? decode('new String(' + data + ', UTF_8)', p.format) : data) + ');',
          '        String ' + result + ' = ' + (op === 'decrypt' ? 'new String(' + bytes + ', UTF_8)' : encode(bytes, p.format)) + ';');
      }
      preferBytes = op === 'decrypt';
    } else if (a.kind === 'sm2') {
      bc = true; addAdvanced('sm2Domain');
      const op = a.operation || a.page, privateKey = op === 'sign' || op === 'decrypt';
      const key = value(p.key, privateKey, n, 'key');
      lines.push('        org.bouncycastle.crypto.params.ECDomainParameters domain' + n + ' = sm2Domain();',
        '        String keyText' + n + ' = (' + key + ').replaceFirst("^(0x|0X)", "").trim();');
      const param = 'org.bouncycastle.crypto.params.';
      lines.push('        org.bouncycastle.crypto.CipherParameters key' + n + ' = ' + (privateKey
        ? 'new ' + param + 'ECPrivateKeyParameters(new java.math.BigInteger(keyText' + n + ', 16), domain' + n + ');'
        : 'new ' + param + 'ECPublicKeyParameters(domain' + n + '.getCurve().decodePoint(' + use('unhex') + '(keyText' + n + ')), domain' + n + ');'));
      if (op === 'sign' || op === 'verify') {
        lines.push('        org.bouncycastle.crypto.signers.SM2Signer signer' + n + ' = new org.bouncycastle.crypto.signers.SM2Signer();',
          '        signer' + n + '.init(' + String(op === 'sign') + ', new ' + param + 'ParametersWithID(' +
          (op === 'sign' ? 'new ' + param + 'ParametersWithRandom(key' + n + ', new java.security.SecureRandom())' : 'key' + n) +
          ', (' + value(p.userId) + ').getBytes(UTF_8)));',
          '        signer' + n + '.update(' + data + ', 0, ' + data + '.length);');
        if (op === 'sign') lines.push('        byte[] ' + bytes + ' = signer' + n + '.generateSignature();', '        String ' + result + ' = ' + encode(bytes, p.format) + ';');
        else lines.push('        String ' + result + ' = String.valueOf(signer' + n + '.verifySignature(' + decode(value(p.signature), p.format) + '));',
          '        byte[] ' + bytes + ' = null;');
      } else {
        const engine = 'org.bouncycastle.crypto.engines.SM2Engine';
        lines.push('        ' + engine + ' engine' + n + ' = new ' + engine + '(' + engine + '.Mode.' + (p.order === 'c1c2c3' ? 'C1C2C3' : 'C1C3C2') + ');',
          '        engine' + n + '.init(' + String(op === 'encrypt') + ', ' +
          (op === 'encrypt' ? 'new ' + param + 'ParametersWithRandom(key' + n + ', new java.security.SecureRandom())' : 'key' + n) + ');');
        let source = op === 'decrypt' && !raw ? decode('new String(' + data + ', UTF_8)', p.format) : data;
        if (op === 'decrypt' && p.prefix === false) source = 'join(new byte[] {4}, ' + source + ')';
        if (op === 'decrypt' && p.prefix === false) addAdvanced('join');
        lines.push('        byte[] source' + n + ' = ' + source + ';',
          '        byte[] ' + bytes + ' = engine' + n + '.processBlock(source' + n + ', 0, source' + n + '.length);');
        if (op === 'encrypt' && p.prefix === false) lines.push('        ' + bytes + ' = java.util.Arrays.copyOfRange(' + bytes + ', 1, ' + bytes + '.length);');
        lines.push('        String ' + result + ' = ' + (op === 'decrypt' ? 'new String(' + bytes + ', UTF_8)' : encode(bytes, p.format)) + ';');
      }
      preferBytes = op === 'decrypt';
    } else throw new Error('不支持的算法 ' + a.id);
  }
  // Omit intermediate byte copies when no subsequent step consumes them.
  for (let n = 1; n <= steps.length; n++) {
    const name = 'bytes' + n;
    if (lines.join('\n').match(new RegExp('\\b' + name + '\\b', 'g'))?.length === 1) {
      const index = lines.findIndex(line => line.includes('byte[] ' + name + ' = ') &&
        (line.includes('.getBytes(UTF_8)') || line.includes(' = null;')));
      if (index >= 0) lines.splice(index, 1);
    }
  }
  lines.push('', '        System.out.println(result' + steps.length + ');');
  let extra = '';
  if (advanced.size) {
    for (const name of advanced) {
      if (!runtime.has(name)) throw new Error('缺少 Java 方法 ' + name);
      extra += runtime.get(name).replace(/^    static /, '    private static ');
    }
  }
  if (bc) {
    imports.add('org.bouncycastle.jce.provider.BouncyCastleProvider');
    lines.unshift('        java.security.Security.addProvider(new BouncyCastleProvider());', '');
  }
  const header = bc ? '// Maven: org.bouncycastle:bcprov-jdk18on:1.84' +
    (steps.some(s => algorithmById(s.algorithm)?.kind === 'rsa') ? '\n// Maven: org.bouncycastle:bcpkix-jdk18on:1.84' : '') + '\n' : '';
  return header + [...imports].sort().map(i => 'import ' + i + ';').join('\n') +
    '\n\npublic class CryptoExample {\n    public static void main(String[] args) throws Exception {\n' +
    lines.join('\n') + '\n    }\n\n' + [...helpers].filter(name => !advanced.has(name)).map(name => HELPERS[name]).join('\n') +
    extra + '\n}\n';
}
