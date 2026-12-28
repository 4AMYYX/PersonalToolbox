package com.flux.codediff;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;

import com.flux.codediff.Model.Plan;
import com.flux.codediff.Model.PlanItem;

/**
 * Extracts old classes (and same-directory Outer$* siblings) plus new classes
 * into the plan's temporary directory. Diffs after an overwrite read these
 * snapshots, never the already replaced target package.
 */
final class SnapshotStore {
    private SnapshotStore() {}

    static final class Paths {
        Path oldRoot;
        Path newRoot;
        Path oldFile;
        Path newFile;
        boolean hasOld;
    }

    static Paths materializeItem(Plan plan, PlanItem item) throws IOException {
        if (!"class".equals(item.kind)) {
            throw new IOException(I18n.t("仅类更新项支持反编译差异: " + item.id,
                    "Only class update items support decompiled diffs: " + item.id));
        }
        if (item.selectedCandidateId == null) {
            throw new IOException(I18n.t("请先为冲突项选择落点", "Choose a destination for the conflict item first."));
        }
        Path base = plan.tempDir.resolve("snap").resolve(item.id);
        Path oldRoot = base.resolve("old");
        Path newRoot = base.resolve("new");
        Files.createDirectories(oldRoot);
        Files.createDirectories(newRoot);
        String entryPath = item.destination != null ? item.destination.entryPath : item.sourceEntry;

        Paths p = new Paths();
        p.oldRoot = oldRoot;
        p.newRoot = newRoot;
        boolean hasOld = item.oldFamily != null && item.oldBytes != null;
        p.hasOld = hasOld;
        if (hasOld) {
            writeFamily(oldRoot, item.oldFamily, "旧类");
            Path of = Fs.resolveSafe(oldRoot, entryPath);
            if (!Files.isRegularFile(of)) {
                throw new IOException(I18n.t("旧类快照缺失: " + entryPath, "Original class snapshot is missing: " + entryPath));
            }
            p.oldFile = of;
        }
        if (item.newFamily == null) {
            throw new IOException(I18n.t("新增类字节缺失: " + item.id, "New class bytes are missing: " + item.id));
        }
        writeFamily(newRoot, item.newFamily, "新类");
        Path nf = Fs.resolveSafe(newRoot, entryPath);
        if (!Files.isRegularFile(nf)) {
            throw new IOException(I18n.t("新类快照缺失: " + entryPath, "New class snapshot is missing: " + entryPath));
        }
        p.newFile = nf;
        return p;
    }

    private static void writeFamily(Path root, LinkedHashMap<String, byte[]> family, String label) throws IOException {
        for (Map.Entry<String, byte[]> e : family.entrySet()) {
            Path target = Fs.resolveSafe(root, e.getKey());
            Files.createDirectories(target.getParent());
            Files.write(target, e.getValue());
        }
    }

    static void materializePlan(Plan plan, ProgressSink progress) throws IOException {
        if (progress != null) {
            progress.send(I18n.t("准备差异快照：解压旧类及其同目录兄弟内部类（Outer$*.class）…",
                    "Preparing diff snapshots: extracting original classes and sibling inner classes from the same directory (Outer$*.class)…"));
        }
        int n = 0;
        for (PlanItem item : plan.items) {
            if (!"class".equals(item.kind)) continue;
            if (item.selectedCandidateId == null) continue;
            materializeItem(plan, item);
            n++;
        }
        if (progress != null) {
            progress.send(I18n.t("差异快照已保存到临时目录（" + n + " 项），后续覆盖原包仍可查看差异",
                    "Diff snapshots saved to the temporary directory (" + n
                            + " items); diffs remain available after the original package is overwritten"));
        }
    }
}
