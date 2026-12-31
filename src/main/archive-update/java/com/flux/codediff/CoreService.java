package com.flux.codediff;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

import com.flux.codediff.Model.Plan;
import com.flux.codediff.Model.PlanItem;

/** Command dispatcher for the JSON-Lines sidecar (no HTTP, no UI code). */
final class CoreService {
    private final PlanService planner = new PlanService();
    private final Decompiler decompiler = new Decompiler();
    private final JarCompare jarCompare = new JarCompare();
    private final ArchiveBrowser archiveBrowser = new ArchiveBrowser();
    private final LinkedHashMap<String, Plan> plans = new LinkedHashMap<>();

    Object handle(String cmd, Map<String, Object> args, ProgressSink progress) throws IOException {
        // Safety net for callers other than Main: every request selects its own
        // language, and a missing/unknown value falls back to Chinese.
        I18n.set(Json.str(args, "lang"));
        return switch (cmd) {
            case "ping" -> ping();
            case "browser-open" -> archiveBrowser.open(args);
            case "browser-children" -> archiveBrowser.children(args, progress);
            case "browser-classes" -> archiveBrowser.classes(args, progress);
            case "browser-view" -> archiveBrowser.view(args, progress);
            case "browser-copy-path" -> archiveBrowser.copyPath(args);
            case "browser-release" -> archiveBrowser.release(Json.str(args,"browserId"));
            case "validate-jar" -> jarCompare.validate(args);
            case "compare-jars" -> jarCompare.compare(args, progress);
            case "compare-jar-file" -> jarCompare.diff(args, progress);
            case "release-comparison" -> jarCompare.release(Json.str(args,"comparisonId"));
            case "release-plan" -> releasePlan(args);
            case "jdks" -> jdks();
            case "analyze-sources" -> analyzeSources(args, progress);
            case "analyze-target" -> analyzeTarget(args, progress);
            case "plan" -> plan(args, progress);
            case "select-candidate" -> selectCandidate(args, progress);
            case "relabel-plan" -> relabelPlan(args);
            case "execute" -> execute(args, progress);
            case "diff" -> diff(args, progress);
            default -> throw new IllegalArgumentException(I18n.t("未知命令: " + cmd, "Unknown command: " + cmd));
        };
    }

    private Object releasePlan(Map<String, Object> args) throws IOException {
        Plan plan = plans.remove(Json.str(args, "planId"));
        if (plan != null) Fs.deleteTree(plan.tempDir);
        return true;
    }

    private Map<String, Object> ping() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", "CodeDiff Core");
        m.put("version", "1.0.0");
        m.put("protocol", 1);
        m.put("javaVersion", System.getProperty("java.version"));
        m.put("javaHome", System.getProperty("java.home"));
        m.put("cfr", decompiler.cfrStatus().toMap());
        m.put("tempRoot", Fs.tempRoot().toString());
        return m;
    }

    private Map<String, Object> jdks() {
        List<Fs.Jdk> list = Fs.detectJdks();
        List<Object> items = new ArrayList<>();
        for (Fs.Jdk j : list) items.add(j.toMap());
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("jdks", items);
        m.put("recommended", list.isEmpty() ? null : list.get(0).home);
        m.put("minFallbackMajor", 17);
        return m;
    }

    private Map<String, Object> analyzeSources(Map<String, Object> args, ProgressSink progress) throws IOException {
        List<String> paths = stringList(args.get("sources"), "sources");
        List<Model.SourceUnit> units = Inspector.analyzeSources(paths, progress);
        List<Object> list = new ArrayList<>();
        for (Model.SourceUnit u : units) list.add(u.toMap());
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("sources", list);
        return m;
    }

    private Map<String, Object> analyzeTarget(Map<String, Object> args, ProgressSink progress) throws IOException {
        String path = Json.str(args, "path");
        Model.TargetInfo t = Inspector.analyzeTarget(path, progress);
        return t.toMap();
    }

    private Map<String, Object> plan(Map<String, Object> args, ProgressSink progress) throws IOException {
        List<String> sources = stringList(args.get("sources"), "sources");
        String target = Json.str(args, "target");
        Plan plan = planner.create(sources, target, progress);
        remember(plan);
        return PlanService.planMap(plan);
    }

    private void remember(Plan plan) {
        plans.put(plan.id, plan);
        if (plans.size() > 40) {
            var it = plans.entrySet().iterator();
            if (it.hasNext()) { it.next(); it.remove(); }
        }
    }

    private Plan requirePlan(Map<String, Object> args) throws IOException {
        String id = Json.str(args, "planId");
        if (id == null || id.isBlank()) throw new IOException(I18n.t("缺少 planId", "Missing planId"));
        Plan p = plans.get(id);
        if (p == null) {
            throw new IOException(I18n.t("更新计划不存在或已过期，请重新生成计划",
                    "The update plan no longer exists or has expired. Please regenerate the plan."));
        }
        return p;
    }

    private Map<String, Object> selectCandidate(Map<String, Object> args, ProgressSink progress) throws IOException {
        Plan plan = requirePlan(args);
        String itemId = Json.str(args, "itemId");
        String candidateId = Json.str(args, "candidateId");
        if (itemId == null || itemId.isBlank()) throw new IOException(I18n.t("缺少 itemId", "Missing itemId"));
        if (candidateId == null || candidateId.isBlank()) throw new IOException(I18n.t("缺少 candidateId", "Missing candidateId"));
        planner.selectCandidate(plan, itemId, candidateId, progress);
        return PlanService.planMap(plan);
    }

    /**
     * Re-renders labels, hints and warnings of an existing plan in the
     * language of this request without rebuilding it or losing selections.
     */
    private Map<String, Object> relabelPlan(Map<String, Object> args) throws IOException {
        Plan plan = requirePlan(args);
        return PlanService.planMap(plan);
    }

    private Map<String, Object> execute(Map<String, Object> args, ProgressSink progress) throws IOException {
        Plan plan = requirePlan(args);
        // Labels stored on plan items are rendered in the language of this request.
        PlanService.refreshAll(plan);
        return Executor.execute(plan, Json.str(args, "mode", "patched"), progress);
    }

    private Map<String, Object> diff(Map<String, Object> args, ProgressSink progress) throws IOException {
        Plan plan = requirePlan(args);
        String itemId = Json.str(args, "itemId");
        String selectedJdk = Json.str(args, "jdkHome");
        if (itemId == null || itemId.isBlank()) throw new IOException(I18n.t("缺少 itemId", "Missing itemId"));
        PlanItem item = plan.byId.get(itemId);
        if (item == null) throw new IOException(I18n.t("计划项不存在: " + itemId, "Plan item not found: " + itemId));
        if (item.unresolved()) {
            throw new IOException(I18n.t("请先为该冲突项选择落点，再查看差异",
                    "Choose a destination for this conflict item before viewing the diff."));
        }
        if (!item.diffable) throw new IOException(I18n.t("该计划项当前不可查看差异", "The diff is not available for this plan item."));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("planId", plan.id);
        out.put("itemId", item.id);
        out.put("kind", item.kind);
        out.put("notice", I18n.t("反编译结果仅供审阅", "Decompiled output is for review only"));
        out.put("oldMajor", item.oldMajor);
        out.put("newMajor", item.sourceMajor);
        out.put("selectedJdkHome", selectedJdk);

        String oldText;
        String newText;
        String engine;
        String oldEngine;
        String newEngine;
        String fallbackReason = null;
        boolean fallback = false;
        Map<String, Object> jdkMap = null;
        String language;
        String title;
        String oldTitle;
        String newTitle;

        if ("class".equals(item.kind)) {
            SnapshotStore.Paths paths = SnapshotStore.materializeItem(plan, item);
            List<Fs.Jdk> jdks = Fs.detectJdks();
            Decompiler.Result newRes = decompiler.decompile(paths.newFile, paths.newRoot, item.fqn,
                    item.sourceMajor, selectedJdk, jdks, progress);
            Decompiler.Result oldRes = null;
            if (paths.hasOld) {
                oldRes = decompiler.decompile(paths.oldFile, paths.oldRoot, item.fqn,
                        item.oldMajor == null ? item.sourceMajor : item.oldMajor, selectedJdk, jdks, progress);
            }
            oldText = oldRes == null ? "" : oldRes.text;
            newText = newRes.text;
            oldEngine = oldRes == null ? null : oldRes.engine;
            newEngine = newRes.engine;
            if (oldEngine == null) engine = newEngine;
            else engine = oldEngine.equals(newEngine) ? oldEngine : oldEngine + " → " + newEngine;
            LinkedHashSet<String> reasons = new LinkedHashSet<>();
            if (oldRes != null && oldRes.fallbackReason != null) reasons.add(oldRes.fallbackReason);
            if (newRes.fallbackReason != null) reasons.add(newRes.fallbackReason);
            fallback = !reasons.isEmpty();
            fallbackReason = reasons.isEmpty() ? null : String.join(I18n.t("；", "; "), reasons);
            Fs.Jdk usedJdk = newRes.javapJdk != null ? newRes.javapJdk : (oldRes == null ? null : oldRes.javapJdk);
            if (usedJdk != null) jdkMap = usedJdk.toMap();
            language = "java";
            title = item.fqn;
            oldTitle = paths.hasOld
                    ? I18n.t("原类 · ", "Original class · ") + item.destination.display
                    : I18n.t("（目标包中不存在该类）", "(Class not present in the target package)");
            newTitle = I18n.t("新类 · ", "New class · ") + item.sourceName
                    + (item.sourceEntry == null ? "" : " / " + item.sourceEntry);
            out.put("hasOld", paths.hasOld);
            out.put("oldTitle", oldTitle);
            out.put("newTitle", newTitle);
        } else {
            // Render the manifest from its entry summaries so the diff follows
            // the language of this request, not the language used when planning.
            oldText = item.oldManifestEntries == null ? "" : ArchiveUtil.manifestText(item.oldManifestEntries);
            newText = item.newManifestEntries == null ? "" : ArchiveUtil.manifestText(item.newManifestEntries);
            oldEngine = oldText.isEmpty() ? null : I18n.t("JAR 条目清单", "JAR entry manifest");
            newEngine = I18n.t("JAR 条目清单", "JAR entry manifest");
            engine = oldEngine == null ? newEngine : (oldEngine.equals(newEngine) ? oldEngine : oldEngine + " → " + newEngine);
            language = "plaintext";
            title = item.sourceName;
            if ("replace-jar".equals(item.action)) {
                oldTitle = I18n.t("原内嵌 JAR · ", "Original embedded JAR · ") + item.destination.display;
                newTitle = I18n.t("源 JAR · ", "Source JAR · ") + item.sourceName;
            } else if ("merge-jar".equals(item.action)) {
                oldTitle = I18n.t("原目标 JAR · ", "Original target JAR · ") + plan.target.name;
                newTitle = I18n.t("合并后 · ", "Merged · ") + plan.target.name
                        + I18n.t("（源 " + item.sourceName + "）", " (source " + item.sourceName + ")");
            } else {
                oldTitle = I18n.t("（目标包中不存在该内嵌 JAR）", "(Embedded JAR not present in the target package)");
                newTitle = I18n.t("新增内嵌 JAR · ", "New embedded JAR · ") + item.destination.display;
            }
            out.put("hasOld", !oldText.isEmpty());
            out.put("oldTitle", oldTitle);
            out.put("newTitle", newTitle);
        }

        LineDiff.Stats stats = LineDiff.stats(oldText, newText);
        Map<String, Object> statsMap = new LinkedHashMap<>();
        statsMap.put("added", stats.added());
        statsMap.put("removed", stats.removed());
        statsMap.put("modified", stats.modified());
        out.put("title", title);
        out.put("oldText", oldText);
        out.put("newText", newText);
        out.put("engine", engine);
        out.put("oldEngine", oldEngine);
        out.put("newEngine", newEngine);
        out.put("fallback", fallback);
        out.put("fallbackReason", fallbackReason);
        out.put("jdk", jdkMap);
        out.put("language", language);
        out.put("stats", statsMap);
        out.put("oldJava", item.oldJava);
        out.put("newJava", item.sourceJava);
        return out;
    }

    private static List<String> stringList(Object value, String what) throws IOException {
        List<Object> raw;
        try {
            raw = Json.asArray(value, what);
        } catch (IllegalArgumentException e) {
            throw new IOException(e.getMessage(), e);
        }
        List<String> list = new ArrayList<>();
        for (Object o : raw) if (o != null) list.add(String.valueOf(o));
        return list;
    }
}
