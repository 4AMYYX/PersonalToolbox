package com.flux.codediff;

import java.io.ByteArrayInputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipInputStream;

/**
 * Static compatibility check for an update: compares the classes/methods in
 * the target before and after the update and finds callers that still
 * reference removed symbols (or call with a different method descriptor).
 *
 * <p>This is deliberately conservative: references whose owner or hierarchy
 * depends on an unindexed external class are reported as unverified rather
 * than as hard errors. Calls that resolve to java.* / javax.* / JDK prefixes
 * are left to the runtime container and are not fully resolved here.</p>
 */
final class CompatibilityChecker {
    private CompatibilityChecker() {}

    private static final int MAX_ISSUES = 400;
    private static final int MAX_CALLERS = 40;
    private static final int MAX_ALTERNATIVES = 8;
    private static final int ACC_PRIVATE = 0x0002;
    private static final int ACC_SYNTHETIC = 0x1000;

    private static final String[] PLATFORM_PREFIXES = {
            "java/", "javax/", "jdk/", "sun/", "com/sun/", "org/w3c/dom/", "org/xml/sax/", "org/ietf/jgss/"
    };

    private static final Set<String> OBJECT_METHODS = Set.of(
            "getClass()Ljava/lang/Class;",
            "hashCode()I",
            "equals(Ljava/lang/Object;)Z",
            "clone()Ljava/lang/Object;",
            "toString()Ljava/lang/String;",
            "notify()V",
            "notifyAll()V",
            "wait()V",
            "wait(J)V",
            "wait(JI)V",
            "finalize()V"
    );

    static Map<String, Object> check(Path before, Path after, ProgressSink progress) throws IOException {
        // The staging file has a random .tmp suffix, so the package layout
        // (WAR with nested JARs vs plain JAR) must come from the real target.
        boolean war = "war".equals(Fs.extension(before.getFileName().toString()));
        if (progress != null) {
            progress.send(I18n.t("兼容性检测：读取更新前的目标包类清单…", "Compatibility check: reading classes from the original target package…"));
        }
        ClassIndex oldIndex = ClassIndex.load(before, false, war);
        if (progress != null) {
            progress.send(I18n.t("兼容性检测：读取更新后的目标包类清单…", "Compatibility check: reading classes from the updated target package…"));
        }
        ClassIndex newIndex = ClassIndex.load(after, true, war);
        if (progress != null) {
            progress.send(I18n.t("兼容性检测：比对缺失类、缺失方法、描述符变化与调用方…",
                    "Compatibility check: comparing missing classes, missing methods, descriptor changes and callers…"));
        }
        return analyze(oldIndex, newIndex);
    }

    static Map<String, Object> failed(Throwable error) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("status", "failed");
        m.put("error", error == null ? I18n.t("兼容性检测失败", "Compatibility check failed")
                : (error.getMessage() == null ? error.toString() : error.getMessage()));
        m.put("summary", Model.obj("errors", 0, "warnings", 0, "unresolved", 0));
        m.put("issues", new ArrayList<>());
        m.put("issueTotal", 0);
        m.put("truncated", false);
        return m;
    }

    private static Map<String, Object> analyze(ClassIndex oldIndex, ClassIndex newIndex) {
        Map<String, IssueBuilder> issues = new LinkedHashMap<>();

        int added = 0, removed = 0, changed = 0;
        for (ClassInfo oldClass : oldIndex.classes.values()) {
            ClassInfo newClass = newIndex.classes.get(oldClass.name);
            if (newClass == null) removed++;
            else if (!oldClass.digest.equals(newClass.digest)) changed++;
        }
        for (String name : newIndex.classes.keySet()) {
            if (!oldIndex.classes.containsKey(name)) added++;
        }

        // 1. Inspect every reference in every class that still exists after the update.
        for (ClassInfo caller : newIndex.classes.values()) {
            ClassInfo oldCaller = oldIndex.classes.get(caller.name);
            boolean callerChanged = oldCaller == null || !oldCaller.digest.equals(caller.digest);

            for (MethodKey ref : caller.methodRefs) {
                if (ref.owner == null || ref.name == null || ref.descriptor == null) continue;
                String ownerDisplay = ownerDisplay(ref.owner);
                ClassInfo newOwner = newIndex.classes.get(ref.owner);
                if (newOwner != null) {
                    Resolution newRes = resolve(newIndex, ref.owner, ref.name, ref.descriptor);
                    if (newRes.resolved()) continue;

                    ClassInfo oldOwner = oldIndex.classes.get(ref.owner);
                    Resolution oldRes = oldOwner == null ? null : resolve(oldIndex, ref.owner, ref.name, ref.descriptor);
                    boolean existedBefore = oldRes != null && oldRes.resolved();
                    boolean ownerChanged = oldOwner == null || !oldOwner.digest.equals(newOwner.digest);

                    if (newRes.incomplete) {
                        // An external superclass/interface may still provide the method.
                        if (existedBefore || callerChanged || ownerChanged) {
                            String code = newRes.sameName.isEmpty() ? "UNRESOLVED_METHOD" : "DESCRIPTOR_MISMATCH_UNVERIFIED";
                            IssueBuilder ib = issue(issues, code, "info", ref.owner, ref.name, ref.descriptor,
                                    methodDisplay(ref.owner, ref.name, ref.descriptor));
                            addMethodRefCallers(ib, caller, ref);
                            ib.addAlternatives(newRes.sameName);
                        }
                        continue;
                    }
                    if (!existedBefore && !callerChanged) continue;

                    String code = newRes.sameName.isEmpty() ? "MISSING_METHOD" : "DESCRIPTOR_MISMATCH";
                    IssueBuilder ib = issue(issues, code, "error", ref.owner, ref.name, ref.descriptor,
                            methodDisplay(ref.owner, ref.name, ref.descriptor));
                    addMethodRefCallers(ib, caller, ref);
                    ib.addAlternatives(newRes.sameName);
                } else if (oldIndex.classes.containsKey(ref.owner)) {
                    IssueBuilder ib = issue(issues, "MISSING_CLASS", "error", ref.owner, null, null, ownerDisplay);
                    addMethodRefCallers(ib, caller, ref);
                } else if (!isPlatformClass(ref.owner) && callerChanged) {
                    IssueBuilder ib = issue(issues, "UNRESOLVED_CLASS", "info", ref.owner, null, null, ownerDisplay);
                    addMethodRefCallers(ib, caller, ref);
                }
            }

            for (String target : caller.classRefs) {
                if (target == null || target.equals(caller.name)) continue;
                if (isPlatformClass(target)) continue;
                if (newIndex.classes.containsKey(target)) continue;
                if (oldIndex.classes.containsKey(target)) {
                    IssueBuilder ib = issue(issues, "MISSING_CLASS", "error", target, null, null, ownerDisplay(target));
                    ib.addCaller(caller.name, null);
                } else if (callerChanged) {
                    IssueBuilder ib = issue(issues, "UNRESOLVED_CLASS", "info", target, null, null, ownerDisplay(target));
                    ib.addCaller(caller.name, null);
                }
            }
        }

        // 2. Removed classes/methods without any caller are still worth surfacing.
        for (ClassInfo oldClass : oldIndex.classes.values()) {
            ClassInfo newClass = newIndex.classes.get(oldClass.name);
            if (newClass == null) {
                if (!issues.containsKey(issueKey("MISSING_CLASS", oldClass.name, null, null))) {
                    issue(issues, "CLASS_REMOVED", "warning", oldClass.name, null, null, ownerDisplay(oldClass.name));
                }
                continue;
            }
            if (oldClass.digest.equals(newClass.digest)) continue;
            for (MethodInfo oldMethod : oldClass.methods.values()) {
                if ((oldMethod.access & ACC_PRIVATE) != 0 || (oldMethod.access & ACC_SYNTHETIC) != 0) continue;
                if ("<clinit>".equals(oldMethod.name)) continue;
                Resolution newRes = resolve(newIndex, oldClass.name, oldMethod.name, oldMethod.descriptor);
                if (newRes.resolved() || newRes.incomplete) continue;
                if (issues.containsKey(issueKey("MISSING_METHOD", oldClass.name, oldMethod.name, oldMethod.descriptor))
                        || issues.containsKey(issueKey("DESCRIPTOR_MISMATCH", oldClass.name, oldMethod.name, oldMethod.descriptor))
                        || issues.containsKey(issueKey("UNRESOLVED_METHOD", oldClass.name, oldMethod.name, oldMethod.descriptor))
                        || issues.containsKey(issueKey("DESCRIPTOR_MISMATCH_UNVERIFIED", oldClass.name, oldMethod.name, oldMethod.descriptor))) {
                    continue;
                }
                IssueBuilder ib = issue(issues, "METHOD_REMOVED", "warning", oldClass.name, oldMethod.name,
                        oldMethod.descriptor, methodDisplay(oldClass.name, oldMethod.name, oldMethod.descriptor));
                ib.addAlternatives(newRes.sameName);
            }
        }

        // 3. Shape the report for the UI.
        List<IssueBuilder> all = new ArrayList<>(issues.values());
        all.sort(Comparator
                .comparingInt((IssueBuilder ib) -> severityRank(ib.severity))
                .thenComparing(ib -> ib.display)
                .thenComparing(ib -> ib.code));

        int errors = 0, warnings = 0, unresolved = 0;
        for (IssueBuilder ib : all) {
            if ("error".equals(ib.severity)) errors++;
            else if ("warning".equals(ib.severity)) warnings++;
            else unresolved++;
        }

        List<Object> issueMaps = new ArrayList<>();
        int limit = Math.min(all.size(), MAX_ISSUES);
        for (int i = 0; i < limit; i++) issueMaps.add(toMap(all.get(i)));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", "ok");
        out.put("classesBefore", oldIndex.classes.size());
        out.put("classesAfter", newIndex.classes.size());
        out.put("addedClasses", added);
        out.put("removedClasses", removed);
        out.put("changedClasses", changed);
        out.put("issueTotal", all.size());
        out.put("truncated", all.size() > limit);
        out.put("issues", issueMaps);
        out.put("summary", Model.obj("errors", errors, "warnings", warnings, "unresolved", unresolved));
        out.put("skippedClasses", oldIndex.skippedClasses + newIndex.skippedClasses);
        out.put("duplicateClasses", oldIndex.duplicateClasses + newIndex.duplicateClasses);
        List<String> parseErrors = new ArrayList<>();
        for (String e : oldIndex.errors) {
            if (parseErrors.size() >= 20) break;
            parseErrors.add(e);
        }
        for (String e : newIndex.errors) {
            if (parseErrors.size() >= 20) break;
            parseErrors.add(e);
        }
        out.put("parseErrors", parseErrors);
        return out;
    }

    private static int severityRank(String severity) {
        if ("error".equals(severity)) return 0;
        if ("warning".equals(severity)) return 1;
        return 2;
    }

    private static String issueKey(String code, String owner, String name, String descriptor) {
        return code + "\u0000" + owner + "\u0000" + (name == null ? "" : name) + "\u0000" + (descriptor == null ? "" : descriptor);
    }

    private static IssueBuilder issue(Map<String, IssueBuilder> issues, String code, String severity,
                                      String owner, String name, String descriptor, String display) {
        String key = issueKey(code, owner, name, descriptor);
        IssueBuilder ib = issues.get(key);
        if (ib == null) {
            ib = new IssueBuilder(code, severity, owner, name, descriptor, display);
            issues.put(key, ib);
        }
        return ib;
    }

    private static void addMethodRefCallers(IssueBuilder ib, ClassInfo caller, MethodKey ref) {
        LinkedHashSet<CallerMethod> sites = caller.callSites.get(ref);
        if (sites == null || sites.isEmpty()) {
            ib.addCaller(caller.name, null);
        } else {
            for (CallerMethod site : sites) ib.addCaller(caller.name, site);
        }
    }

    private static boolean isPlatformClass(String internalName) {
        for (String prefix : PLATFORM_PREFIXES) {
            if (internalName.startsWith(prefix)) return true;
        }
        return false;
    }

    private static Map<String, Object> toMap(IssueBuilder ib) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("code", ib.code);
        m.put("severity", ib.severity);
        m.put("owner", ib.owner);
        m.put("ownerDisplay", ownerDisplay(ib.owner));
        if (ib.name != null) {
            m.put("name", ib.name);
            m.put("descriptor", ib.descriptor);
        }
        m.put("display", ib.display);
        m.put("message", messageFor(ib));

        // If a class has method-level callers, drop its less precise class-level entry.
        Set<String> methodCallerClasses = new HashSet<>();
        for (CallerEntry entry : ib.callers.values()) {
            if (entry.method != null) methodCallerClasses.add(entry.className);
        }
        List<CallerEntry> selected = new ArrayList<>();
        for (CallerEntry entry : ib.callers.values()) {
            if (entry.method == null && methodCallerClasses.contains(entry.className)) continue;
            selected.add(entry);
        }
        selected.sort(Comparator.comparing(CompatibilityChecker::callerDisplay));
        int callerTotal = selected.size();
        List<Object> callers = new ArrayList<>();
        for (int i = 0; i < selected.size() && i < MAX_CALLERS; i++) {
            CallerEntry entry = selected.get(i);
            Map<String, Object> c = new LinkedHashMap<>();
            c.put("className", entry.className);
            c.put("classDisplay", ownerDisplay(entry.className));
            if (entry.method != null) {
                c.put("methodName", entry.method.name);
                c.put("methodDescriptor", entry.method.descriptor);
            }
            c.put("display", callerDisplay(entry));
            callers.add(c);
        }
        m.put("callers", callers);
        m.put("callerTotal", callerTotal);

        if (!ib.alternatives.isEmpty()) {
            List<Object> alts = new ArrayList<>();
            int count = 0;
            for (MethodKey alt : ib.alternatives) {
                if (count++ >= MAX_ALTERNATIVES) break;
                alts.add(Model.obj(
                        "owner", alt.owner,
                        "ownerDisplay", ownerDisplay(alt.owner),
                        "name", alt.name,
                        "descriptor", alt.descriptor,
                        "display", methodDisplay(alt.owner, alt.name, alt.descriptor)
                ));
            }
            m.put("alternatives", alts);
            m.put("alternativeTotal", ib.alternatives.size());
        }
        return m;
    }

    private static String callerDisplay(CallerEntry entry) {
        String base = ownerDisplay(entry.className);
        return entry.method == null ? base : base + "#" + readableMethod(entry.method.name, entry.method.descriptor);
    }

    private static String messageFor(IssueBuilder ib) {
        String target = ib.display;
        return switch (ib.code) {
            case "MISSING_CLASS" -> I18n.t(
                    "更新后的目标包中缺少类 " + target + "，调用方仍引用它，运行时可能抛出 NoClassDefFoundError。",
                    "Class " + target + " is missing from the updated target package while callers still reference it; runtime may throw NoClassDefFoundError.");
            case "MISSING_METHOD" -> I18n.t(
                    "更新后的类或已索引父类/接口中缺少方法 " + target + "，调用方仍按原签名引用，运行时可能抛出 NoSuchMethodError。",
                    "Method " + target + " is missing from the updated class and its indexed supertypes while callers still reference it; runtime may throw NoSuchMethodError.");
            case "DESCRIPTOR_MISMATCH" -> I18n.t(
                    "类中存在同名方法，但描述符与调用方引用的不一致： " + target + "；运行时可能抛出 NoSuchMethodError。",
                    "A same-name method exists with a different descriptor than the one referenced by callers: " + target + "; runtime may throw NoSuchMethodError.");
            case "CLASS_REMOVED" -> I18n.t(
                    "类 " + target + " 已从更新后的目标包中移除，目标包内未发现直接引用（包外或反射调用仍可能受影响）。",
                    "Class " + target + " was removed from the updated target package; no direct in-package references were found (external or reflective callers may still be affected).");
            case "METHOD_REMOVED" -> I18n.t(
                    "非私有方法 " + target + " 已从更新后的类中移除，目标包内未发现直接调用方（包外或反射调用仍可能受影响）。",
                    "Non-private method " + target + " was removed from the updated class; no direct in-package callers were found (external or reflective callers may still be affected).");
            case "UNRESOLVED_CLASS" -> I18n.t(
                    "目标包内未找到类 " + target + "，可能由运行环境或外部依赖提供，静态分析无法确认。",
                    "Class " + target + " was not found in the target package; it may be supplied by the runtime or an external dependency and could not be verified statically.");
            case "UNRESOLVED_METHOD" -> I18n.t(
                    "方法 " + target + " 未在已索引的类层次中找到，存在未索引的外部父类/接口，需人工确认。",
                    "Method " + target + " was not found in the indexed hierarchy; an unindexed external superclass/interface exists, so manual verification is needed.");
            default -> I18n.t(
                    "同名方法存在但描述符不一致，且存在未索引的外部父类/接口，需人工确认： " + target,
                    "A same-name method with a different descriptor exists, and an unindexed external superclass/interface exists; manual verification is needed: " + target);
        };
    }

    private static String ownerDisplay(String internalName) {
        return internalName == null ? "" : internalName.replace('/', '.');
    }

    private static String methodDisplay(String owner, String name, String descriptor) {
        return ownerDisplay(owner) + "#" + readableMethod(name, descriptor);
    }

    private static final class TypeRead {
        final String name;
        final int next;
        TypeRead(String name, int next) {
            this.name = name;
            this.next = next;
        }
    }

    private static TypeRead readType(String desc, int start) {
        int i = start;
        int dims = 0;
        while (i < desc.length() && desc.charAt(i) == '[') {
            dims++;
            i++;
        }
        if (i >= desc.length()) return null;
        char c = desc.charAt(i);
        String base;
        if (c == 'L') {
            int semi = desc.indexOf(';', i);
            if (semi < 0) return null;
            base = desc.substring(i + 1, semi).replace('/', '.');
            i = semi + 1;
        } else {
            base = switch (c) {
                case 'B' -> "byte";
                case 'C' -> "char";
                case 'D' -> "double";
                case 'F' -> "float";
                case 'I' -> "int";
                case 'J' -> "long";
                case 'S' -> "short";
                case 'Z' -> "boolean";
                case 'V' -> "void";
                default -> String.valueOf(c);
            };
            i++;
        }
        if (dims > 0) base += "[]".repeat(dims);
        return new TypeRead(base, i);
    }

    private static String readableMethod(String name, String descriptor) {
        if (descriptor == null || !descriptor.startsWith("(")) return name + (descriptor == null ? "" : descriptor);
        int close = descriptor.indexOf(')');
        if (close < 0) return name + descriptor;
        List<String> params = new ArrayList<>();
        int i = 1;
        while (i < close) {
            TypeRead type = readType(descriptor, i);
            if (type == null) return name + descriptor;
            params.add(type.name);
            i = type.next;
        }
        String ret = "";
        if (close + 1 < descriptor.length()) {
            TypeRead type = readType(descriptor, close + 1);
            if (type != null) ret = type.name;
        }
        String suffix = (ret.isEmpty() || "void".equals(ret)) ? "" : ": " + ret;
        return name + "(" + String.join(", ", params) + ")" + suffix;
    }

    private static void collectDescriptorClasses(String desc, Set<String> out) {
        if (desc == null || desc.isEmpty()) return;
        if (desc.startsWith("(")) {
            int close = desc.indexOf(')');
            if (close < 0) return;
            int i = 1;
            while (i < close) {
                TypeRead type = readType(desc, i);
                if (type == null) break;
                if (!type.name.startsWith("void") && !isPrimitiveName(type.name)) {
                    String base = type.name;
                    int arr = base.indexOf('[');
                    if (arr >= 0) base = base.substring(0, arr);
                    if (!isPrimitiveName(base)) out.add(base.replace('.', '/'));
                }
                i = type.next;
            }
            if (close + 1 < desc.length()) {
                TypeRead type = readType(desc, close + 1);
                if (type != null) {
                    String base = type.name;
                    int arr = base.indexOf('[');
                    if (arr >= 0) base = base.substring(0, arr);
                    if (!isPrimitiveName(base) && !"void".equals(base)) out.add(base.replace('.', '/'));
                }
            }
        } else {
            TypeRead type = readType(desc, 0);
            if (type != null) {
                String base = type.name;
                int arr = base.indexOf('[');
                if (arr >= 0) base = base.substring(0, arr);
                if (!isPrimitiveName(base) && !"void".equals(base)) out.add(base.replace('.', '/'));
            }
        }
    }

    private static boolean isPrimitiveName(String name) {
        return "byte".equals(name) || "char".equals(name) || "double".equals(name) || "float".equals(name)
                || "int".equals(name) || "long".equals(name) || "short".equals(name) || "boolean".equals(name)
                || "void".equals(name);
    }

    private static final class CallerMethod {
        final String name;
        final String descriptor;
        CallerMethod(String name, String descriptor) {
            this.name = name;
            this.descriptor = descriptor;
        }
        @Override public boolean equals(Object o) {
            if (!(o instanceof CallerMethod other)) return false;
            return name.equals(other.name) && descriptor.equals(other.descriptor);
        }
        @Override public int hashCode() {
            return 31 * name.hashCode() + descriptor.hashCode();
        }
    }

    private static final class CallerEntry {
        final String className;
        final CallerMethod method;
        CallerEntry(String className, CallerMethod method) {
            this.className = className;
            this.method = method;
        }
    }

    private static final class IssueBuilder {
        final String code;
        final String severity;
        final String owner;
        final String name;
        final String descriptor;
        final String display;
        final LinkedHashMap<String, CallerEntry> callers = new LinkedHashMap<>();
        final LinkedHashSet<MethodKey> alternatives = new LinkedHashSet<>();

        IssueBuilder(String code, String severity, String owner, String name, String descriptor, String display) {
            this.code = code;
            this.severity = severity;
            this.owner = owner;
            this.name = name;
            this.descriptor = descriptor;
            this.display = display;
        }

        void addCaller(String className, CallerMethod method) {
            String key = className + "\u0000" + (method == null ? "" : method.name + "\u0000" + method.descriptor);
            callers.putIfAbsent(key, new CallerEntry(className, method));
        }

        void addAlternatives(List<MethodKey> keys) {
            if (keys == null) return;
            for (MethodKey key : keys) {
                if (key == null) continue;
                if (key.owner.equals(owner) && key.name.equals(name) && key.descriptor.equals(descriptor)) continue;
                alternatives.add(key);
            }
        }
    }

    private record MethodKey(String owner, String name, String descriptor) {}

    private static final class MethodInfo {
        final String name;
        final String descriptor;
        final int access;
        MethodInfo(String name, String descriptor, int access) {
            this.name = name;
            this.descriptor = descriptor;
            this.access = access;
        }
        String key() { return name + descriptor; }
    }

    private static final class Resolution {
        MethodInfo method;
        boolean objectMethod;
        boolean incomplete;
        final List<MethodKey> sameName = new ArrayList<>();
        boolean resolved() { return method != null || objectMethod; }
    }

    private static Resolution resolve(ClassIndex index, String owner, String name, String descriptor) {
        Resolution r = new Resolution();
        ClassInfo start = index.classes.get(owner);
        if (start == null) {
            r.incomplete = true;
            return r;
        }
        String exact = name + descriptor;
        if ("<init>".equals(name)) {
            MethodInfo m = start.methods.get(exact);
            if (m != null) r.method = m;
            else collectSameName(start, name, r);
            return r;
        }

        Set<String> seen = new HashSet<>();
        List<String> pendingInterfaces = new ArrayList<>();
        String current = owner;
        while (current != null && seen.add(current)) {
            ClassInfo ci = index.classes.get(current);
            if (ci == null) {
                if (!"java/lang/Object".equals(current)) r.incomplete = true;
                break;
            }
            MethodInfo m = ci.methods.get(exact);
            if (m != null) {
                r.method = m;
                return r;
            }
            collectSameName(ci, name, r);
            pendingInterfaces.addAll(ci.interfaces);
            current = ci.superName;
        }

        ArrayDeque<String> queue = new ArrayDeque<>(pendingInterfaces);
        Set<String> seenInterfaces = new HashSet<>();
        while (!queue.isEmpty()) {
            String itf = queue.poll();
            if (itf == null || !seenInterfaces.add(itf)) continue;
            ClassInfo ci = index.classes.get(itf);
            if (ci == null) {
                if (!"java/lang/Object".equals(itf)) r.incomplete = true;
                continue;
            }
            MethodInfo m = ci.methods.get(exact);
            if (m != null) {
                r.method = m;
                return r;
            }
            collectSameName(ci, name, r);
            queue.addAll(ci.interfaces);
        }

        if (OBJECT_METHODS.contains(exact)) r.objectMethod = true;
        return r;
    }

    private static void collectSameName(ClassInfo ci, String name, Resolution r) {
        List<MethodInfo> list = ci.methodsByName.get(name);
        if (list == null) return;
        for (MethodInfo m : list) {
            r.sameName.add(new MethodKey(ci.name, m.name, m.descriptor));
        }
    }

    private static final class ClassInfo {
        String name;
        String superName;
        String location;
        String digest;
        int access;
        final List<String> interfaces = new ArrayList<>();
        final LinkedHashMap<String, MethodInfo> methods = new LinkedHashMap<>();
        final LinkedHashMap<String, List<MethodInfo>> methodsByName = new LinkedHashMap<>();
        final LinkedHashSet<MethodKey> methodRefs = new LinkedHashSet<>();
        final LinkedHashSet<String> classRefs = new LinkedHashSet<>();
        final LinkedHashMap<MethodKey, LinkedHashSet<CallerMethod>> callSites = new LinkedHashMap<>();

        static ClassInfo parse(byte[] data, boolean scanCode) throws IOException {
            ClassInfo ci = new ClassInfo();
            try (DataInputStream in = new DataInputStream(new ByteArrayInputStream(data))) {
                if (in.readInt() != 0xCAFEBABE) throw new IOException(I18n.t("不是有效的 class 文件", "Not a valid class file"));
                in.readUnsignedShort(); // minor
                in.readUnsignedShort(); // major
                int cpCount = in.readUnsignedShort();
                if (cpCount < 1) throw new IOException(I18n.t("常量池计数非法", "Invalid constant pool count"));

                String[] utf8 = new String[cpCount];
                int[] classNameIdx = new int[cpCount];
                int[] natNameIdx = new int[cpCount];
                int[] natDescIdx = new int[cpCount];
                int[] refClassIdx = new int[cpCount];
                int[] refNatIdx = new int[cpCount];
                int[] methodTypeDescIdx = new int[cpCount];
                byte[] tags = new byte[cpCount];

                for (int i = 1; i < cpCount; i++) {
                    int tag = in.readUnsignedByte();
                    tags[i] = (byte) tag;
                    switch (tag) {
                        case 1 -> utf8[i] = in.readUTF();
                        case 3, 4 -> in.readInt();
                        case 5, 6 -> { in.readLong(); i++; }
                        case 7 -> classNameIdx[i] = in.readUnsignedShort();
                        case 8 -> in.readUnsignedShort();
                        case 9, 10, 11 -> {
                            refClassIdx[i] = in.readUnsignedShort();
                            refNatIdx[i] = in.readUnsignedShort();
                        }
                        case 12 -> {
                            natNameIdx[i] = in.readUnsignedShort();
                            natDescIdx[i] = in.readUnsignedShort();
                        }
                        case 15 -> {
                            in.readUnsignedByte();
                            in.readUnsignedShort();
                        }
                        case 16 -> methodTypeDescIdx[i] = in.readUnsignedShort();
                        case 17, 18 -> {
                            in.readUnsignedShort();
                            in.readUnsignedShort();
                        }
                        case 19, 20 -> in.readUnsignedShort();
                        default -> throw new IOException(I18n.t("未知的常量池 tag: " + tag, "Unknown constant pool tag: " + tag));
                    }
                }

                String[] classNames = new String[cpCount];
                for (int i = 1; i < cpCount; i++) {
                    int idx = classNameIdx[i];
                    if (idx > 0 && idx < cpCount) classNames[i] = utf8[idx];
                }

                LinkedHashMap<Integer, MethodKey> cpRefs = new LinkedHashMap<>();
                for (int i = 1; i < cpCount; i++) {
                    int tag = tags[i];
                    if (tag == 10 || tag == 11) {
                        String owner = classNames[refClassIdx[i]];
                        int nat = refNatIdx[i];
                        if (owner != null && nat > 0 && nat < cpCount) {
                            String name = utf8[natNameIdx[nat]];
                            String desc = utf8[natDescIdx[nat]];
                            if (name != null && desc != null) {
                                MethodKey key = new MethodKey(owner, name, desc);
                                cpRefs.put(i, key);
                                ci.methodRefs.add(key);
                            }
                        }
                    }
                }

                // Class constants, arrays, descriptors and bootstrap handles all point at classes.
                for (int i = 1; i < cpCount; i++) {
                    if (tags[i] == 7 && classNames[i] != null) {
                        String raw = classNames[i];
                        if (raw.startsWith("[")) collectDescriptorClasses(raw, ci.classRefs);
                        else if (!"module-info".equals(raw)) ci.classRefs.add(raw);
                    }
                    if (tags[i] == 12 || tags[i] == 16) {
                        String desc = tags[i] == 12 ? utf8[natDescIdx[i]] : utf8[methodTypeDescIdx[i]];
                        collectDescriptorClasses(desc, ci.classRefs);
                    }
                }

                ci.access = in.readUnsignedShort();
                int thisIdx = in.readUnsignedShort();
                if (thisIdx == 0) return null; // module-info.class
                if (thisIdx >= cpCount || classNames[thisIdx] == null) {
                    throw new IOException(I18n.t("无法解析 this_class 类名", "Cannot resolve the this_class class name"));
                }
                ci.name = classNames[thisIdx];
                int superIdx = in.readUnsignedShort();
                ci.superName = superIdx == 0 ? null : classNames[superIdx];
                if (ci.superName != null) ci.classRefs.add(ci.superName);

                int interfaceCount = in.readUnsignedShort();
                for (int i = 0; i < interfaceCount; i++) {
                    int idx = in.readUnsignedShort();
                    String itf = idx > 0 && idx < cpCount ? classNames[idx] : null;
                    if (itf != null) {
                        ci.interfaces.add(itf);
                        ci.classRefs.add(itf);
                    }
                }

                int fields = in.readUnsignedShort();
                for (int i = 0; i < fields; i++) {
                    in.readUnsignedShort(); // access
                    in.readUnsignedShort(); // name
                    int descIdx = in.readUnsignedShort();
                    collectDescriptorClasses(utf8[descIdx], ci.classRefs);
                    int attrs = in.readUnsignedShort();
                    for (int a = 0; a < attrs; a++) {
                        in.readUnsignedShort();
                        long len = Integer.toUnsignedLong(in.readInt());
                        in.skipNBytes(len);
                    }
                }

                int methods = in.readUnsignedShort();
                for (int i = 0; i < methods; i++) {
                    int access = in.readUnsignedShort();
                    String name = utf8[in.readUnsignedShort()];
                    String desc = utf8[in.readUnsignedShort()];
                    if (name == null || desc == null) throw new IOException(I18n.t("方法名或描述符索引非法", "Invalid method name or descriptor index"));
                    MethodInfo info = new MethodInfo(name, desc, access);
                    ci.methods.put(info.key(), info);
                    ci.methodsByName.computeIfAbsent(name, k -> new ArrayList<>()).add(info);
                    collectDescriptorClasses(desc, ci.classRefs);
                    int attrs = in.readUnsignedShort();
                    for (int a = 0; a < attrs; a++) {
                        int attrNameIdx = in.readUnsignedShort();
                        long len = Integer.toUnsignedLong(in.readInt());
                        String attrName = attrNameIdx > 0 && attrNameIdx < cpCount ? utf8[attrNameIdx] : null;
                        if (scanCode && "Code".equals(attrName) && len > 0 && len <= 32L * 1024 * 1024) {
                            byte[] attr = in.readNBytes((int) len);
                            scanCode(attr, cpRefs, info, ci);
                        } else {
                            in.skipNBytes(len);
                        }
                    }
                }
                return ci;
            } catch (IOException e) {
                throw e;
            } catch (RuntimeException e) {
                throw new IOException(I18n.t("解析 class 文件失败: " + e.getMessage(), "Failed to parse class file: " + e.getMessage()), e);
            }
        }
    }

    private static void scanCode(byte[] attr, Map<Integer, MethodKey> cpRefs, MethodInfo method, ClassInfo ci) {
        try (DataInputStream in = new DataInputStream(new ByteArrayInputStream(attr))) {
            in.readUnsignedShort(); // max_stack
            in.readUnsignedShort(); // max_locals
            int codeLength = in.readInt();
            if (codeLength <= 0 || codeLength > attr.length) return;
            byte[] code = in.readNBytes(codeLength);
            CallerMethod caller = new CallerMethod(method.name, method.descriptor);
            int pc = 0;
            while (pc < code.length) {
                int op = code[pc] & 0xff;
                if (op >= 0xb6 && op <= 0xb9 && pc + 2 < code.length) {
                    int cpIndex = ((code[pc + 1] & 0xff) << 8) | (code[pc + 2] & 0xff);
                    MethodKey target = cpRefs.get(cpIndex);
                    if (target != null) {
                        ci.callSites.computeIfAbsent(target, k -> new LinkedHashSet<>()).add(caller);
                    }
                }
                int len = instructionLength(code, pc);
                if (len <= 0) break;
                pc += len;
            }
        } catch (IOException ignored) {
            // A malformed Code attribute should only lose caller precision, not the class index.
        }
    }

    private static int readInt(byte[] code, int off) {
        return ((code[off] & 0xff) << 24) | ((code[off + 1] & 0xff) << 16)
                | ((code[off + 2] & 0xff) << 8) | (code[off + 3] & 0xff);
    }

    private static int instructionLength(byte[] code, int pc) {
        int op = code[pc] & 0xff;
        int remaining = code.length - pc;
        switch (op) {
            case 0x10, 0x12, 0x15, 0x16, 0x17, 0x18, 0x19, 0x36, 0x37, 0x38, 0x39, 0x3a,
                    0xbc, 0xa9 -> {
                return Math.min(2, remaining);
            }
            case 0x11, 0x13, 0x14, 0x84, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8,
                    0xbb, 0xbd, 0xc0, 0xc1, 0xc6, 0xc7 -> {
                return Math.min(3, remaining);
            }
            case 0xb9, 0xba, 0xc8, 0xc9 -> {
                return Math.min(5, remaining);
            }
            case 0xc5 -> {
                return Math.min(4, remaining);
            }
            case 0xaa -> {
                int pad = (4 - ((pc + 1) % 4)) % 4;
                int p = pc + 1 + pad;
                if (p + 12 > code.length) return remaining;
                int low = readInt(code, p + 4);
                int high = readInt(code, p + 8);
                long n = (long) high - low + 1L;
                if (n < 0 || n > 1_000_000L) return remaining;
                return (int) Math.min(1L + pad + 12L + n * 4L, remaining);
            }
            case 0xab -> {
                int pad = (4 - ((pc + 1) % 4)) % 4;
                int p = pc + 1 + pad;
                if (p + 8 > code.length) return remaining;
                int npairs = readInt(code, p + 4);
                if (npairs < 0 || npairs > 1_000_000) return remaining;
                return (int) Math.min(1L + pad + 8L + (long) npairs * 8L, remaining);
            }
            case 0xc4 -> {
                if (pc + 1 >= code.length) return remaining;
                int next = code[pc + 1] & 0xff;
                int size = next == 0x84 ? 6 : 4;
                return Math.min(size, remaining);
            }
            default -> {
                // Every remaining defined JVM opcode in this range is one byte.
                if (op >= 0xca && op <= 0xfd) return remaining;
                return 1;
            }
        }
    }

    private static byte[] readAll(ZipFile zip, ZipEntry entry) throws IOException {
        try (InputStream in = zip.getInputStream(entry)) {
            return in.readAllBytes();
        }
    }

    private static boolean skipClassPath(String entryName) {
        return entryName.endsWith("module-info.class")
                || entryName.startsWith("META-INF/versions/")
                || entryName.contains("/META-INF/versions/");
    }

    private static final class ClassIndex {
        final LinkedHashMap<String, ClassInfo> classes = new LinkedHashMap<>();
        final List<String> errors = new ArrayList<>();
        int skippedClasses;
        int duplicateClasses;

        static ClassIndex load(Path packagePath, boolean scanCode, boolean war) throws IOException {
            ClassIndex idx = new ClassIndex();
            try (ZipFile zip = new ZipFile(packagePath.toFile(), StandardCharsets.UTF_8)) {
                List<String> nestedJars = new ArrayList<>();
                Enumeration<? extends ZipEntry> en = zip.entries();
                while (en.hasMoreElements()) {
                    ZipEntry e = en.nextElement();
                    if (e.isDirectory()) continue;
                    String name = e.getName();
                    if (war) {
                        if (name.startsWith("WEB-INF/classes/") && name.endsWith(".class") && !skipClassPath(name)) {
                            idx.add(name, readAll(zip, e), scanCode);
                        } else if (name.startsWith("WEB-INF/lib/") && name.toLowerCase(Locale.ROOT).endsWith(".jar")) {
                            nestedJars.add(name);
                        }
                    } else if (name.endsWith(".class") && !skipClassPath(name)) {
                        idx.add(name, readAll(zip, e), scanCode);
                    }
                }
                for (String jarName : nestedJars) {
                    ZipEntry e = zip.getEntry(jarName);
                    if (e == null) continue;
                    idx.readNestedJar(jarName, readAll(zip, e), scanCode);
                }
            }
            return idx;
        }

        private void readNestedJar(String jarPath, byte[] bytes, boolean scanCode) {
            if (!ArchiveUtil.looksLikeZip(bytes)) {
                if (errors.size() < 50) errors.add(jarPath + ": " + I18n.t("不是有效的 JAR/ZIP 数据", "Not valid JAR/ZIP data"));
                skippedClasses++;
                return;
            }
            try (ZipInputStream zin = new ZipInputStream(new ByteArrayInputStream(bytes), StandardCharsets.UTF_8)) {
                ZipEntry e;
                while ((e = zin.getNextEntry()) != null) {
                    if (e.isDirectory()) continue;
                    String name = e.getName();
                    if (!name.endsWith(".class") || skipClassPath(name)) continue;
                    byte[] data = zin.readAllBytes();
                    add(jarPath + "!/" + name, data, scanCode);
                }
            } catch (IOException e) {
                if (errors.size() < 50) errors.add(jarPath + ": " + e.getMessage());
                skippedClasses++;
            }
        }

        private void add(String location, byte[] data, boolean scanCode) {
            try {
                ClassInfo ci = ClassInfo.parse(data, scanCode);
                if (ci == null || ci.name == null) return;
                ci.location = location;
                ci.digest = Fs.sha256(data);
                if (classes.putIfAbsent(ci.name, ci) != null) {
                    duplicateClasses++;
                }
            } catch (IOException | RuntimeException e) {
                skippedClasses++;
                if (errors.size() < 50) {
                    errors.add(location + ": " + (e.getMessage() == null ? e.toString() : e.getMessage()));
                }
            }
        }
    }
}
