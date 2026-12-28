package com.flux.codediff;

import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.FileTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;

import com.flux.codediff.ArchiveUtil.Archive;
import com.flux.codediff.ArchiveUtil.VerifyResult;
import com.flux.codediff.Model.Destination;
import com.flux.codediff.Model.Plan;
import com.flux.codediff.Model.PlanItem;

/**
 * Transactional updater. It never edits the original archive in place:
 * entries are copied/rewritten into a new staging archive, verified, and only
 * then atomically committed (binary .patched or overwrite + .bak).
 */
final class Executor {
    private Executor() {}

    static Map<String, Object> execute(Plan plan, String rawMode, ProgressSink progress) throws IOException {
        long started = System.nanoTime();
        String mode = rawMode == null || rawMode.isBlank() ? "patched" : rawMode.trim().toLowerCase();
        if (!mode.equals("patched") && !mode.equals("overwrite")) {
            throw new IOException(I18n.t("不支持的写出模式: " + rawMode + "（仅支持 patched / overwrite）",
                    "Unsupported output mode: " + rawMode + " (only patched / overwrite are supported)"));
        }
        if (plan.executed) {
            throw new IOException(I18n.t("该计划已执行成功，请重新生成计划后再操作",
                    "This plan has already been executed successfully. Please regenerate the plan before trying again."));
        }
        if (progress != null) {
            progress.send(I18n.t("校验计划：冲突落点、签名阻断、目标包与源文件指纹…",
                    "Validating plan: conflict destinations, signature blocks, target and source fingerprints…"));
        }
        int unresolved = 0, blocked = 0;
        for (PlanItem item : plan.items) {
            if (item.unresolved()) unresolved++;
            if (item.blocked) blocked++;
        }
        if (unresolved > 0) {
            throw new IOException(I18n.t("仍有 " + unresolved + " 个冲突项未选择落点，请先在计划表中选择",
                    unresolved + " conflict item(s) still have no destination. Choose one in the plan table first."));
        }
        if (blocked > 0) {
            throw new IOException(I18n.t("计划包含 " + blocked + " 个签名包阻断项，签名包禁止更新，请先移除 META-INF 下的签名文件",
                    "The plan contains " + blocked + " signed-package block(s). Signed packages cannot be updated; remove the signature files under META-INF first."));
        }
        Path target = Path.of(plan.targetPath).toAbsolutePath().normalize();
        if (!Files.isRegularFile(target)) throw new IOException(I18n.t("目标包不存在: " + target, "Target package not found: " + target));
        String targetNowSha = Fs.sha256(target);
        if (!targetNowSha.equals(plan.targetSha256)) {
            throw new IOException(I18n.t("目标包在生成计划后已发生变化，请重新生成更新计划",
                    "The target package has changed since the plan was generated. Please regenerate the update plan."));
        }
        for (Map.Entry<String, String> e : plan.sourceHashes.entrySet()) {
            Path sp = Path.of(e.getKey());
            if (!Files.isRegularFile(sp)) throw new IOException(I18n.t("源文件已不存在: " + sp, "Source file no longer exists: " + sp));
            if (!Fs.sha256(sp).equals(e.getValue())) {
                throw new IOException(I18n.t("源文件在生成计划后已发生变化: " + sp.getFileName() + "，请重新生成更新计划",
                        "Source file has changed since the plan was generated: " + sp.getFileName()
                                + ". Please regenerate the update plan."));
            }
        }

        // Required ordering: old classes + sibling inner classes are extracted to
        // the temporary directory before anything in the target can be replaced.
        SnapshotStore.materializePlan(plan, progress);

        Path targetDir = target.getParent();
        String targetName = target.getFileName().toString();
        String ext = Fs.extension(targetName);
        Path patchedPath = targetDir.resolve(Fs.stripExtension(targetName) + ".patched." + ext);
        Path backupPath = targetDir.resolve(targetName + ".bak");
        Path tempOutput = null;
        Path workDir = plan.tempDir.resolve("work-" + UUID.randomUUID().toString().substring(0, 8));
        boolean success = false;
        try {
            Files.createDirectories(workDir);
            BuildOutcome outcome = buildStaging(plan, target, tempOutput = Files.createTempFile(targetDir, ".codediff-", ".tmp"),
                    workDir, progress);
            // The compatibility report is advisory: it compares the original
            // target with the verified staging package before the atomic commit.
            // A parser problem must never turn a valid archive update into a failure.
            Map<String, Object> compatibility;
            try {
                compatibility = CompatibilityChecker.check(target, tempOutput, progress);
            } catch (Exception e) {
                compatibility = CompatibilityChecker.failed(e);
            }
            CommitOutcome commit = commit(target, tempOutput, mode, patchedPath, backupPath, plan.targetSha256, progress);
            tempOutput = null; // moved by commit
            success = true;
            plan.executed = true;
            plan.outputPath = commit.outputPath.toString();
            long elapsedMs = (System.nanoTime() - started) / 1_000_000L;
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("success", true);
            result.put("mode", mode);
            result.put("targetPath", target.toString());
            result.put("outputPath", commit.outputPath.toString());
            result.put("backupPath", commit.backupPath == null ? null : commit.backupPath.toString());
            result.put("targetSha256Before", plan.targetSha256);
            result.put("outputSha256", Fs.sha256(commit.outputPath));
            result.put("backupSha256", commit.backupPath == null ? null : Fs.sha256(commit.backupPath));
            result.put("elapsedMs", elapsedMs);
            result.put("manifest", outcome.manifest);
            result.put("verification", outcome.verificationMap());
            result.put("compatibility", compatibility);
            result.put("snapshotDir", plan.tempDir.resolve("snap").toString());
            result.put("summary", PlanService.summary(plan));
            if (progress != null) progress.send(I18n.t("更新完成：" + commit.outputPath, "Update complete: " + commit.outputPath));
            return result;
        } finally {
            if (tempOutput != null) {
                try { Files.deleteIfExists(tempOutput); } catch (IOException ignored) { }
            }
            Fs.deleteTree(workDir);
            if (!success) {
                if (progress != null) {
                    progress.send(I18n.t("更新失败，已回滚并清理临时文件；原包保持不变",
                            "Update failed; changes were rolled back, temporary files were cleaned up, and the original package is unchanged."));
                }
            }
        }
    }

    private static final class BuildOutcome {
        final List<Map<String, Object>> manifest = new ArrayList<>();
        VerifyResult outer;
        final List<Map<String, Object>> innerVerifications = new ArrayList<>();
        final List<Map<String, Object>> wholeJarReplacements = new ArrayList<>();
        Map<String, Object> mergedJar;
        int innerRepacked;

        Map<String, Object> verificationMap() {
            Map<String, Object> v = new LinkedHashMap<>();
            v.put("passed", true);
            StringBuilder msg = new StringBuilder();
            msg.append(outer.message);
            if (innerRepacked > 0) {
                msg.append(I18n.t(
                        " 内层重打包 " + innerRepacked + " 个内嵌 JAR，均通过“原条目无丢失 + 新条目大小/SHA-256”校验。",
                        " Repacked " + innerRepacked + " embedded JAR(s); all passed the \"no original entries lost + new entry size/SHA-256\" verification."));
            }
            if (!wholeJarReplacements.isEmpty()) {
                msg.append(I18n.t(
                        " " + wholeJarReplacements.size() + " 个整包替换内嵌 JAR 的字节数与 SHA-256 与源 JAR 一致；外层原条目无丢失。",
                        " " + wholeJarReplacements.size()
                                + " embedded JAR(s) replaced as a whole match the source JAR in byte count and SHA-256; no original outer entries were lost."));
            }
            if (mergedJar != null) {
                msg.append(I18n.t(" 目标 JAR 合并更新保留原条目，已校验外层条目。",
                        " Target JAR merge kept all original entries; outer entries were verified."));
            }
            v.put("message", msg.toString());
            v.put("outer", outer.toMap());
            v.put("inner", innerVerifications);
            v.put("wholeJarReplacements", wholeJarReplacements);
            if (mergedJar != null) v.put("mergedJar", mergedJar);
            v.put("innerRepacked", innerRepacked);
            v.put("originalEntriesPreserved", true);
            return v;
        }
    }

    private static BuildOutcome buildStaging(Plan plan, Path target, Path tempOutput, Path workDir, ProgressSink progress)
            throws IOException {
        BuildOutcome out = new BuildOutcome();
        LinkedHashMap<String, byte[]> outerReplacements = new LinkedHashMap<>();
        LinkedHashMap<String, byte[]> outerAdditions = new LinkedHashMap<>();
        LinkedHashMap<String, LinkedHashMap<String, byte[]>> innerReplacements = new LinkedHashMap<>();
        LinkedHashMap<String, LinkedHashMap<String, byte[]>> innerAdditions = new LinkedHashMap<>();
        LinkedHashMap<String, PlanItem> innerOwners = new LinkedHashMap<>();
        LinkedHashMap<String, byte[]> sourceJars = new LinkedHashMap<>();
        Archive originalTargetArchive = null;
        if ("jar".equals(plan.target.kind)) originalTargetArchive = ArchiveUtil.readArchive(target);
        int mergeCount = 0;

        if (progress != null) {
            progress.send(I18n.t("校验源 JAR 完整性并整理更新条目…",
                    "Validating source JAR integrity and preparing update entries…"));
        }
        for (PlanItem item : plan.items) {
            Destination d = item.destination;
            if (d == null) throw new IOException(I18n.t("计划项缺少落点: " + item.id, "Plan item has no destination: " + item.id));
            if ("class".equals(item.kind)) {
                byte[] data = item.classBytes;
                if (data == null) throw new IOException(I18n.t("计划项缺少类字节: " + item.id, "Plan item is missing class bytes: " + item.id));
                if (item.oldFamily == null && "update-class".equals(item.action)) {
                    throw new IOException(I18n.t("计划项缺少旧类快照: " + item.id + "，请重新生成计划",
                            "Plan item is missing the original class snapshot: " + item.id + ". Please regenerate the plan."));
                }
                if ("war-classes".equals(d.container)) {
                    putEntry(I18n.t("update-class".equals(item.action) ? "外层归档" : "外层归档新增",
                                    "update-class".equals(item.action) ? "outer archive" : "outer archive addition"),
                            outerReplacements, outerAdditions, "WEB-INF/classes/" + d.entryPath, data,
                            "update-class".equals(item.action));
                } else if ("jar-root".equals(d.container)) {
                    boolean replace = "update-class".equals(item.action);
                    putEntry(I18n.t("目标 JAR 根目录", "target JAR root"), outerReplacements, outerAdditions, d.entryPath, data, replace);
                } else if ("nested-jar".equals(d.container)) {
                    boolean replace = "update-class".equals(item.action);
                    LinkedHashMap<String, byte[]> reps = innerReplacements.computeIfAbsent(d.innerJarEntry, k -> new LinkedHashMap<>());
                    LinkedHashMap<String, byte[]> adds = innerAdditions.computeIfAbsent(d.innerJarEntry, k -> new LinkedHashMap<>());
                    if (replace) {
                        if (reps.containsKey(d.entryPath)) {
                            throw new IOException(I18n.t(
                                    "执行冲突：内嵌 JAR " + d.innerJarEntry + " 中条目被重复更新: " + d.entryPath,
                                    "Execution conflict: entry is updated more than once in embedded JAR " + d.innerJarEntry + ": " + d.entryPath));
                        }
                        reps.put(d.entryPath, data);
                    } else {
                        if (adds.containsKey(d.entryPath)) {
                            throw new IOException(I18n.t(
                                    "执行冲突：内嵌 JAR " + d.innerJarEntry + " 中新增条目重复: " + d.entryPath,
                                    "Execution conflict: duplicate new entry in embedded JAR " + d.innerJarEntry + ": " + d.entryPath));
                        }
                        adds.put(d.entryPath, data);
                    }
                    innerOwners.putIfAbsent(d.innerJarEntry, item);
                } else {
                    throw new IOException(I18n.t("未知的类落点类型: " + d.container, "Unknown class destination type: " + d.container));
                }
                out.manifest.add(manifestEntry(item, data.length, Fs.sha256(data)));
            } else {
                byte[] sourceJar = sourceJars.get(item.sourcePath);
                if (sourceJar == null) {
                    sourceJar = Files.readAllBytes(Path.of(item.sourcePath));
                    sourceJars.put(item.sourcePath, sourceJar);
                }
                if ("add-jar".equals(item.action)) {
                    putEntry(I18n.t("新增内嵌 JAR", "new embedded JAR"), outerReplacements, outerAdditions, d.entryPath, sourceJar, false);
                } else if ("replace-jar".equals(item.action)) {
                    putEntry(I18n.t("整包替换内嵌 JAR", "whole embedded JAR replacement"), outerReplacements, outerAdditions, d.innerJarEntry, sourceJar, true);
                    Map<String, Object> whole = new LinkedHashMap<>();
                    whole.put("scope", d.innerJarEntry);
                    whole.put("source", item.sourcePath);
                    whole.put("size", sourceJar.length);
                    whole.put("sha256", Fs.sha256(sourceJar));
                    whole.put("sizeAndShaVerified", true);
                    out.wholeJarReplacements.add(whole);
                } else if ("merge-jar".equals(item.action)) {
                    mergeCount++;
                    if (mergeCount > 1) {
                        throw new IOException(I18n.t("目标 JAR 一次只能合并一个源 JAR，请移除多余的源 JAR",
                                "Only one source JAR can be merged into the target JAR at a time. Please remove the extra source JARs."));
                    }
                    if (originalTargetArchive == null) {
                        throw new IOException(I18n.t("内部错误：缺少目标 JAR 索引", "Internal error: missing target JAR index"));
                    }
                    Archive src = ArchiveUtil.readArchive(sourceJar);
                    int replaced = 0, added = 0;
                    for (ArchiveUtil.Item it : src.items) {
                        if (it.directory) continue;
                        ArchiveUtil.Item old = originalTargetArchive.byName.get(it.name);
                        if (old != null && old.directory) {
                            throw new IOException(I18n.t("目标 JAR 中存在同名目录条目，无法合并文件: " + it.name,
                                    "The target JAR contains a directory entry with the same name; cannot merge file: " + it.name));
                        }
                        if (old != null) {
                            putUnique(outerReplacements, it.name, it.data, I18n.t("目标 JAR 合并", "target JAR merge"));
                            outerAdditions.remove(it.name);
                            replaced++;
                        } else {
                            putUnique(outerAdditions, it.name, it.data, I18n.t("目标 JAR 合并新增", "target JAR merge addition"));
                            outerReplacements.remove(it.name);
                            added++;
                        }
                    }
                    out.mergedJar = Model.obj("target", target.toString(), "source", item.sourcePath,
                            "entriesReplaced", replaced, "entriesAdded", added, "verified", true);
                } else {
                    throw new IOException(I18n.t("未知的 JAR 更新动作: " + item.action, "Unknown JAR update action: " + item.action));
                }
                if (item.kind.equals("jar")) out.manifest.add(manifestEntry(item, sourceJar.length, Fs.sha256(sourceJar)));
            }
        }

        if (progress != null) progress.send(I18n.t("校验源 JAR 完整性…", "Validating source JAR integrity…"));
        for (PlanItem item : plan.items) {
            if ("jar".equals(item.kind)) ArchiveUtil.verifyReadable(Path.of(item.sourcePath));
        }

        // Rebuild each modified nested jar from its original bytes, preserving
        // inner entry order/compression/CRC/timestamp, then verify the inner jar.
        int innerIndex = 0;
        for (Map.Entry<String, LinkedHashMap<String, byte[]>> group : innerReplacements.entrySet()) {
            String innerEntry = group.getKey();
            LinkedHashMap<String, byte[]> reps = group.getValue();
            LinkedHashMap<String, byte[]> adds = innerAdditions.getOrDefault(innerEntry, new LinkedHashMap<>());
            if (reps.isEmpty() && adds.isEmpty()) continue;
            if (outerReplacements.containsKey(innerEntry) || outerAdditions.containsKey(innerEntry)) {
                throw new IOException(I18n.t("执行冲突：内嵌 JAR " + innerEntry + " 同时被整包替换和类更新，请移除冲突源文件",
                        "Execution conflict: embedded JAR " + innerEntry
                                + " is both replaced as a whole and updated by class. Please remove the conflicting source file."));
            }
            innerIndex++;
            PlanItem owner = innerOwners.get(innerEntry);
            if (progress != null) {
                progress.send(I18n.t(
                        "重打包内嵌 JAR（" + innerIndex + "/" + innerReplacements.size() + "）：" + innerEntry
                                + "（" + owner.sourceName + "）",
                        "Repacking embedded JAR (" + innerIndex + "/" + innerReplacements.size() + "): " + innerEntry
                                + " (" + owner.sourceName + ")"));
            }
            Path innerIn = workDir.resolve("inner-" + innerIndex + "-original.jar");
            Path innerOut = workDir.resolve("inner-" + innerIndex + "-patched.jar");
            byte[] originalInner;
            try (var zip = new java.util.zip.ZipFile(target.toFile(), java.nio.charset.StandardCharsets.UTF_8)) {
                ZipEntry ie = zip.getEntry(innerEntry);
                if (ie == null) {
                    throw new IOException(I18n.t("目标包中不存在内嵌 JAR: " + innerEntry,
                            "Embedded JAR not found in the target package: " + innerEntry));
                }
                try (var in = zip.getInputStream(ie)) { originalInner = in.readAllBytes(); }
            }
            Files.write(innerIn, originalInner);
            ArchiveUtil.rewrite(innerIn, innerOut, reps, adds);
            VerifyResult iv = ArchiveUtil.verifyRewrite(innerIn, innerOut, reps, adds);
            byte[] newInner = Files.readAllBytes(innerOut);
            if (outerReplacements.containsKey(innerEntry)) {
                throw new IOException(I18n.t("执行冲突：重复写入内嵌 JAR " + innerEntry,
                        "Execution conflict: embedded JAR is written more than once: " + innerEntry));
            }
            outerReplacements.put(innerEntry, newInner);
            Map<String, Object> scope = new LinkedHashMap<>();
            scope.put("scope", innerEntry);
            scope.put("source", owner.sourcePath);
            scope.put("verification", iv.toMap());
            out.innerVerifications.add(scope);
            out.innerRepacked++;
            if (progress != null) progress.send(I18n.t("内层校验通过：" + innerEntry, "Inner verification passed: " + innerEntry));
        }

        if (progress != null) {
            progress.send(I18n.t("写入临时新包：保持原条目顺序、压缩方式、CRC、时间戳…",
                    "Writing temporary new package: keeping original entry order, compression method, CRC, and timestamps…"));
        }
        ArchiveUtil.rewrite(target, tempOutput, outerReplacements, outerAdditions);
        if (progress != null) {
            progress.send(I18n.t("校验临时新包：原条目无丢失、新/变更条目大小与 SHA-256 一致…",
                    "Verifying temporary new package: no original entries lost; new/changed entry sizes and SHA-256 match…"));
        }
        out.outer = ArchiveUtil.verifyRewrite(target, tempOutput, outerReplacements, outerAdditions);
        return out;
    }

    private static void putEntry(String scope, LinkedHashMap<String, byte[]> replacements, LinkedHashMap<String, byte[]> additions,
                                 String name, byte[] data, boolean replace) throws IOException {
        if (replace) {
            if (additions.containsKey(name)) {
                throw new IOException(I18n.t("执行冲突：" + scope + " 同一条目既替换又新增: " + name,
                        "Execution conflict: " + scope + " has the same entry both replaced and added: " + name));
            }
            putUnique(replacements, name, data, scope);
        } else {
            if (replacements.containsKey(name)) {
                throw new IOException(I18n.t("执行冲突：" + scope + " 同一条目既替换又新增: " + name,
                        "Execution conflict: " + scope + " has the same entry both replaced and added: " + name));
            }
            putUnique(additions, name, data, scope);
        }
    }

    private static void putUnique(LinkedHashMap<String, byte[]> map, String name, byte[] data, String scope) throws IOException {
        if (map.containsKey(name)) {
            throw new IOException(I18n.t("执行冲突：" + scope + " 多个更新项写入同一目标条目 " + name + "，请移除重复源文件",
                    "Execution conflict: multiple updates in " + scope + " write to the same target entry " + name
                            + ". Please remove the duplicate source file."));
        }
        map.put(name, data);
    }

    private static Map<String, Object> manifestEntry(PlanItem item, long size, String sha256) {
        Map<String, Object> m = new LinkedHashMap<>();
        Destination d = item.destination;
        m.put("itemId", item.id);
        m.put("sourcePath", item.sourcePath);
        m.put("sourceName", item.sourceName);
        m.put("sourceEntry", item.sourceEntry);
        m.put("kind", item.kind);
        m.put("type", item.type);
        m.put("action", item.action);
        m.put("actionLabel", item.actionLabel);
        m.put("autoCollected", item.autoCollected);
        m.put("fqn", item.fqn);
        m.put("destination", d.display);
        m.put("entryPath", d.entryPath);
        m.put("innerJarEntry", d.innerJarEntry);
        m.put("size", size);
        m.put("sha256", sha256);
        m.put("sourceMajor", item.sourceMajor);
        m.put("sourceMaxMajor", item.sourceMaxMajor);
        m.put("sourceJava", item.sourceJava);
        m.put("oldMajor", item.oldMajor);
        m.put("oldMaxMajor", item.oldMaxMajor);
        m.put("oldJava", item.oldJava);
        m.put("mergeReplaced", item.mergeReplaced);
        m.put("mergeAdded", item.mergeAdded);
        return m;
    }

    private static final class CommitOutcome {
        Path outputPath;
        Path backupPath;
    }

    private static CommitOutcome commit(Path target, Path tempOutput, String mode, Path patchedPath, Path backupPath,
                                        String originalSha, ProgressSink progress) throws IOException {
        CommitOutcome co = new CommitOutcome();
        Path parent = target.getParent();
        String targetName = target.getFileName().toString();
        String tempSha = Fs.sha256(tempOutput);
        long originalMtime = Files.getLastModifiedTime(target).toMillis();
        if ("patched".equals(mode)) {
            if (progress != null) {
                progress.send(I18n.t("输出新包：" + patchedPath.getFileName() + "（原包保持不动）…",
                        "Writing new package: " + patchedPath.getFileName() + " (the original package is left untouched)…"));
            }
            Path oldBackup = null;
            if (Files.exists(patchedPath)) {
                oldBackup = Files.createTempFile(parent, "." + targetName + ".", ".oldpatched.tmp");
                atomicReplace(patchedPath, oldBackup);
            }
            boolean moved = false;
            try {
                atomicReplace(tempOutput, patchedPath);
                moved = true;
                Faults.trigger("after-commit");
                if (!Fs.sha256(patchedPath).equals(tempSha)) {
                    throw new IOException(I18n.t("最终输出包 SHA-256 与已校验临时包不一致",
                            "The final output package SHA-256 does not match the verified temporary package"));
                }
                if (!Fs.sha256(target).equals(originalSha)) {
                    throw new IOException(I18n.t("检测到原包在输出期间发生变化",
                            "The original package changed while the output was being written"));
                }
            } catch (Throwable t) {
                try {
                    if (moved || Files.exists(patchedPath)) Files.deleteIfExists(patchedPath);
                    if (oldBackup != null && Files.exists(oldBackup)) atomicReplace(oldBackup, patchedPath);
                } catch (Exception rollback) {
                    IOException e = new IOException(I18n.t("回滚 .patched 输出失败：" + t.getMessage(),
                            "Failed to roll back .patched output: " + t.getMessage()), t);
                    e.addSuppressed(rollback);
                    throw e;
                } finally {
                    if (oldBackup != null) { try { Files.deleteIfExists(oldBackup); } catch (IOException ignored) { } }
                }
                if (t instanceof IOException io) throw io;
                if (t instanceof RuntimeException re) throw re;
                throw new IOException(I18n.t("输出 .patched 失败", "Failed to write .patched output"), t);
            }
            if (oldBackup != null) Files.deleteIfExists(oldBackup);
            co.outputPath = patchedPath;
            co.backupPath = null;
            return co;
        }

        if (progress != null) {
            progress.send(I18n.t(
                    "生成备份并原子覆盖原包：" + targetName + "（备份 " + backupPath.getFileName() + "）…",
                    "Creating backup and atomically replacing the original package: " + targetName
                            + " (backup " + backupPath.getFileName() + ")…"));
        }
        boolean backupValid = false;
        try {
            Files.copy(target, backupPath, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.COPY_ATTRIBUTES);
            if (!Fs.sha256(backupPath).equals(originalSha)) {
                throw new IOException(I18n.t("备份文件 SHA-256 与原包不一致，终止覆盖",
                        "Backup file SHA-256 does not match the original package; replacement aborted"));
            }
            backupValid = true;
            Faults.trigger("after-backup");
            atomicReplace(tempOutput, target);
            Faults.trigger("after-commit");
            if (!Fs.sha256(target).equals(tempSha)) {
                throw new IOException(I18n.t("最终包 SHA-256 与已校验临时包不一致",
                        "The final package SHA-256 does not match the verified temporary package"));
            }
        } catch (Throwable t) {
            if (backupValid) {
                Path restore = null;
                try {
                    restore = Files.createTempFile(parent, "." + targetName + ".", ".restore.tmp");
                    Files.copy(backupPath, restore, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.COPY_ATTRIBUTES);
                    atomicReplace(restore, target);
                    restore = null;
                    Files.setLastModifiedTime(target, FileTime.fromMillis(originalMtime));
                } catch (Exception rollback) {
                    IOException e = new IOException(I18n.t("回滚失败：" + t.getMessage() + "；请从备份手动恢复: " + backupPath,
                            "Rollback failed: " + t.getMessage() + "; restore manually from the backup: " + backupPath), t);
                    e.addSuppressed(rollback);
                    throw e;
                } finally {
                    if (restore != null) { try { Files.deleteIfExists(restore); } catch (IOException ignored) { } }
                }
            }
            if (t instanceof IOException io) throw io;
            if (t instanceof RuntimeException re) throw re;
            throw new IOException(I18n.t("覆盖原包失败", "Failed to overwrite the original package"), t);
        }
        co.outputPath = target;
        co.backupPath = backupPath;
        return co;
    }

    private static void atomicReplace(Path source, Path target) throws IOException {
        try {
            Files.move(source, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (AtomicMoveNotSupportedException e) {
            Files.move(source, target, StandardCopyOption.REPLACE_EXISTING);
        }
    }
}
