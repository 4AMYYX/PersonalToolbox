package com.flux.codediff;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryStream;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.attribute.BasicFileAttributes;
import java.security.MessageDigest;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Filesystem, hashing and JDK discovery helpers. */
public final class Fs {
    private Fs() {}

    public static final class Jdk {
        public final String home;
        public final String version;
        public final int major;
        public final String source;
        public final boolean bundled;
        public final String javap;

        Jdk(String home, String version, int major, String source, boolean bundled, String javap) {
            this.home = home;
            this.version = version;
            this.major = major;
            this.source = source;
            this.bundled = bundled;
            this.javap = javap;
        }

        public String label() {
            return "Java " + version;
        }

        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("home", home);
            m.put("version", version);
            m.put("major", major);
            m.put("label", label());
            m.put("source", source);
            m.put("bundled", bundled);
            m.put("javap", javap);
            return m;
        }
    }

    public static boolean isWindows() {
        return System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("win");
    }

    public static String exe(String name) {
        return isWindows() ? name + ".exe" : name;
    }

    public static Path javaExecutable() {
        return Path.of(System.getProperty("java.home"), "bin", exe("java"));
    }

    public static String sha256(byte[] data) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    public static String sha256(Path p) throws IOException {
        try (InputStream in = Files.newInputStream(p)) {
            return sha256(in);
        }
    }

    public static String sha256(InputStream in) throws IOException {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[1 << 16];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
            return HexFormat.of().formatHex(md.digest());
        } catch (IOException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    public static String baseName(String name) {
        int i = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        return i < 0 ? name : name.substring(i + 1);
    }

    public static String extension(String name) {
        int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        int dot = name.lastIndexOf('.');
        return dot > slash ? name.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
    }

    public static String stripExtension(String name) {
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(0, dot) : name;
    }

    /** Normalised jar base name, stripping SNAPSHOT / version / qualifier suffixes. */
    public static String normalizedJarBase(String fileName) {
        String s = baseName(fileName).replaceFirst("(?i)\\.jar$", "");
        s = s.replaceFirst("(?i)[-_.]?snapshot$", "");
        s = s.replaceFirst("(?i)[-_.]v?\\d[\\w.+-]*(?:[-_.](?:snapshot|release|final|ga))?$", "");
        s = s.replaceFirst("(?i)[-_.]?(?:snapshot|release|final|ga)$", "");
        return s.toLowerCase(Locale.ROOT);
    }

    public static String majorLabel(Integer major) {
        if (major == null) return "—";
        return "major " + major + I18n.t("（Java ", " (Java ") + ClassFileInfo.majorToJava(major) + I18n.t("）", ")");
    }

    public static Path resolveSafe(Path root, String relative) throws IOException {
        if (relative == null || relative.isEmpty()) throw new IOException(I18n.t("条目路径为空", "Entry path is empty"));
        String normalized = relative.replace('\\', '/');
        if (normalized.startsWith("/") || normalized.matches("^[A-Za-z]:.*")) {
            throw new IOException(I18n.t("非法的条目路径: " + relative, "Invalid entry path: " + relative));
        }
        Path p = root.resolve(normalized).normalize();
        if (!p.startsWith(root.normalize())) {
            throw new IOException(I18n.t("条目路径越界: " + relative, "Entry path is outside the archive root: " + relative));
        }
        return p;
    }

    public static void deleteTree(Path root) {
        if (root == null || !Files.exists(root)) return;
        try {
            Files.walkFileTree(root, new SimpleFileVisitor<>() {
                @Override public FileVisitResult visitFile(Path file, BasicFileAttributes attrs) throws IOException {
                    Files.deleteIfExists(file);
                    return FileVisitResult.CONTINUE;
                }
                @Override public FileVisitResult postVisitDirectory(Path dir, IOException exc) throws IOException {
                    Files.deleteIfExists(dir);
                    return FileVisitResult.CONTINUE;
                }
            });
        } catch (IOException ignored) { }
    }

    public static Path tempRoot() {
        String env = System.getenv("CODEDIFF_TMP_ROOT");
        Path root;
        if (env != null && !env.isBlank()) root = Path.of(env);
        else root = Path.of(System.getProperty("java.io.tmpdir"), "CodeDiffTools");
        return root.toAbsolutePath().normalize();
    }

    public static void cleanupOldTemp() {
        Path root = tempRoot();
        if (!Files.isDirectory(root)) return;
        long cutoff = System.currentTimeMillis() - TimeUnit.DAYS.toMillis(7);
        try (DirectoryStream<Path> ds = Files.newDirectoryStream(root, p -> p.getFileName().toString().startsWith("plan-") || p.getFileName().toString().startsWith("compare-") || p.getFileName().toString().startsWith("browser-"))) {
            for (Path p : ds) {
                try {
                    if (Files.isDirectory(p) && Files.getLastModifiedTime(p).toMillis() < cutoff) deleteTree(p);
                } catch (IOException ignored) { }
            }
        } catch (IOException ignored) { }
    }

    public static List<Jdk> detectJdks() {
        Map<String, Jdk> found = new LinkedHashMap<>();
        Set<String> scanned = new HashSet<>();

        String bundledEnv = System.getenv("CODEDIFF_BUNDLED_JDK");
        Path bundledHome = blankOrNull(bundledEnv) ? null : normalizePath(bundledEnv);
        if (bundledHome != null) addJdk(found, scanned, bundledHome, "bundled", true);

        String javaHomeEnv = System.getenv("JAVA_HOME");
        if (!blankOrNull(javaHomeEnv)) addJdk(found, scanned, normalizePath(javaHomeEnv), "JAVA_HOME", false);

        Path runtimeHome = normalizePath(System.getProperty("java.home"));
        boolean runtimeIsBundled = bundledHome != null && samePath(runtimeHome, bundledHome);
        addJdk(found, scanned, runtimeHome, runtimeIsBundled ? "bundled" : "runtime", runtimeIsBundled);

        // JDKs explicitly exposed on PATH.
        String pathEnv = System.getenv("PATH");
        if (pathEnv != null) {
            for (String part : pathEnv.split(Pattern.quote(System.getProperty("path.separator")))) {
                Path bin = blankOrNull(part) ? null : normalizePath(part);
                if (bin != null && Files.isRegularFile(bin.resolve(exe("javap")))) {
                    Path home = bin.getParent();
                    if (home != null) addJdk(found, scanned, home, "PATH", false);
                }
            }
        }

        List<Path> roots = new ArrayList<>();
        if (runtimeHome != null && runtimeHome.getParent() != null) roots.add(runtimeHome.getParent());
        if (!blankOrNull(javaHomeEnv)) {
            Path jh = normalizePath(javaHomeEnv);
            if (jh.getParent() != null) roots.add(jh.getParent());
        }
        if (isWindows()) {
            addWinRoot(roots, System.getenv("ProgramFiles"), "Java");
            addWinRoot(roots, System.getenv("ProgramFiles"), "Eclipse Adoptium");
            addWinRoot(roots, System.getenv("ProgramFiles"), "Microsoft");
            addWinRoot(roots, System.getenv("ProgramFiles"), "Zulu");
            addWinRoot(roots, System.getenv("ProgramFiles"), "BellSoft");
            addWinRoot(roots, System.getenv("ProgramFiles"), "Amazon Corretto");
            addWinRoot(roots, System.getenv("ProgramFiles(x86)"), "Java");
            roots.add(Path.of("D:\\JavaSoftware"));
        } else {
            roots.add(Path.of("/usr/lib/jvm"));
            roots.add(Path.of("/Library/Java/JavaVirtualMachines"));
        }
        String userHome = System.getProperty("user.home");
        if (userHome != null && !userHome.isBlank()) {
            roots.add(Path.of(userHome, ".jdks"));
            roots.add(Path.of(userHome, ".sdkman", "candidates", "java"));
        }

        for (Path root : roots) {
            if (root == null || !Files.isDirectory(root)) continue;
            scanForJdks(found, scanned, root, 3);
        }

        List<Jdk> list = new ArrayList<>(found.values());
        list.sort(Comparator.comparingInt((Jdk j) -> j.major).reversed()
                .thenComparing((Jdk j) -> !j.bundled)
                .thenComparing(j -> j.version, Comparator.reverseOrder())
                .thenComparing(j -> j.home));
        return list;
    }

    private static void addWinRoot(List<Path> roots, String base, String child) {
        if (!blankOrNull(base)) roots.add(Path.of(base, child));
    }

    private static boolean blankOrNull(String s) {
        return s == null || s.isBlank();
    }

    private static Path normalizePath(String p) {
        try {
            return Path.of(p).toAbsolutePath().normalize();
        } catch (Exception e) {
            return null;
        }
    }

    private static boolean samePath(Path a, Path b) {
        if (a == null || b == null) return false;
        try {
            return a.toRealPath().equals(b.toRealPath());
        } catch (IOException e) {
            return a.toAbsolutePath().normalize().equals(b.toAbsolutePath().normalize());
        }
    }

    private static void scanForJdks(Map<String, Jdk> found, Set<String> scanned, Path root, int maxDepth) {
        Deque<Path> queue = new ArrayDeque<>();
        Deque<Integer> depths = new ArrayDeque<>();
        queue.add(root);
        depths.add(0);
        while (!queue.isEmpty()) {
            Path dir = queue.removeFirst();
            int depth = depths.removeFirst();
            if (!scanned.add(dir.toAbsolutePath().normalize().toString().toLowerCase(Locale.ROOT))) continue;
            if (addJdk(found, new HashSet<>(), dir, "discovered", false)) continue;
            if (depth >= maxDepth) continue;
            try (DirectoryStream<Path> ds = Files.newDirectoryStream(dir)) {
                List<Path> children = new ArrayList<>();
                for (Path p : ds) if (Files.isDirectory(p)) children.add(p);
                children.sort(Comparator.comparing(p -> p.getFileName().toString().toLowerCase(Locale.ROOT)));
                for (Path c : children) {
                    String name = c.getFileName().toString().toLowerCase(Locale.ROOT);
                    if (name.equals("node_modules") || name.equals(".git") || name.equals("cache") || name.equals("caches")) continue;
                    queue.addLast(c);
                    depths.addLast(depth + 1);
                }
            } catch (IOException | SecurityException ignored) { }
        }
    }

    private static boolean addJdk(Map<String, Jdk> found, Set<String> scanned, Path candidate, String source, boolean bundled) {
        if (candidate == null) return false;
        Path home;
        try {
            home = candidate.toRealPath();
        } catch (IOException e) {
            home = candidate.toAbsolutePath().normalize();
        }
        String key = home.toString().toLowerCase(Locale.ROOT);
        Path javap = home.resolve("bin").resolve(exe("javap"));
        if (!Files.isRegularFile(javap)) return false;
        String version = versionOf(home);
        int major = majorOf(version);
        if (major <= 0) {
            String probed = probeJavapVersion(javap);
            if (probed != null) {
                version = probed;
                major = majorOf(probed);
            }
        }
        if (major <= 0) return false;
        Jdk existing = found.get(key);
        if (existing == null) {
            found.put(key, new Jdk(home.toString(), version, major, source, bundled, javap.toString()));
        } else if ((bundled && !existing.bundled) || ("bundled".equals(source) && !existing.bundled)) {
            found.put(key, new Jdk(existing.home, existing.version, existing.major, "bundled", true, existing.javap));
        }
        return true;
    }

    public static String versionOf(Path home) {
        Path release = home.resolve("release");
        if (Files.isRegularFile(release)) {
            try {
                for (String line : Files.readAllLines(release, StandardCharsets.UTF_8)) {
                    if (line.startsWith("JAVA_VERSION=")) {
                        return line.substring("JAVA_VERSION=".length()).replace("\"", "").trim();
                    }
                }
            } catch (IOException ignored) { }
        }
        return "unknown";
    }

    public static int majorOf(String version) {
        try {
            if (version == null) return 0;
            String v = version.trim();
            if (v.startsWith("1.")) v = v.substring(2);
            Matcher m = Pattern.compile("^(\\d+)").matcher(v);
            return m.find() ? Integer.parseInt(m.group(1)) : 0;
        } catch (Exception e) {
            return 0;
        }
    }

    private static String probeJavapVersion(Path javap) {
        try {
            Process p = new ProcessBuilder(javap.toString(), "-version").redirectErrorStream(true).start();
            String out = new String(p.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            if (!p.waitFor(5, TimeUnit.SECONDS)) { p.destroyForcibly(); return null; }
            Matcher m = Pattern.compile("(\\d+(?:\\.\\d+)+[\\w.+-]*)").matcher(out);
            return m.find() ? m.group(1) : null;
        } catch (Exception e) {
            return null;
        }
    }
}
