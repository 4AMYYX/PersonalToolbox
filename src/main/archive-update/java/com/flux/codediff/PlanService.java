package com.flux.codediff;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

import com.flux.codediff.ArchiveUtil.Archive;
import com.flux.codediff.ArchiveUtil.EntrySummary;
import com.flux.codediff.Model.ClassMeta;
import com.flux.codediff.Model.Destination;
import com.flux.codediff.Model.NestedJarInfo;
import com.flux.codediff.Model.Plan;
import com.flux.codediff.Model.PlanItem;
import com.flux.codediff.Model.SourceUnit;
import com.flux.codediff.Model.TargetInfo;
import com.flux.codediff.Model.Warning;

/** Builds an update plan, resolves conflict destinations and computes warnings. */
final class PlanService {
    private static final double OVERLAP_THRESHOLD = 0.5;

    private static final class BuildContext {
        final Map<String, List<Destination>> classLocations = new LinkedHashMap<>();
    }

    Plan create(List<String> sourcePaths, String targetPath, ProgressSink progress) throws IOException {
        if (progress != null) progress.send(I18n.t("正在分析待更新文件…", "Analyzing files to update…"));
        List<SourceUnit> units = Inspector.analyzeSources(sourcePaths, progress);
        checkDuplicateSources(units);
        if (progress != null) progress.send(I18n.t("正在读取目标包并建立索引…", "Reading target package and building index…"));
        TargetInfo target = Inspector.analyzeTarget(targetPath, progress);

        Plan plan = new Plan();
        plan.id = "plan-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 8);
        plan.targetPath = target.path;
        plan.target = target;
        plan.targetSha256 = target.sha256;
        plan.tempDir = Fs.tempRoot().resolve(plan.id);
        Files.createDirectories(plan.tempDir);

        try {
            collectSourceHashes(plan, units);
            BuildContext ctx = buildContext(target);
            int n = 0;
            for (SourceUnit unit : units) {
                if ("class".equals(unit.kind)) {
                    List<ClassMeta> entries = new ArrayList<>();
                    entries.add(unit.main);
                    entries.addAll(unit.autoSiblings);
                    for (ClassMeta meta : entries) {
                        n++;
                        if (progress != null) {
                            progress.send(I18n.t("正在生成更新计划（" + n + "）：" + meta.fqn,
                                    "Generating update plan (" + n + "): " + meta.fqn));
                        }
                        PlanItem item = classItem(plan, unit, meta, ctx, n);
                        addItem(plan, item);
                    }
                } else {
                    n++;
                    if (progress != null) {
                        progress.send(I18n.t("正在生成更新计划（" + n + "）：" + unit.name,
                                "Generating update plan (" + n + "): " + unit.name));
                    }
                    PlanItem item = jarItem(plan, unit, ctx, n);
                    addItem(plan, item);
                }
            }
            return plan;
        } catch (IOException | RuntimeException e) {
            Fs.deleteTree(plan.tempDir);
            throw e;
        }
    }

    private static void addItem(Plan plan, PlanItem item) {
        plan.items.add(item);
        plan.byId.put(item.id, item);
    }

    private static void collectSourceHashes(Plan plan, List<SourceUnit> units) {
        for (SourceUnit u : units) {
            plan.sourceHashes.put(u.path, u.sha256);
            if ("class".equals(u.kind)) {
                for (ClassMeta meta : u.autoSiblings) {
                    if (meta.path != null) plan.sourceHashes.put(meta.path, meta.sha256);
                }
            }
        }
    }

    private static void checkDuplicateSources(List<SourceUnit> units) throws IOException {
        Map<String, String> owner = new LinkedHashMap<>();
        for (SourceUnit u : units) {
            List<ClassMeta> list = new ArrayList<>();
            if ("class".equals(u.kind)) {
                list.add(u.main);
                list.addAll(u.autoSiblings);
            } else {
                list.addAll(u.classes);
            }
            for (ClassMeta m : list) {
                String prev = owner.putIfAbsent(m.entryPath, u.path);
                if (prev != null) {
                    throw new IOException(I18n.t(
                            "源文件包含重复类 " + m.fqn + "（条目 " + m.entryPath + "），"
                                    + "同时来自 " + Fs.baseName(prev) + " 与 " + Fs.baseName(u.path) + "，请移除重复输入",
                            "Source files contain duplicate class " + m.fqn + " (entry " + m.entryPath + "), present in both "
                                    + Fs.baseName(prev) + " and " + Fs.baseName(u.path) + ". Please remove the duplicate input."));
                }
            }
        }
    }

    private static BuildContext buildContext(TargetInfo target) {
        BuildContext ctx = new BuildContext();
        boolean war = "war".equals(target.kind);
        for (Map.Entry<String, Integer> e : target.directClassMajors.entrySet()) {
            Destination d = new Destination();
            d.container = war ? "war-classes" : "jar-root";
            d.containerLabel = war ? "WEB-INF/classes" : I18n.t(target.name + " 根目录", target.name + " root");
            d.entryPath = e.getKey();
            d.display = war ? "WEB-INF/classes/" + e.getKey() : e.getKey();
            d.label = d.display;
            d.strategy = war ? "class-direct" : "jar-root";
            d.oldMajor = positiveOrNull(e.getValue());
            d.oldMaxMajor = d.oldMajor;
            d.oldJava = javaOf(e.getValue());
            d.oldDistribution = null;
            ctx.classLocations.computeIfAbsent(e.getKey(), k -> new ArrayList<>()).add(d);
        }
        for (NestedJarInfo nj : target.nestedJars) {
            for (Map.Entry<String, Integer> e : nj.classMajors.entrySet()) {
                Destination d = new Destination();
                d.container = "nested-jar";
                d.containerLabel = nj.entryPath;
                d.innerJarEntry = nj.entryPath;
                d.innerJarName = nj.name;
                d.entryPath = e.getKey();
                d.display = nj.entryPath + "!/" + e.getKey();
                d.label = d.display;
                d.strategy = "class-nested";
                d.oldMajor = positiveOrNull(e.getValue());
                d.oldMaxMajor = d.oldMajor;
                d.oldJava = javaOf(e.getValue());
                d.signed = nj.signed;
                d.signedFiles = new ArrayList<>(nj.signatureFiles);
                ctx.classLocations.computeIfAbsent(e.getKey(), k -> new ArrayList<>()).add(d);
            }
        }
        return ctx;
    }

    private PlanItem classItem(Plan plan, SourceUnit unit, ClassMeta meta, BuildContext ctx, int seq) throws IOException {
        PlanItem item = baseItem(plan, unit, seq, "class");
        item.sourcePath = meta.path != null ? meta.path : unit.path;
        item.sourceName = meta.name != null ? meta.name : Fs.baseName(unit.path);
        item.sourceEntry = meta.entryPath;
        item.autoCollected = meta.autoCollected;
        item.fqn = meta.fqn;
        item.packagePath = meta.packagePath;
        item.packageName = meta.packageName;
        item.simpleName = meta.simpleName;
        item.sourceMajor = meta.major;
        item.sourceMaxMajor = meta.major;
        item.sourceJava = meta.javaVersion;
        item.sourceDistribution = null;
        item.oldDistribution = null;
        item.classBytes = unit.classBytes.get(meta.entryPath);
        item.newFamily = new LinkedHashMap<>(unit.classBytes);
        if (item.classBytes == null) {
            throw new IOException(I18n.t("内部错误：源类字节缺失 " + meta.entryPath,
                    "Internal error: source class bytes are missing " + meta.entryPath));
        }

        List<Destination> locations = ctx.classLocations.get(meta.entryPath);
        if (locations == null || locations.isEmpty()) {
            Destination d = new Destination();
            d.container = "war".equals(plan.target.kind) ? "war-classes" : "jar-root";
            d.containerLabel = "war".equals(plan.target.kind) ? "WEB-INF/classes"
                    : I18n.t(plan.target.name + " 根目录", plan.target.name + " root");
            d.entryPath = meta.entryPath;
            d.display = "war".equals(plan.target.kind) ? "WEB-INF/classes/" + meta.entryPath : meta.entryPath;
            d.label = d.display;
            d.strategy = "default-new";
            d.candidateId = "c1";
            item.candidates.add(d);
            item.type = "new";
            item.action = "add-class";
            item.selectedCandidateId = "c1";
            applySelection(plan, item);
        } else {
            int i = 0;
            for (Destination base : locations) {
                Destination c = copyDestination(base);
                c.candidateId = "c" + (++i);
                c.label = c.display;
                item.candidates.add(c);
            }
            item.action = "update-class";
            if (item.candidates.size() == 1) {
                item.type = "hit";
                item.selectedCandidateId = "c1";
                applySelection(plan, item);
            } else {
                item.type = "conflict";
                item.selectedCandidateId = null;
                refreshItem(plan, item);
            }
        }
        return item;
    }

    private PlanItem baseItem(Plan plan, SourceUnit unit, int seq, String kind) {
        PlanItem item = new PlanItem();
        item.id = "item-" + seq;
        item.kind = kind;
        item.sourcePath = unit.path;
        item.sourceName = unit.name;
        item.targetMainMajor = positiveOrNull(plan.target.mainMajor);
        item.sourceDistribution = null;
        return item;
    }

    private PlanItem jarItem(Plan plan, SourceUnit unit, BuildContext ctx, int seq) throws IOException {
        PlanItem item = baseItem(plan, unit, seq, "jar");
        item.sourceMajor = positiveOrNull(unit.mainMajor);
        item.sourceMaxMajor = positiveOrNull(unit.maxMajor);
        item.sourceJava = unit.mainMajor > 0 ? javaOf(unit.mainMajor) : null;
        item.sourceDistribution = new LinkedHashMap<>(unit.majorDistribution);
        item.newManifestEntries = ArchiveUtil.summaries(ArchiveUtil.readArchive(unit.archiveBytes));
        if ("war".equals(plan.target.kind)) {
            fillWarJarItem(plan, item, unit);
        } else {
            fillJarTargetItem(plan, item, unit);
        }
        return item;
    }

    private Destination nestedJarDestination(NestedJarInfo nj, String strategy, Double score) {
        Destination d = new Destination();
        d.container = "nested-jar";
        d.containerLabel = nj.entryPath;
        d.innerJarEntry = nj.entryPath;
        d.innerJarName = nj.name;
        d.entryPath = nj.entryPath;
        d.display = nj.entryPath;
        d.label = nj.entryPath;
        d.strategy = strategy;
        d.score = score;
        d.oldMajor = positiveOrNull(nj.mainMajor);
        d.oldMaxMajor = positiveOrNull(nj.maxMajor);
        d.oldJava = nj.mainMajor > 0 ? javaOf(nj.mainMajor) : null;
        d.oldDistribution = new LinkedHashMap<>(nj.majorDistribution);
        d.signed = nj.signed;
        d.signedFiles = new ArrayList<>(nj.signatureFiles);
        return d;
    }

    private void fillWarJarItem(Plan plan, PlanItem item, SourceUnit unit) throws IOException {
        List<Destination> matches = new ArrayList<>();
        List<NestedJarInfo> exact = new ArrayList<>();
        for (NestedJarInfo nj : plan.target.nestedJars) {
            if (nj.name.equalsIgnoreCase(unit.name)) exact.add(nj);
        }
        if (!exact.isEmpty()) {
            for (NestedJarInfo nj : exact) matches.add(nestedJarDestination(nj, "filename", null));
        } else {
            String srcBase = Fs.normalizedJarBase(unit.name);
            List<NestedJarInfo> baseMatches = new ArrayList<>();
            if (!srcBase.isEmpty()) {
                for (NestedJarInfo nj : plan.target.nestedJars) {
                    if (srcBase.equals(Fs.normalizedJarBase(nj.name))) baseMatches.add(nj);
                }
            }
            if (!baseMatches.isEmpty()) {
                for (NestedJarInfo nj : baseMatches) matches.add(nestedJarDestination(nj, "basename", null));
            } else {
                // A class-overlap guess does not establish JAR identity. Ask the user
                // to choose a replacement or explicitly add the unmatched archive.
            }
        }
        if (matches.isEmpty()) {
            Destination d = new Destination();
            d.container = "war-lib";
            d.containerLabel = "WEB-INF/lib";
            d.entryPath = "WEB-INF/lib/" + unit.name;
            d.display = d.entryPath;
            d.label = d.display;
            d.strategy = "default-new";
            d.candidateId = "c1";
            item.candidates.add(d);
            for (NestedJarInfo nj : plan.target.nestedJars) {
                Destination replacement = nestedJarDestination(nj, "manual-replace", null);
                replacement.candidateId = "c" + (item.candidates.size() + 1);
                item.candidates.add(replacement);
            }
            item.action = "add-jar";
            item.type = "conflict";
            item.selectedCandidateId = null;
            item.manualJarDecision = true;
            item.oldManifestEntries = null;
            refreshItem(plan, item);
            return;
        }
        int i = 0;
        for (Destination m : matches) {
            m.candidateId = "c" + (++i);
            m.label = m.display;
            item.candidates.add(m);
        }
        item.action = "replace-jar";
        item.oldManifestEntries = null;
        if (matches.size() == 1) {
            item.type = "hit";
            item.selectedCandidateId = "c1";
            applySelection(plan, item);
        } else {
            item.type = "conflict";
            item.selectedCandidateId = null;
            refreshItem(plan, item);
        }
    }

    private void fillJarTargetItem(Plan plan, PlanItem item, SourceUnit unit) throws IOException {
        String strategy = null;
        Double score = null;
        if (plan.target.name.equalsIgnoreCase(unit.name)) {
            strategy = "filename";
        } else {
            String srcBase = Fs.normalizedJarBase(unit.name);
            String tgtBase = Fs.normalizedJarBase(plan.target.name);
            if (!srcBase.isEmpty() && srcBase.equals(tgtBase)) strategy = "basename";
        }
        if (strategy == null) {
            Set<String> srcClasses = new LinkedHashSet<>();
            for (ClassMeta cm : unit.classes) srcClasses.add(cm.entryPath);
            double j = jaccard(srcClasses, plan.target.directClassMajors.keySet());
            if (j >= OVERLAP_THRESHOLD) {
                strategy = "class-overlap";
                score = j;
            }
        }
        boolean matched = strategy != null;
        if (!matched) strategy = "confirm-only";

        Destination d = new Destination();
        d.container = "jar-root";
        d.containerLabel = plan.target.name;
        d.entryPath = null;
        d.display = plan.target.name;
        d.label = plan.target.name;
        d.strategy = strategy;
        d.score = score;
        d.oldMajor = positiveOrNull(plan.target.mainMajor);
        d.oldMaxMajor = positiveOrNull(plan.target.maxMajor);
        d.oldJava = plan.target.mainMajor > 0 ? javaOf(plan.target.mainMajor) : null;
        d.oldDistribution = new LinkedHashMap<>(plan.target.majorDistribution);
        d.candidateId = "c1";
        item.candidates.add(d);
        item.action = "merge-jar";
        item.selectedCandidateId = matched ? "c1" : null;
        item.type = matched ? "hit" : "conflict";

        Archive targetArchive = loadTargetArchive(plan);
        item.oldManifestEntries = ArchiveUtil.summaries(targetArchive);
        TreeMap<String, EntrySummary> merged = new TreeMap<>();
        for (ArchiveUtil.Item it : targetArchive.items) {
            if (!it.directory) merged.put(it.name, new EntrySummary(it.name, it.method, it.size, it.crc));
        }
        Archive src = ArchiveUtil.readArchive(unit.archiveBytes);
        int replaced = 0, added = 0;
        for (ArchiveUtil.Item it : src.items) {
            if (it.directory) continue;
            if (targetArchive.byName.containsKey(it.name) && targetArchive.byName.get(it.name).directory) {
                throw new IOException(I18n.t("目标 JAR 中存在同名目录条目，无法合并文件: " + it.name,
                        "The target JAR contains a directory entry with the same name; cannot merge file: " + it.name));
            }
            boolean exists = targetArchive.byName.containsKey(it.name);
            int method = exists ? targetArchive.byName.get(it.name).method : ZipEntry.DEFLATED;
            long crc = ArchiveUtil.crc32(it.data);
            merged.put(it.name, new EntrySummary(it.name, method, it.data.length, crc));
            if (exists) replaced++; else added++;
        }
        item.mergeReplaced = replaced;
        item.mergeAdded = added;
        item.newManifestEntries = new ArrayList<>(merged.values());
        if (matched) applySelection(plan, item);
        else refreshItem(plan, item);
    }

    void selectCandidate(Plan plan, String itemId, String candidateId, ProgressSink progress) throws IOException {
        if (plan.executed) {
            throw new IOException(I18n.t("计划已执行，不能更改落点",
                    "The plan has already been executed; destinations can no longer be changed."));
        }
        PlanItem item = plan.byId.get(itemId);
        if (item == null) throw new IOException(I18n.t("计划项不存在: " + itemId, "Plan item not found: " + itemId));
        Destination candidate = item.candidate(candidateId);
        if (candidate == null) {
            throw new IOException(I18n.t("候选落点不存在: " + candidateId, "Candidate destination not found: " + candidateId));
        }
        if (progress != null) {
            String target = item.fqn != null ? item.fqn : item.sourceName;
            progress.send(I18n.t("正在应用落点选择：" + target, "Applying destination selection: " + target));
        }
        item.selectedCandidateId = candidateId;
        applySelection(plan, item);
    }

    private void applySelection(Plan plan, PlanItem item) throws IOException {
        Destination d = item.candidate(item.selectedCandidateId);
        if (d == null) {
            throw new IOException(I18n.t("未知的候选落点: " + item.selectedCandidateId,
                    "Unknown candidate destination: " + item.selectedCandidateId));
        }
        if (item.manualJarDecision) {
            item.action = "war-lib".equals(d.container) ? "add-jar" : "replace-jar";
        }
        item.destination = d;
        if ("class".equals(item.kind)) {
            if (d.oldMajor != null) {
                item.oldMajor = d.oldMajor;
                item.oldMaxMajor = d.oldMajor;
                item.oldJava = d.oldJava;
                item.oldDistribution = null;
                item.oldFamily = loadOldFamily(plan, d, d.entryPath);
                item.oldBytes = item.oldFamily.get(d.entryPath);
                if (item.oldBytes == null) {
                    throw new IOException(I18n.t("无法从目标包读取原类: " + d.display,
                            "Cannot read the original class from the target package: " + d.display));
                }
            } else {
                item.oldMajor = null;
                item.oldMaxMajor = null;
                item.oldJava = null;
                item.oldDistribution = null;
                item.oldFamily = null;
                item.oldBytes = null;
            }
        } else if ("replace-jar".equals(item.action)) {
            item.oldMajor = d.oldMajor;
            item.oldMaxMajor = d.oldMaxMajor;
            item.oldJava = d.oldJava;
            item.oldDistribution = d.oldDistribution == null ? null : new LinkedHashMap<>(d.oldDistribution);
            item.oldManifestEntries = ArchiveUtil.summaries(loadNestedArchive(plan, d.innerJarEntry));
            item.oldFamily = null;
            item.oldBytes = null;
        } else if ("merge-jar".equals(item.action)) {
            item.oldMajor = d.oldMajor;
            item.oldMaxMajor = d.oldMaxMajor;
            item.oldJava = d.oldJava;
            item.oldDistribution = d.oldDistribution == null ? null : new LinkedHashMap<>(d.oldDistribution);
        } else if ("add-jar".equals(item.action)) {
            item.oldMajor = null;
            item.oldMaxMajor = null;
            item.oldJava = null;
            item.oldDistribution = null;
        }
        refreshItem(plan, item);
    }

    /**
     * Recomputes language-dependent labels, hints and warnings for every item
     * so a response follows the language of the request that produced it.
     */
    static void refreshAll(Plan plan) {
        for (PlanItem item : plan.items) refreshItem(plan, item);
    }

    private static void refreshItem(Plan plan, PlanItem item) {
        List<Warning> warnings = versionWarnings(plan, item);
        item.blocked = plan.target.topSigned
                || (item.destination != null && item.destination.signed);
        if (item.blocked) {
            LinkedHashSet<String> files = new LinkedHashSet<>();
            if (plan.target.topSigned) files.addAll(plan.target.topSignatureFiles);
            if (item.destination != null && item.destination.signed) files.addAll(item.destination.signedFiles);
            warnings.add(new Warning("SIGNED_TARGET", "error", I18n.t(
                    "检测到签名文件（" + String.join(", ", files) + "）：签名包禁止更新，否则签名校验将失效。请先移除签名后再操作。",
                    "Signature files detected (" + String.join(", ", files)
                            + "): signed packages cannot be updated, as signature verification would fail. Remove the signature files before continuing.")));
        }
        item.warnings = warnings;
        item.diffable = item.selectedCandidateId != null;
        item.actionLabel = actionLabel(item);
        item.hint = buildHint(plan, item);
    }

    private static String actionLabel(PlanItem item) {
        if ("class".equals(item.kind)) {
            if ("new".equals(item.type)) return I18n.t("新增类", "New class");
            return item.unresolved()
                    ? I18n.t("选择落点后更新类", "Update class after choosing destination")
                    : I18n.t("更新类", "Update class");
        }
        if ("add-jar".equals(item.action)) return I18n.t("新增内嵌 JAR", "Add embedded JAR");
        if ("replace-jar".equals(item.action)) {
            return item.unresolved()
                    ? I18n.t("选择内嵌 JAR 后整包替换", "Replace whole JAR after choosing destination")
                    : I18n.t("整包替换内嵌 JAR", "Replace embedded JAR");
        }
        if ("merge-jar".equals(item.action)) {
            return item.unresolved()
                    ? I18n.t("确认后合并更新目标 JAR", "Merge into target JAR after confirming")
                    : I18n.t("合并更新目标 JAR", "Merge into target JAR");
        }
        return item.action;
    }

    private static String strategyLabel(Destination d) {
        if (d == null) return "";
        return switch (d.strategy == null ? "" : d.strategy) {
            case "filename" -> I18n.t("文件名", "file name");
            case "basename" -> I18n.t("去版本号基名", "version-stripped base name");
            case "class-overlap" -> I18n.t(
                    "类集合重合度 " + Math.round((d.score == null ? 0 : d.score) * 100) + "%",
                    "class-set overlap " + Math.round((d.score == null ? 0 : d.score) * 100) + "%");
            case "confirm-only" -> I18n.t("人工确认", "manual confirmation");
            case "class-direct" -> I18n.t("WEB-INF/classes 直接命中", "direct WEB-INF/classes hit");
            case "class-nested" -> I18n.t("内嵌 JAR 命中", "embedded JAR hit");
            case "jar-root" -> I18n.t("目标 JAR 根目录", "target JAR root");
            case "default-new" -> I18n.t("默认新增落点", "default new destination");
            default -> d.strategy == null ? "" : d.strategy;
        };
    }

    private static String buildHint(Plan plan, PlanItem item) {
        if (item.manualJarDecision && item.destination == null) return "未找到对应 JAR，请明确选择覆盖已有 JAR 或增加新 JAR";
        String base;
        if ("class".equals(item.kind)) {
            if (item.unresolved()) {
                List<String> labels = new ArrayList<>();
                for (Destination c : item.candidates) labels.add(c.containerLabel);
                base = I18n.t(
                        "存在 " + item.candidates.size() + " 个候选落点（" + String.join("、", labels)
                                + "），请在“目标位置”选择",
                        item.candidates.size() + " candidate destinations ("
                                + (I18n.isEnglish() ? String.join(", ", labels) : String.join("、", labels))
                                + "); select one as the target destination");
            } else if ("new".equals(item.type)) {
                base = I18n.t("目标包中不存在该类，将作为新增类写入 " + item.destination.display,
                        "Class not found in the target package; it will be added as a new class at " + item.destination.display);
            } else {
                base = I18n.t("命中 " + item.destination.containerLabel, "Matched " + item.destination.containerLabel);
                if ("conflict".equals(item.type)) base += I18n.t("（已手动选择落点）", " (destination chosen manually)");
            }
        } else if ("add-jar".equals(item.action)) {
            base = I18n.t("未找到匹配的内嵌 JAR，将作为新增内嵌 JAR 写入 " + item.destination.display,
                    "No matching embedded JAR found; it will be added as a new embedded JAR at " + item.destination.display);
        } else if ("replace-jar".equals(item.action)) {
            if (item.unresolved()) {
                String kind = item.candidates.isEmpty() ? "" : strategyLabel(item.candidates.get(0));
                base = I18n.t(
                        "找到 " + item.candidates.size() + " 个匹配的内嵌 JAR（按" + kind
                                + "），请选择整包替换的落点",
                        "Found " + item.candidates.size() + " matching embedded JARs (by " + kind
                                + "); choose the destination to replace");
            } else {
                base = I18n.t("按" + strategyLabel(item.destination) + "匹配内嵌 JAR，整包替换",
                        "Matched embedded JAR by " + strategyLabel(item.destination) + "; whole-JAR replacement");
                if ("conflict".equals(item.type)) base += I18n.t("（已手动选择落点）", " (destination chosen manually)");
            }
        } else if ("merge-jar".equals(item.action)) {
            if (item.unresolved()) {
                base = I18n.t("源 JAR 与目标 JAR 的名称及类集合重合度不匹配，请选择确认合并更新（保留目标原有条目）",
                        "Source JAR does not match the target JAR by name or class overlap; confirm the merge update (existing target entries are kept)");
            } else {
                String prefix = "conflict".equals(item.type)
                        ? I18n.t("已确认合并更新目标 JAR：", "Confirmed merge update of the target JAR: ")
                        : I18n.t("按" + strategyLabel(item.destination) + "匹配目标 JAR：",
                                "Matched target JAR by " + strategyLabel(item.destination) + ": ");
                base = prefix + I18n.t(
                        "更新 " + item.mergeReplaced + " 个已有条目、新增 " + item.mergeAdded + " 个条目，保留目标原有条目",
                        "update " + item.mergeReplaced + " existing entries and add " + item.mergeAdded
                                + " entries; existing target entries are kept");
            }
        } else {
            base = "";
        }
        if (item.unresolved()) {
            int signedCandidates = 0;
            for (Destination c : item.candidates) if (c.signed) signedCandidates++;
            if (signedCandidates > 0) {
                base += I18n.t("；其中 " + signedCandidates + " 个候选已签名，将被阻断",
                        "; " + signedCandidates + " of them are signed and will be blocked");
            }
        }
        if (item.blocked) base += I18n.t("；签名为阻断项，请先移除签名", "; signatures block execution; remove them first");
        return base;
    }

    private static List<Warning> versionWarnings(Plan plan, PlanItem item) {
        List<Warning> ws = new ArrayList<>();
        Integer src = item.sourceMajor;
        if (src == null || src <= 0) return ws;
        int targetMain = item.targetMainMajor == null ? 0 : item.targetMainMajor;
        boolean jar = "jar".equals(item.kind);
        String srcLabel = jar ? I18n.t("源 JAR 主流版本", "Source JAR main version") : I18n.t("源类", "Source class");
        String oldLabel = jar ? I18n.t("目标原 JAR 主流版本", "the original target JAR main version")
                : I18n.t("目标原类", "the original target class");
        Integer old = item.oldMajor;
        if (old != null && old > 0) {
            if (src > old) {
                ws.add(new Warning("UCVE_VS_OLD", "warning", I18n.t(
                        srcLabel + " " + Fs.majorLabel(src) + " 高于"
                                + oldLabel + " " + Fs.majorLabel(old) + "，运行期可能抛出 UnsupportedClassVersionError。",
                        srcLabel + " " + Fs.majorLabel(src) + " is higher than " + oldLabel + " " + Fs.majorLabel(old)
                                + "; UnsupportedClassVersionError may be thrown at runtime.")));
            } else if (src < old) {
                ws.add(new Warning("DOWNGRADE_VS_OLD", "downgrade", I18n.t(
                        srcLabel + " " + Fs.majorLabel(src) + " 低于"
                                + oldLabel + " " + Fs.majorLabel(old)
                                + "，属于字节码降级；请确认运行环境兼容，工具不重新编译、不改写字节码版本。",
                        srcLabel + " " + Fs.majorLabel(src) + " is lower than " + oldLabel + " " + Fs.majorLabel(old)
                                + "; this is a bytecode downgrade. Make sure the runtime environment is compatible; the tool does not recompile or rewrite the bytecode version.")));
            }
        }
        if (targetMain > 0 && (old == null || targetMain != old)) {
            if (src > targetMain) {
                ws.add(new Warning("UCVE_VS_TARGET", "warning", I18n.t(
                        srcLabel + " " + Fs.majorLabel(src)
                                + " 高于目标包主流版本 " + Fs.majorLabel(targetMain)
                                + "，运行期可能抛出 UnsupportedClassVersionError。",
                        srcLabel + " " + Fs.majorLabel(src)
                                + " is higher than the target package main version " + Fs.majorLabel(targetMain)
                                + "; UnsupportedClassVersionError may be thrown at runtime.")));
            } else if (src < targetMain) {
                ws.add(new Warning("DOWNGRADE_VS_TARGET", "downgrade", I18n.t(
                        srcLabel + " " + Fs.majorLabel(src)
                                + " 低于目标包主流版本 " + Fs.majorLabel(targetMain)
                                + "，属于字节码降级；请确认运行环境兼容，工具不重新编译、不改写字节码版本。",
                        srcLabel + " " + Fs.majorLabel(src)
                                + " is lower than the target package main version " + Fs.majorLabel(targetMain)
                                + "; this is a bytecode downgrade. Make sure the runtime environment is compatible; the tool does not recompile or rewrite the bytecode version.")));
            }
        }
        if (jar) {
            Integer srcMax = item.sourceMaxMajor;
            Integer oldMax = item.oldMaxMajor;
            if (srcMax != null && srcMax > 0) {
                boolean higherThanOld = oldMax != null && oldMax > 0 && srcMax > oldMax;
                boolean higherThanTarget = targetMain > 0 && srcMax > targetMain;
                boolean hasUcve = ws.stream().anyMatch(w -> w.code.startsWith("UCVE"));
                if ((higherThanOld || higherThanTarget) && !hasUcve) {
                    String msg = I18n.t(
                            "源 JAR 中存在 " + Fs.majorLabel(srcMax) + " 的类，高于"
                                    + (higherThanOld ? "目标原 JAR 最高 " + Fs.majorLabel(oldMax) : "目标包主流版本 " + Fs.majorLabel(targetMain))
                                    + "，运行期可能抛出 UnsupportedClassVersionError。",
                            "The source JAR contains classes at " + Fs.majorLabel(srcMax) + ", higher than "
                                    + (higherThanOld ? "the highest version in the original target JAR " + Fs.majorLabel(oldMax)
                                            : "the target package main version " + Fs.majorLabel(targetMain))
                                    + "; UnsupportedClassVersionError may be thrown at runtime.");
                    ws.add(new Warning("UCVE_MAX_JAR", "warning", msg));
                }
            }
        }
        return ws;
    }

    private LinkedHashMap<String, byte[]> loadOldFamily(Plan plan, Destination dest, String entryPath) throws IOException {
        String key = "nested-jar".equals(dest.container) ? dest.innerJarEntry : "@direct";
        LinkedHashMap<String, byte[]> classes = plan.containerClassCache.get(key);
        if (classes == null) {
            classes = new LinkedHashMap<>();
            if ("@direct".equals(key)) {
                try (ZipFile zip = new ZipFile(Path.of(plan.targetPath).toFile(), StandardCharsets.UTF_8)) {
                    var en = zip.entries();
                    while (en.hasMoreElements()) {
                        ZipEntry e = en.nextElement();
                        if (e.isDirectory() || !e.getName().endsWith(".class")) continue;
                        if ("war".equals(plan.target.kind) && !e.getName().startsWith(plan.target.directPrefix)) continue;
                        String rel = e.getName().substring(plan.target.directPrefix.length());
                        try (InputStream in = zip.getInputStream(e)) { classes.put(rel, in.readAllBytes()); }
                    }
                }
            } else {
                Archive a = loadNestedArchive(plan, key);
                for (ArchiveUtil.Item it : a.items) {
                    if (!it.directory && it.name.endsWith(".class")) classes.put(it.name, it.data);
                }
            }
            plan.containerClassCache.put(key, classes);
        }
        return familyMap(classes, entryPath);
    }

    private static Archive loadNestedArchive(Plan plan, String entryPath) throws IOException {
        Archive cached = plan.nestedArchiveCache.get(entryPath);
        if (cached != null) return cached;
        byte[] bytes;
        try (ZipFile zip = new ZipFile(Path.of(plan.targetPath).toFile(), StandardCharsets.UTF_8)) {
            ZipEntry e = zip.getEntry(entryPath);
            if (e == null) {
                throw new IOException(I18n.t("目标包中不存在内嵌 JAR: " + entryPath,
                        "Embedded JAR not found in the target package: " + entryPath));
            }
            try (InputStream in = zip.getInputStream(e)) { bytes = in.readAllBytes(); }
        }
        Archive a = ArchiveUtil.readArchive(bytes);
        plan.nestedArchiveCache.put(entryPath, a);
        return a;
    }

    private static Archive loadTargetArchive(Plan plan) throws IOException {
        if (plan.targetArchive == null) {
            plan.targetArchive = ArchiveUtil.readArchive(Path.of(plan.targetPath));
        }
        return plan.targetArchive;
    }

    static LinkedHashMap<String, byte[]> familyMap(Map<String, byte[]> classes, String entryPath) {
        int slash = entryPath.lastIndexOf('/');
        String dir = slash < 0 ? "" : entryPath.substring(0, slash + 1);
        String file = slash < 0 ? entryPath : entryPath.substring(slash + 1);
        String stem = file.endsWith(".class") ? file.substring(0, file.length() - 6) : file;
        int dollar = stem.indexOf('$');
        String base = dollar > 0 ? stem.substring(0, dollar) : stem;
        LinkedHashMap<String, byte[]> family = new LinkedHashMap<>();
        for (Map.Entry<String, byte[]> e : classes.entrySet()) {
            String p = e.getKey();
            if (!p.startsWith(dir)) continue;
            String rest = p.substring(dir.length());
            if (rest.indexOf('/') >= 0) continue;
            if (rest.equals(base + ".class") || (rest.startsWith(base + "$") && rest.endsWith(".class"))) {
                family.put(p, e.getValue());
            }
        }
        if (family.isEmpty() && classes.containsKey(entryPath)) family.put(entryPath, classes.get(entryPath));
        return family;
    }

    private static Destination copyDestination(Destination b) {
        Destination c = new Destination();
        c.candidateId = b.candidateId;
        c.label = b.label;
        c.display = b.display;
        c.container = b.container;
        c.containerLabel = b.containerLabel;
        c.innerJarEntry = b.innerJarEntry;
        c.innerJarName = b.innerJarName;
        c.entryPath = b.entryPath;
        c.strategy = b.strategy;
        c.score = b.score;
        c.oldMajor = b.oldMajor;
        c.oldMaxMajor = b.oldMaxMajor;
        c.oldJava = b.oldJava;
        c.oldDistribution = b.oldDistribution == null ? null : new LinkedHashMap<>(b.oldDistribution);
        c.signed = b.signed;
        c.signedFiles = new ArrayList<>(b.signedFiles);
        return c;
    }

    private static double jaccard(Set<String> a, Set<String> b) {
        if (a.isEmpty() && b.isEmpty()) return 0.0;
        int inter = 0;
        for (String s : a) if (b.contains(s)) inter++;
        int union = a.size() + b.size() - inter;
        return union == 0 ? 0.0 : (double) inter / union;
    }

    private static Integer positiveOrNull(int value) {
        return value > 0 ? value : null;
    }

    private static String javaOf(int major) {
        return ClassFileInfo.majorToJava(major);
    }

    static Map<String, Object> summary(Plan plan) {
        int hit = 0, conflict = 0, created = 0, unresolved = 0, blocked = 0, warnings = 0;
        for (PlanItem it : plan.items) {
            switch (it.type) {
                case "hit" -> hit++;
                case "conflict" -> conflict++;
                case "new" -> created++;
                default -> { }
            }
            if (it.unresolved()) unresolved++;
            if (it.blocked) blocked++;
            if (!it.warnings.isEmpty()) warnings++;
        }
        boolean canExecute = !plan.items.isEmpty() && unresolved == 0 && blocked == 0;
        Map<String, Object> s = new LinkedHashMap<>();
        s.put("total", plan.items.size());
        s.put("hit", hit);
        s.put("conflict", conflict);
        s.put("new", created);
        s.put("unresolved", unresolved);
        s.put("blocked", blocked);
        s.put("warnings", warnings);
        s.put("canExecute", canExecute);
        return s;
    }

    static Map<String, Object> planMap(Plan plan) {
        // Labels, hints and warnings follow the language of the current request.
        refreshAll(plan);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("planId", plan.id);
        m.put("targetPath", plan.targetPath);
        m.put("target", plan.target.toMap());
        m.put("targetSha256", plan.targetSha256);
        m.put("items", plan.items.stream().map(PlanItem::toMap).toList());
        m.put("summary", summary(plan));
        m.put("canExecute", Boolean.TRUE.equals(summary(plan).get("canExecute")));
        m.put("modes", List.of("patched", "overwrite"));
        m.put("snapshotDir", plan.tempDir.toString());
        m.put("executed", plan.executed);
        m.put("outputPath", plan.outputPath);
        return m;
    }
}
