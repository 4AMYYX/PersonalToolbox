package com.flux.codediff;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Plain data model shared by the inspector, planner, executor and JSON layer. */
final class Model {
    private Model() {}

    static Map<String, Object> obj(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put(String.valueOf(kv[i]), kv[i + 1]);
        return m;
    }

    static final class ClassMeta {
        String path;
        String name;
        String entryPath;
        String fqn;
        String packagePath;
        String packageName;
        String simpleName;
        String outerFqn;
        String javaVersion;
        boolean inner;
        boolean autoCollected;
        int major;
        int minor;
        long size;
        String sha256;

        Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            if (path != null) m.put("path", path);
            if (name != null) m.put("name", name);
            m.put("entryPath", entryPath);
            m.put("fqn", fqn);
            m.put("packagePath", packagePath);
            m.put("packageName", packageName);
            m.put("simpleName", simpleName);
            m.put("outerFqn", outerFqn);
            m.put("inner", inner);
            m.put("autoCollected", autoCollected);
            m.put("major", major);
            m.put("minor", minor);
            m.put("javaVersion", javaVersion);
            m.put("size", size);
            m.put("sha256", sha256);
            return m;
        }
    }

    static final class SourceUnit {
        String path;
        String name;
        String kind;
        long size;
        String sha256;
        ClassMeta main;
        List<ClassMeta> autoSiblings = new ArrayList<>();
        List<ClassMeta> classes = new ArrayList<>();
        LinkedHashMap<String, byte[]> classBytes;
        byte[] archiveBytes;
        int classCount;
        int mainMajor;
        int maxMajor;
        Map<String, Integer> majorDistribution = new LinkedHashMap<>();
        boolean signed;
        List<String> signatureFiles = new ArrayList<>();
        List<Map<String, Object>> warnings = new ArrayList<>();

        Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("path", path);
            m.put("name", name);
            m.put("kind", kind);
            m.put("size", size);
            m.put("sha256", sha256);
            m.put("classCount", classCount);
            m.put("mainMajor", mainMajor);
            m.put("maxMajor", maxMajor);
            m.put("majorDistribution", majorDistribution);
            m.put("warnings", warnings);
            if ("class".equals(kind)) {
                m.put("class", main.toMap());
                List<Object> autos = new ArrayList<>();
                for (ClassMeta c : autoSiblings) autos.add(c.toMap());
                m.put("autoSiblings", autos);
            } else {
                m.put("signed", signed);
                m.put("signatureFiles", signatureFiles);
                List<Object> cs = new ArrayList<>();
                for (ClassMeta c : classes) cs.add(c.toMap());
                m.put("classes", cs);
            }
            return m;
        }
    }

    static final class SigDetail {
        String location;
        List<String> files = new ArrayList<>();

        Map<String, Object> toMap() {
            return obj("location", location, "files", files);
        }
    }

    static final class NestedJarInfo {
        String entryPath;
        String name;
        long size;
        int classCount;
        int mainMajor;
        int maxMajor;
        boolean signed;
        List<String> signatureFiles = new ArrayList<>();
        String error;
        Map<String, Integer> majorDistribution = new LinkedHashMap<>();
        LinkedHashMap<String, Integer> classMajors = new LinkedHashMap<>();

        Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("entryPath", entryPath);
            m.put("name", name);
            m.put("size", size);
            m.put("classCount", classCount);
            m.put("mainMajor", mainMajor);
            m.put("maxMajor", maxMajor);
            m.put("majorDistribution", majorDistribution);
            m.put("signed", signed);
            m.put("signatureFiles", signatureFiles);
            if (error != null) m.put("error", error);
            return m;
        }
    }

    static final class TargetInfo {
        String path;
        String name;
        String kind;
        String sha256;
        long size;
        int entryCount;
        int classCount;
        int mainMajor;
        int maxMajor;
        Map<String, Integer> majorDistribution = new LinkedHashMap<>();
        String directPrefix = "";
        LinkedHashMap<String, Integer> directClassMajors = new LinkedHashMap<>();
        List<NestedJarInfo> nestedJars = new ArrayList<>();
        boolean signed;
        boolean topSigned;
        List<String> topSignatureFiles = new ArrayList<>();
        List<SigDetail> signatureDetails = new ArrayList<>();

        Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("path", path);
            m.put("name", name);
            m.put("kind", kind);
            m.put("sha256", sha256);
            m.put("size", size);
            m.put("entryCount", entryCount);
            m.put("classCount", classCount);
            m.put("mainMajor", mainMajor);
            m.put("maxMajor", maxMajor);
            m.put("majorDistribution", majorDistribution);
            m.put("direct", obj(
                    "classCount", directClassMajors.size(),
                    "majorDistribution", distributionOfValues(directClassMajors),
                    "prefix", directPrefix));
            List<Object> jars = new ArrayList<>();
            for (NestedJarInfo j : nestedJars) jars.add(j.toMap());
            m.put("nestedJars", jars);
            List<Object> details = new ArrayList<>();
            for (SigDetail d : signatureDetails) details.add(d.toMap());
            m.put("signature", obj(
                    "signed", signed,
                    "topSigned", topSigned,
                    "topFiles", topSignatureFiles,
                    "details", details));
            return m;
        }
    }

    static final class Destination {
        String candidateId;
        String label;
        String display;
        String container;
        String containerLabel;
        String innerJarEntry;
        String innerJarName;
        String entryPath;
        String strategy;
        Double score;
        Integer oldMajor;
        Integer oldMaxMajor;
        String oldJava;
        Map<String, Integer> oldDistribution;
        boolean signed;
        List<String> signedFiles = new ArrayList<>();

        Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("candidateId", candidateId);
            m.put("label", label);
            m.put("display", display);
            m.put("container", container);
            m.put("containerLabel", containerLabel);
            m.put("innerJarEntry", innerJarEntry);
            m.put("innerJarName", innerJarName);
            m.put("entryPath", entryPath);
            m.put("strategy", strategy);
            m.put("score", score);
            m.put("oldMajor", oldMajor);
            m.put("oldMaxMajor", oldMaxMajor);
            m.put("oldJava", oldJava);
            m.put("oldDistribution", oldDistribution);
            m.put("signed", signed);
            m.put("signedFiles", signedFiles);
            return m;
        }
    }

    static final class Warning {
        String code;
        String level;
        String message;

        Warning(String code, String level, String message) {
            this.code = code;
            this.level = level;
            this.message = message;
        }

        Map<String, Object> toMap() {
            return obj("code", code, "level", level, "message", message);
        }
    }

    static final class PlanItem {
        String id;
        String type;           // hit | conflict | new
        String kind;           // class | jar
        String action;         // update-class | add-class | replace-jar | add-jar | merge-jar
        String actionLabel;
        String sourcePath;
        String sourceName;
        String sourceEntry;
        boolean autoCollected;
        String fqn;
        String packagePath;
        String packageName;
        String simpleName;
        Integer sourceMajor;
        Integer sourceMaxMajor;
        String sourceJava;
        Integer targetMainMajor;
        Integer oldMajor;
        Integer oldMaxMajor;
        String oldJava;
        Map<String, Integer> sourceDistribution;
        Map<String, Integer> oldDistribution;
        List<Destination> candidates = new ArrayList<>();
        String selectedCandidateId;
        Destination destination;
        List<Warning> warnings = new ArrayList<>();
        String hint = "";
        boolean blocked;
        boolean diffable;
        boolean manualJarDecision;
        byte[] classBytes;
        LinkedHashMap<String, byte[]> newFamily;
        LinkedHashMap<String, byte[]> oldFamily;
        byte[] oldBytes;
        /** Entry summaries behind the manifest texts, rendered in the diff request's language. */
        List<ArchiveUtil.EntrySummary> oldManifestEntries;
        List<ArchiveUtil.EntrySummary> newManifestEntries;
        int mergeReplaced;
        int mergeAdded;

        Destination candidate(String id) {
            for (Destination c : candidates) if (c.candidateId.equals(id)) return c;
            return null;
        }

        boolean unresolved() {
            return "conflict".equals(type) && selectedCandidateId == null;
        }

        Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", id);
            m.put("type", type);
            m.put("kind", kind);
            m.put("action", action);
            m.put("actionLabel", actionLabel);
            m.put("resolved", !unresolved());
            m.put("unresolved", unresolved());
            m.put("sourcePath", sourcePath);
            m.put("sourceName", sourceName);
            m.put("sourceEntry", sourceEntry);
            m.put("autoCollected", autoCollected);
            m.put("fqn", fqn);
            m.put("packagePath", packagePath);
            m.put("packageName", packageName);
            m.put("simpleName", simpleName);
            m.put("sourceMajor", sourceMajor);
            m.put("sourceMaxMajor", sourceMaxMajor);
            m.put("sourceJava", sourceJava);
            m.put("sourceDistribution", sourceDistribution);
            m.put("targetMainMajor", targetMainMajor);
            m.put("oldMajor", oldMajor);
            m.put("oldMaxMajor", oldMaxMajor);
            m.put("oldJava", oldJava);
            m.put("oldDistribution", oldDistribution);
            m.put("selectedCandidateId", selectedCandidateId);
            m.put("destination", destination == null ? null : destination.toMap());
            List<Object> cs = new ArrayList<>();
            for (Destination c : candidates) cs.add(c.toMap());
            m.put("candidates", cs);
            List<Object> ws = new ArrayList<>();
            for (Warning w : warnings) ws.add(w.toMap());
            m.put("warnings", ws);
            m.put("hint", hint);
            m.put("blocked", blocked);
            m.put("diffable", diffable);
            m.put("manualJarDecision", manualJarDecision);
            m.put("strategy", destination == null ? null : destination.strategy);
            m.put("mergeReplaced", mergeReplaced);
            m.put("mergeAdded", mergeAdded);
            return m;
        }
    }

    static final class Plan {
        String id;
        String targetPath;
        TargetInfo target;
        String targetSha256;
        LinkedHashMap<String, String> sourceHashes = new LinkedHashMap<>();
        List<PlanItem> items = new ArrayList<>();
        LinkedHashMap<String, PlanItem> byId = new LinkedHashMap<>();
        Path tempDir;
        boolean executed;
        String outputPath;
        // Caches built from the original target before any replacement.
        ArchiveUtil.Archive targetArchive;
        Map<String, LinkedHashMap<String, byte[]>> containerClassCache = new LinkedHashMap<>();
        Map<String, ArchiveUtil.Archive> nestedArchiveCache = new LinkedHashMap<>();
    }

    static Map<String, Integer> distributionOfValues(Map<String, Integer> classMajors) {
        Map<Integer, Integer> counts = new LinkedHashMap<>();
        for (Integer major : classMajors.values()) counts.merge(major, 1, Integer::sum);
        List<Integer> keys = new ArrayList<>(counts.keySet());
        keys.sort(Integer::compareTo);
        Map<String, Integer> dist = new LinkedHashMap<>();
        for (Integer k : keys) dist.put(String.valueOf(k), counts.get(k));
        return dist;
    }
}
