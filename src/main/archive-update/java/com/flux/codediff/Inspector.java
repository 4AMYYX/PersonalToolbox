package com.flux.codediff;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

import com.flux.codediff.Model.ClassMeta;
import com.flux.codediff.Model.NestedJarInfo;
import com.flux.codediff.Model.SigDetail;
import com.flux.codediff.Model.SourceUnit;
import com.flux.codediff.Model.TargetInfo;

/** Inspects source .class/.jar inputs and target .war/.jar packages. */
final class Inspector {
    private Inspector() {}

    static List<SourceUnit> analyzeSources(List<String> rawPaths, ProgressSink progress) throws IOException {
        if (rawPaths == null || rawPaths.isEmpty()) {
            throw new IOException(I18n.t("请先添加待更新的 .class 或 .jar 文件", "Add the .class or .jar files to update first."));
        }
        LinkedHashMap<String, Path> explicit = new LinkedHashMap<>();
        for (String raw : rawPaths) {
            if (raw == null || raw.isBlank()) continue;
            Path p = Path.of(raw).toAbsolutePath().normalize();
            String key = p.toString().toLowerCase(Locale.ROOT);
            explicit.putIfAbsent(key, p);
        }
        if (explicit.isEmpty()) {
            throw new IOException(I18n.t("请先添加待更新的 .class 或 .jar 文件", "Add the .class or .jar files to update first."));
        }
        Set<String> explicitKeys = explicit.keySet();
        List<SourceUnit> units = new ArrayList<>();
        int n = 0;
        for (Path p : explicit.values()) {
            n++;
            if (!Files.isRegularFile(p)) throw new IOException(I18n.t("源文件不存在: " + p, "Source file not found: " + p));
            String name = p.getFileName().toString();
            String ext = Fs.extension(name);
            if (progress != null) {
                progress.send(I18n.t("正在分析源文件 " + n + "/" + explicit.size() + "：" + name,
                        "Analyzing source file " + n + "/" + explicit.size() + ": " + name));
            }
            if ("class".equals(ext)) units.add(analyzeClassSource(p, explicitKeys));
            else if ("jar".equals(ext)) units.add(analyzeJarSource(p));
            else throw new IOException(I18n.t("仅支持 .class 或 .jar 源文件: " + p, "Only .class or .jar source files are supported: " + p));
        }
        return units;
    }

    private static SourceUnit analyzeClassSource(Path file, Set<String> explicitKeys) throws IOException {
        byte[] data = Files.readAllBytes(file);
        ClassFileInfo ci;
        try {
            ci = ClassFileInfo.parse(data);
        } catch (IOException e) {
            throw new IOException(I18n.t("源 class 解析失败: " + file + "：" + e.getMessage(),
                    "Failed to parse source class: " + file + ": " + e.getMessage()), e);
        }
        SourceUnit unit = new SourceUnit();
        unit.kind = "class";
        unit.path = file.toString();
        unit.name = file.getFileName().toString();
        unit.size = data.length;
        unit.sha256 = Fs.sha256(data);
        ClassMeta main = meta(ci, data, file, file.getFileName().toString(), false);
        main.autoCollected = false;
        unit.main = main;
        LinkedHashMap<String, byte[]> family = new LinkedHashMap<>();
        family.put(main.entryPath, data);
        Map<Integer, Integer> counts = new TreeMap<>();
        counts.merge(main.major, 1, Integer::sum);

        // Auto-collect same-directory Outer$*.class siblings for a top-level class.
        if (!ci.inner) {
            String stem = Fs.stripExtension(file.getFileName().toString());
            String prefix = stem + "$";
            Path dir = file.getParent();
            if (dir != null && Files.isDirectory(dir)) {
                List<Path> siblings = new ArrayList<>();
                try (DirectoryStream<Path> ds = Files.newDirectoryStream(dir)) {
                    for (Path candidate : ds) {
                        String cn = candidate.getFileName().toString();
                        if (!cn.startsWith(prefix) || !cn.endsWith(".class") || !Files.isRegularFile(candidate)) continue;
                        Path abs = candidate.toAbsolutePath().normalize();
                        if (abs.equals(file) || explicitKeys.contains(abs.toString().toLowerCase(Locale.ROOT))) continue;
                        siblings.add(abs);
                    }
                }
                siblings.sort(Comparator.comparing(p -> p.getFileName().toString().toLowerCase(Locale.ROOT)));
                for (Path sib : siblings) {
                    try {
                        byte[] sibData = Files.readAllBytes(sib);
                        ClassFileInfo sci = ClassFileInfo.parse(sibData);
                        if (family.containsKey(sci.entryPath())) continue;
                        ClassMeta sm = meta(sci, sibData, sib, sib.getFileName().toString(), true);
                        unit.autoSiblings.add(sm);
                        family.put(sm.entryPath, sibData);
                        counts.merge(sm.major, 1, Integer::sum);
                    } catch (Exception e) {
                        unit.warnings.add(Model.obj("code", "SKIPPED_SIBLING", "message",
                                I18n.t("已跳过无法解析的同目录内部类 " + sib.getFileName() + "：" + e.getMessage(),
                                        "Skipped unparseable inner class in the same directory " + sib.getFileName()
                                                + ": " + e.getMessage())));
                    }
                }
            }
        }
        unit.classBytes = toByteMap(family);
        unit.classCount = 1 + unit.autoSiblings.size();
        unit.majorDistribution = distFromCounts(counts);
        unit.mainMajor = modeOf(counts, 0);
        unit.maxMajor = counts.keySet().stream().mapToInt(Integer::intValue).max().orElse(0);
        return unit;
    }

    private static LinkedHashMap<String, byte[]> toByteMap(LinkedHashMap<String, byte[]> src) {
        return new LinkedHashMap<>(src);
    }

    private static SourceUnit analyzeJarSource(Path file) throws IOException {
        byte[] bytes = Files.readAllBytes(file);
        if (!ArchiveUtil.looksLikeZip(bytes)) {
            throw new IOException(I18n.t("源 JAR 不是有效的 ZIP 归档: " + file, "Source JAR is not a valid ZIP archive: " + file));
        }
        ArchiveUtil.Archive ar;
        try {
            ar = ArchiveUtil.readArchive(bytes);
        } catch (IOException e) {
            throw new IOException(I18n.t("源 JAR 读取失败: " + file + "：" + e.getMessage(),
                    "Failed to read source JAR: " + file + ": " + e.getMessage()), e);
        }
        SourceUnit unit = new SourceUnit();
        unit.kind = "jar";
        unit.path = file.toString();
        unit.name = file.getFileName().toString();
        unit.size = bytes.length;
        unit.sha256 = Fs.sha256(bytes);
        unit.archiveBytes = bytes;
        List<String> names = new ArrayList<>();
        for (ArchiveUtil.Item item : ar.items) names.add(item.name);
        unit.signatureFiles = ArchiveUtil.signatureFiles(names);
        unit.signed = !unit.signatureFiles.isEmpty();
        Map<Integer, Integer> counts = new TreeMap<>();
        LinkedHashSet<String> seen = new LinkedHashSet<>();
        for (ArchiveUtil.Item item : ar.items) {
            if (item.directory || !item.name.endsWith(".class")) continue;
            ClassFileInfo ci;
            try {
                ci = ClassFileInfo.parse(item.data);
            } catch (IOException e) {
                throw new IOException(I18n.t("源 JAR 中的类文件解析失败: " + item.name + "：" + e.getMessage(),
                        "Failed to parse class file in source JAR: " + item.name + ": " + e.getMessage()), e);
            }
            ClassMeta m = meta(ci, item.data, null, Fs.baseName(item.name), false);
            m.name = null;
            m.entryPath = item.name;
            m.path = null;
            unit.classes.add(m);
            seen.add(item.name);
            counts.merge(ci.major, 1, Integer::sum);
        }
        unit.classCount = unit.classes.size();
        unit.majorDistribution = distFromCounts(counts);
        unit.mainMajor = modeOf(counts, 0);
        unit.maxMajor = counts.keySet().stream().mapToInt(Integer::intValue).max().orElse(0);
        return unit;
    }

    static TargetInfo analyzeTarget(String rawPath, ProgressSink progress) throws IOException {
        if (rawPath == null || rawPath.isBlank()) {
            throw new IOException(I18n.t("请先选择目标 .war 或 .jar 包", "Select a target .war or .jar package first."));
        }
        Path path = Path.of(rawPath).toAbsolutePath().normalize();
        if (!Files.isRegularFile(path)) throw new IOException(I18n.t("目标包不存在: " + path, "Target package not found: " + path));
        String name = path.getFileName().toString();
        String ext = Fs.extension(name);
        if (!"war".equals(ext) && !"jar".equals(ext)) {
            throw new IOException(I18n.t("目标包仅支持 .war 或 .jar: " + path, "The target package must be .war or .jar: " + path));
        }
        TargetInfo t = new TargetInfo();
        t.path = path.toString();
        t.name = name;
        t.kind = ext;
        t.size = Files.size(path);
        t.sha256 = Fs.sha256(path);
        t.directPrefix = "war".equals(ext) ? "WEB-INF/classes/" : "";
        if (progress != null) progress.send(I18n.t("正在读取目标包结构：" + name, "Reading target package structure: " + name));
        Map<Integer, Integer> allCounts = new TreeMap<>();

        try (ZipFile zip = new ZipFile(path.toFile(), StandardCharsets.UTF_8)) {
            List<String> topNames = new ArrayList<>();
            List<ZipEntry> jarEntries = new ArrayList<>();
            Enumeration<? extends ZipEntry> en = zip.entries();
            while (en.hasMoreElements()) {
                ZipEntry e = en.nextElement();
                t.entryCount++;
                topNames.add(e.getName());
                if (e.isDirectory()) continue;
                if (e.getName().endsWith(".class")) {
                    boolean direct = "war".equals(ext)
                            ? e.getName().startsWith(t.directPrefix)
                            : true;
                    if (!direct) continue;
                    byte[] data;
                    try (InputStream in = zip.getInputStream(e)) { data = in.readAllBytes(); }
                    int major;
                    try {
                        major = ClassFileInfo.parse(data).major;
                    } catch (IOException ex) {
                        throw new IOException(I18n.t("目标包中的类文件解析失败: " + e.getName() + "：" + ex.getMessage(),
                                "Failed to parse class file in target package: " + e.getName() + ": " + ex.getMessage()), ex);
                    }
                    String relative = e.getName().substring(t.directPrefix.length());
                    t.directClassMajors.put(relative, major);
                    allCounts.merge(major, 1, Integer::sum);
                } else if ("war".equals(ext) && e.getName().startsWith("WEB-INF/lib/")
                        && e.getName().toLowerCase(Locale.ROOT).endsWith(".jar")) {
                    jarEntries.add(e);
                }
            }
            t.topSignatureFiles = ArchiveUtil.signatureFiles(topNames);
            t.topSigned = !t.topSignatureFiles.isEmpty();

            int idx = 0;
            for (ZipEntry je : jarEntries) {
                idx++;
                if (progress != null && jarEntries.size() > 0) {
                    progress.send(I18n.t("扫描内嵌 JAR " + idx + "/" + jarEntries.size() + "：" + Fs.baseName(je.getName()),
                            "Scanning embedded JAR " + idx + "/" + jarEntries.size() + ": " + Fs.baseName(je.getName())));
                }
                byte[] data;
                try (InputStream in = zip.getInputStream(je)) { data = in.readAllBytes(); }
                NestedJarInfo nj = analyzeNestedJar(je.getName(), data);
                t.nestedJars.add(nj);
                for (Map.Entry<String, Integer> ce : nj.classMajors.entrySet()) {
                    allCounts.merge(ce.getValue(), 1, Integer::sum);
                }
            }
        } catch (IOException e) {
            String msg = e.getMessage();
            // Re-throw our own localized target-package diagnostics instead of wrapping them.
            if (msg != null && (msg.startsWith("目标包") || msg.startsWith("Failed to parse class file in target package"))) throw e;
            throw new IOException(I18n.t("目标包读取失败: " + path + "：" + msg,
                    "Failed to read target package: " + path + ": " + msg), e);
        }

        if (!t.topSignatureFiles.isEmpty()) {
            SigDetail sd = new SigDetail();
            sd.location = I18n.t("顶层 META-INF", "Top-level META-INF");
            sd.files.addAll(t.topSignatureFiles);
            t.signatureDetails.add(sd);
        }
        for (NestedJarInfo nj : t.nestedJars) {
            if (!nj.signatureFiles.isEmpty()) {
                SigDetail sd = new SigDetail();
                sd.location = nj.entryPath;
                sd.files.addAll(nj.signatureFiles);
                t.signatureDetails.add(sd);
            }
        }
        t.signed = !t.signatureDetails.isEmpty();
        t.majorDistribution = distFromCounts(allCounts);
        t.classCount = allCounts.values().stream().mapToInt(Integer::intValue).sum();
        t.mainMajor = modeOf(allCounts, 0);
        t.maxMajor = allCounts.keySet().stream().mapToInt(Integer::intValue).max().orElse(0);
        return t;
    }

    private static NestedJarInfo analyzeNestedJar(String entryPath, byte[] bytes) {
        NestedJarInfo nj = new NestedJarInfo();
        nj.entryPath = entryPath;
        nj.name = Fs.baseName(entryPath);
        nj.size = bytes.length;
        if (!ArchiveUtil.looksLikeZip(bytes)) {
            nj.error = I18n.t("不是有效的 JAR/ZIP 数据", "Not valid JAR/ZIP data");
            return nj;
        }
        ArchiveUtil.Archive ar;
        try {
            ar = ArchiveUtil.readArchive(bytes);
        } catch (IOException e) {
            nj.error = I18n.t("读取失败: " + e.getMessage(), "Read failed: " + e.getMessage());
            return nj;
        }
        List<String> names = new ArrayList<>();
        for (ArchiveUtil.Item it : ar.items) names.add(it.name);
        nj.signatureFiles = ArchiveUtil.signatureFiles(names);
        nj.signed = !nj.signatureFiles.isEmpty();
        Map<Integer, Integer> counts = new TreeMap<>();
        for (ArchiveUtil.Item item : ar.items) {
            if (item.directory || !item.name.endsWith(".class")) continue;
            try {
                int major = ClassFileInfo.parse(item.data).major;
                nj.classMajors.put(item.name, major);
                counts.merge(major, 1, Integer::sum);
            } catch (IOException e) {
                if (nj.error == null) {
                    nj.error = I18n.t("类文件解析失败: " + item.name + "：" + e.getMessage(),
                            "Failed to parse class file: " + item.name + ": " + e.getMessage());
                }
            }
        }
        nj.classCount = nj.classMajors.size();
        nj.majorDistribution = distFromCounts(counts);
        nj.mainMajor = modeOf(counts, 0);
        nj.maxMajor = counts.keySet().stream().mapToInt(Integer::intValue).max().orElse(0);
        return nj;
    }

    private static ClassMeta meta(ClassFileInfo ci, byte[] data, Path path, String name, boolean auto) {
        ClassMeta m = new ClassMeta();
        m.path = path == null ? null : path.toAbsolutePath().normalize().toString();
        m.name = name;
        m.entryPath = ci.entryPath();
        m.fqn = ci.fqn();
        m.packagePath = ci.packagePath;
        m.packageName = ci.packageName;
        m.simpleName = ci.simpleName;
        m.outerFqn = ci.outerFqn();
        m.javaVersion = ci.javaVersion();
        m.inner = ci.inner;
        m.autoCollected = auto;
        m.major = ci.major;
        m.minor = ci.minor;
        m.size = data.length;
        m.sha256 = Fs.sha256(data);
        return m;
    }

    static int modeOf(Map<Integer, Integer> counts, int fallback) {
        int bestMajor = fallback;
        int bestCount = -1;
        for (Map.Entry<Integer, Integer> e : counts.entrySet()) {
            int c = e.getValue();
            if (c > bestCount || (c == bestCount && e.getKey() > bestMajor)) {
                bestCount = c;
                bestMajor = e.getKey();
            }
        }
        return bestMajor;
    }

    static Map<String, Integer> distFromCounts(Map<Integer, Integer> counts) {
        Map<String, Integer> dist = new LinkedHashMap<>();
        for (Map.Entry<Integer, Integer> e : counts.entrySet()) dist.put(String.valueOf(e.getKey()), e.getValue());
        return dist;
    }
}
