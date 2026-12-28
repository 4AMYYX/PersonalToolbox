package com.flux.codediff;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * CFR 0.152 is always invoked as an independent child process. If it is
 * unavailable or fails, javap (-p -c) from the selected compatible JDK is used.
 */
final class Decompiler {
    private static final long TIMEOUT_SECONDS = 180;

    static final class CfrStatus {
        boolean available;
        String path;
        String version = "0.152";
        String sha256;
        String reasonZh;
        String reasonEn;

        void setReason(String zh, String en) {
            this.reasonZh = zh;
            this.reasonEn = en;
        }

        /** CFR status reason in the language of the current request. */
        String reason() {
            if (reasonZh == null) return null;
            return I18n.t(reasonZh, reasonEn == null ? reasonZh : reasonEn);
        }

        Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("available", available);
            m.put("path", path);
            m.put("version", version);
            m.put("sha256", sha256);
            m.put("reason", reason());
            m.put("name", "CFR " + version);
            return m;
        }
    }

    static final class Result {
        String text;
        String engine;
        String fallbackReason;
        Fs.Jdk javapJdk;
        boolean usedCfr;
    }

    private static final class ProcessResult {
        int exit = -1;
        String out = "";
        String err = "";
        boolean timedOut;
    }

    private final CfrStatus cfr;

    Decompiler() {
        this.cfr = locateCfr();
    }

    CfrStatus cfrStatus() {
        return cfr;
    }

    Result decompile(Path classFile, Path classRoot, String fqn, int major, String selectedJdkHome,
                     List<Fs.Jdk> jdks, ProgressSink progress) throws IOException {
        Result result = new Result();
        String cfrFailure = null;
        if (cfr.available) {
            if (progress != null) {
                progress.send(I18n.t("正在使用 CFR 0.152 反编译：" + fqn, "Decompiling with CFR 0.152: " + fqn));
            }
            ProcessResult pr;
            try {
                pr = run(List.of(Fs.javaExecutable().toString(), "-jar", cfr.path, classFile.toString(),
                        "--silent", "true", "--extraclasspath", classRoot.toString(),
                        "--outputencoding", "UTF-8"), TIMEOUT_SECONDS);
            } catch (IOException e) {
                pr = new ProcessResult();
                pr.err = e.getMessage();
            }
            String out = normalize(pr.out);
            if (!pr.timedOut && pr.exit == 0 && !out.isBlank() && !out.stripLeading().startsWith("Exception in thread")) {
                result.text = out;
                result.engine = "CFR 0.152";
                result.usedCfr = true;
                result.fallbackReason = null;
                return result;
            }
            cfrFailure = I18n.t("CFR 0.152 调用失败", "CFR 0.152 invocation failed")
                    + (pr.timedOut ? I18n.t("（超时）", " (timed out)") : I18n.t("（exit=" + pr.exit + "）", " (exit=" + pr.exit + ")"))
                    + (pr.err == null || pr.err.isBlank() ? "" : I18n.t("：", ": ") + firstLines(pr.err, 240));
        } else {
            String reason = cfr.reason();
            cfrFailure = I18n.t("CFR 0.152 不可用", "CFR 0.152 unavailable")
                    + (reason == null || reason.isBlank() ? "" : I18n.t("：", ": ") + reason);
        }

        Fs.Jdk chosen = chooseJavapJdk(jdks, major, selectedJdkHome);
        if (progress != null) {
            progress.send(I18n.t("回退到 javap -p -c（Java " + chosen.version + "）：" + fqn,
                    "Falling back to javap -p -c (Java " + chosen.version + "): " + fqn));
        }
        ProcessResult jp = run(List.of(chosen.javap, "-J-Dfile.encoding=UTF-8", "-p", "-c",
                "-classpath", classRoot.toString(), fqn), TIMEOUT_SECONDS);
        String out = normalize(jp.out);
        if (jp.timedOut || jp.exit != 0 || out.isBlank()) {
            throw new IOException(I18n.t(
                    "反编译失败（CFR 与 javap 均失败）：" + cfrFailure + "；javap（Java " + chosen.version
                            + "，exit=" + jp.exit + "）" + (jp.timedOut ? " 超时" : "")
                            + (jp.err == null || jp.err.isBlank() ? "" : "：" + firstLines(jp.err, 300)),
                    "Decompilation failed (both CFR and javap failed): " + cfrFailure + "; javap (Java " + chosen.version
                            + ", exit=" + jp.exit + ")" + (jp.timedOut ? " timed out" : "")
                            + (jp.err == null || jp.err.isBlank() ? "" : ": " + firstLines(jp.err, 300))));
        }
        result.text = out;
        result.engine = "javap -p -c (Java " + chosen.version + ")";
        result.javapJdk = chosen;
        result.usedCfr = false;
        Fs.Jdk selected = findJdk(jdks, selectedJdkHome);
        String jdkNote = null;
        if (selected == null) {
            jdkNote = I18n.t("未找到所选 JDK，自动使用 Java " + chosen.version,
                    "Selected JDK not found; automatically using Java " + chosen.version);
        } else if (selected.major < ClassFileInfo.requiredJava(major)) {
            jdkNote = I18n.t(
                    "所选 JDK " + selected.major + " 的 javap 无法解析 major " + major
                            + "（需要 Java " + ClassFileInfo.requiredJava(major) + " 及以上），已自动切换到 Java " + chosen.version,
                    "javap from the selected JDK " + selected.major + " cannot parse major " + major
                            + " (requires Java " + ClassFileInfo.requiredJava(major) + " or later); automatically switched to Java "
                            + chosen.version);
        }
        result.fallbackReason = jdkNote == null ? cfrFailure : cfrFailure + I18n.t("；", "; ") + jdkNote;
        return result;
    }

    private static Fs.Jdk chooseJavapJdk(List<Fs.Jdk> jdks, int major, String selectedHome) throws IOException {
        int required = ClassFileInfo.requiredJava(major);
        Fs.Jdk selected = findJdk(jdks, selectedHome);
        if (selected != null && selected.major >= required) return selected;
        Fs.Jdk best = null;
        for (Fs.Jdk j : jdks) {
            if (j.major >= required && (best == null || j.major > best.major)) best = j;
        }
        if (best == null) {
            throw new IOException(I18n.t(
                    "未找到可解析 major " + major + " 的 JDK（需要 Java " + required + " 及以上的 javap；JDK 8 无法解析 major 61）",
                    "No JDK found that can parse major " + major + " (requires javap from Java " + required
                            + " or later; JDK 8 cannot parse major 61)"));
        }
        return best;
    }

    private static Fs.Jdk findJdk(List<Fs.Jdk> jdks, String home) {
        if (home == null || home.isBlank()) return null;
        String norm = home.replace('\\', '/').toLowerCase(Locale.ROOT);
        for (Fs.Jdk j : jdks) {
            if (j.home.replace('\\', '/').toLowerCase(Locale.ROOT).equals(norm)) return j;
        }
        return null;
    }

    static CfrStatus locateCfr() {
        CfrStatus s = new CfrStatus();
        String disabled = System.getenv("CODEDIFF_DISABLE_CFR");
        if (disabled != null && (disabled.equals("1") || disabled.equalsIgnoreCase("true"))) {
            s.setReason("已通过 CODEDIFF_DISABLE_CFR 禁用（回退测试）",
                    "Disabled via CODEDIFF_DISABLE_CFR (fallback test)");
            return s;
        }
        List<Path> candidates = new ArrayList<>();
        String explicit = System.getenv("CODEDIFF_CFR_JAR");
        if (explicit != null && !explicit.isBlank()) candidates.add(Path.of(explicit));
        String prop = System.getProperty("codediff.cfr");
        if (prop != null && !prop.isBlank()) candidates.add(Path.of(prop));
        try {
            URI uri = Decompiler.class.getProtectionDomain().getCodeSource().getLocation().toURI();
            Path cs = Path.of(uri).toAbsolutePath().normalize();
            Path base = Files.isDirectory(cs) ? cs : cs.getParent();
            if (base != null) {
                candidates.add(base.resolve("cfr-0.152.jar"));
                candidates.add(base.resolve("lib").resolve("cfr-0.152.jar"));
                if (base.getParent() != null) {
                    candidates.add(base.getParent().resolve("lib").resolve("cfr-0.152.jar"));
                }
            }
        } catch (Exception ignored) { }
        Path cwd = Path.of(System.getProperty("user.dir", ".")).toAbsolutePath().normalize();
        candidates.add(cwd.resolve("lib").resolve("cfr-0.152.jar"));
        candidates.add(cwd.resolve("resources").resolve("cfr-0.152.jar"));
        candidates.add(cwd.resolve("cfr-0.152.jar"));
        for (Path c : candidates) {
            try {
                if (Files.isRegularFile(c)) {
                    Path real = c.toRealPath();
                    s.available = true;
                    s.path = real.toString();
                    s.sha256 = Fs.sha256(real);
                    String fileName = real.getFileName().toString().toLowerCase(Locale.ROOT);
                    int dash = fileName.indexOf('-');
                    if (dash > 0) {
                        String v = fileName.substring(dash + 1).replaceFirst("(?i)\\.jar$", "");
                        if (!v.isBlank()) s.version = v;
                    }
                    return s;
                }
            } catch (IOException ignored) { }
        }
        s.setReason("未找到 cfr-0.152.jar（已检查环境变量 CODEDIFF_CFR_JAR、codediff-core.jar 同级目录及 lib/）",
                "cfr-0.152.jar not found (checked the CODEDIFF_CFR_JAR environment variable, the codediff-core.jar directory, and lib/)");
        return s;
    }

    private static ProcessResult run(List<String> command, long timeoutSeconds) throws IOException {
        ProcessBuilder pb = new ProcessBuilder(command);
        pb.redirectErrorStream(false);
        Process process = pb.start();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ByteArrayOutputStream err = new ByteArrayOutputStream();
        Thread to = drain(process.getInputStream(), out, "codediff-stdout");
        Thread te = drain(process.getErrorStream(), err, "codediff-stderr");
        boolean finished;
        try {
            finished = process.waitFor(timeoutSeconds, TimeUnit.SECONDS);
            if (!finished) {
                process.destroyForcibly();
                process.waitFor(5, TimeUnit.SECONDS);
            }
            to.join(5000);
            te.join(5000);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            process.destroyForcibly();
            throw new IOException(I18n.t("反编译进程被中断", "The decompilation process was interrupted"), e);
        }
        ProcessResult r = new ProcessResult();
        r.timedOut = !finished;
        r.out = out.toString(StandardCharsets.UTF_8);
        r.err = err.toString(StandardCharsets.UTF_8);
        try {
            r.exit = finished ? process.exitValue() : -1;
        } catch (IllegalThreadStateException e) {
            r.exit = -1;
        }
        return r;
    }

    private static Thread drain(InputStream in, ByteArrayOutputStream out, String name) {
        Thread t = new Thread(() -> {
            try (InputStream stream = in) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = stream.read(buf)) > 0) out.write(buf, 0, n);
            } catch (IOException ignored) { }
        }, name);
        t.setDaemon(true);
        t.start();
        return t;
    }

    private static String normalize(String s) {
        if (s == null) return "";
        return s.replace("\r\n", "\n").replace('\r', '\n').stripTrailing();
    }

    private static String firstLines(String s, int max) {
        String t = s == null ? "" : s.strip().replace('\r', ' ').replace('\n', ' ');
        return t.length() <= max ? t : t.substring(0, max) + "…";
    }
}
