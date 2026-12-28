package com.flux.codediff;

import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.UUID;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/** Read-only comparisons use private snapshots, never modify either imported JAR. */
final class JarCompare {
    private record Entry(long size, String hash) {}
    private record Comparison(Path root, Path left, Path right, Map<String, Entry> oldEntries, Map<String, Entry> newEntries) {}
    private final Map<String, Comparison> comparisons = new LinkedHashMap<>();
    private final Decompiler decompiler = new Decompiler();

    static Map<String, Entry> inspect(Path path) throws IOException {
        if (!Fs.extension(path.toString()).equals("jar")) throw new IOException("请选择 .jar 文件，不支持 class、WAR 或其他文件类型。");
        Map<String, Entry> entries = new LinkedHashMap<>();
        try (ZipFile zip = new ZipFile(path.toFile(), StandardCharsets.UTF_8)) {
            var all = zip.entries();
            var names = new java.util.HashSet<String>();
            long total = 0;
            while (all.hasMoreElements()) {
                ZipEntry entry = all.nextElement();
                if (!names.add(entry.getName())) throw new IOException("JAR 含有重复条目：" + entry.getName());
                if (names.size() > 100000) throw new IOException("JAR 条目过多，最多支持 100000 个。");
                if (entry.isDirectory()) continue;
                MessageDigest digest;
                try { digest = MessageDigest.getInstance("SHA-256"); } catch (Exception e) { throw new IllegalStateException(e); }
                CRC32 crc = new CRC32();
                long size = 0;
                try (InputStream in = zip.getInputStream(entry)) {
                    byte[] buffer = new byte[65536];
                    int n;
                    while ((n = in.read(buffer)) != -1) {
                        size += n; total += n;
                        if (total > 2L * 1024 * 1024 * 1024) throw new IOException("JAR 解压后内容超过 2 GB，无法对比。");
                        digest.update(buffer, 0, n); crc.update(buffer, 0, n);
                    }
                }
                if (size != entry.getSize() || crc.getValue() != entry.getCrc()) throw new IOException("JAR 条目校验失败：" + entry.getName());
                entries.put(entry.getName(), new Entry(size, HexFormat.of().formatHex(digest.digest())));
            }
        } catch (java.util.zip.ZipException e) { throw new IOException("文件不是有效的 JAR，或 JAR 已损坏。请重新选择。", e); }
        return entries;
    }

    Object validate(Map<String, Object> args) throws IOException {
        Path path = Path.of(Json.str(args,"path"));
        Map<String, Entry> entries = inspect(path);
        return Map.of("size",Files.size(path),"entryCount",entries.size());
    }

    Object compare(Map<String, Object> args, ProgressSink progress) throws IOException {
        Path left = Path.of(Json.str(args,"left")), right = Path.of(Json.str(args,"right"));
        if (!Fs.extension(left.toString()).equals("jar") || !Fs.extension(right.toString()).equals("jar"))
            throw new IOException("左右两侧都必须选择 .jar 文件。");
        Files.createDirectories(Fs.tempRoot());
        Path root = Files.createTempDirectory(Fs.tempRoot(),"compare-");
        try {
            Path old = root.resolve("left.jar"), newer = root.resolve("right.jar");
            Files.copy(left,old); Files.copy(right,newer);
            progress.send("正在校验并对比两个 JAR 的文件内容…");
            Map<String, Entry> oldEntries = inspect(old), newEntries = inspect(newer);
            String id = UUID.randomUUID().toString();
            List<Object> rows = new ArrayList<>();
            Map<String, Integer> counts = new LinkedHashMap<>(Map.of("added",0,"removed",0,"modified",0,"equal",0));
            var names = new TreeSet<>(oldEntries.keySet()); names.addAll(newEntries.keySet());
            for (String name : names) {
                Entry a = oldEntries.get(name), b = newEntries.get(name);
                String status = a == null ? "added" : b == null ? "removed" : a.hash.equals(b.hash) ? "equal" : "modified";
                counts.put(status,counts.get(status)+1);
                Map<String,Object> row = new LinkedHashMap<>();
                row.put("name",name); row.put("status",status);
                row.put("leftSize",a == null ? null : a.size); row.put("rightSize",b == null ? null : b.size);
                rows.add(row);
            }
            comparisons.put(id,new Comparison(root,old,newer,oldEntries,newEntries));
            if (comparisons.size() > 40) release(comparisons.keySet().iterator().next());
            return Map.of("comparisonId",id,"items",rows,"summary",counts);
        } catch (IOException | RuntimeException error) { Fs.deleteTree(root); throw error; }
    }

    Object release(String id) throws IOException {
        Comparison comparison = comparisons.remove(id);
        if (comparison != null) Fs.deleteTree(comparison.root);
        return true;
    }

    private static byte[] read(Path jar, String name, Entry entry) throws IOException {
        if (entry == null) return null;
        if (entry.size > 16 * 1024 * 1024) return null;
        try (ZipFile zip = new ZipFile(jar.toFile()); InputStream in = zip.getInputStream(zip.getEntry(name))) { return in.readAllBytes(); }
    }

    private static String metadata(Entry entry) {
        return entry == null ? "" : "大小：" + entry.size + " bytes\nSHA-256：" + entry.hash + "\n";
    }

    private String source(byte[] bytes, Path root, ProgressSink progress) throws IOException {
        if (bytes == null) return "";
        ClassFileInfo info = ClassFileInfo.parse(bytes);
        Path classFile = root.resolve(info.entryPath()).normalize();
        if (!classFile.startsWith(root) || info.entryPath().contains("\\")) throw new IOException("class 包名不合法。");
        Files.createDirectories(classFile.getParent()); Files.write(classFile,bytes);
        Decompiler.Result result = decompiler.decompile(classFile,root,info.fqn(),info.major,null,Fs.detectJdks(),progress);
        if (result.text.length() > 1000000) throw new IOException("反编译结果过大，无法显示。请选择其他文件。");
        return result.text;
    }

    private static String text(byte[] bytes) throws java.nio.charset.CharacterCodingException {
        if (bytes == null) return "";
        if (bytes.length > 1024 * 1024) return null;
        for (byte b : bytes) if (b == 0) return null;
        return StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();
    }

    Object diff(Map<String,Object> args, ProgressSink progress) throws IOException {
        Comparison comparison = comparisons.get(Json.str(args,"comparisonId"));
        if (comparison == null) throw new IOException("对比结果已失效，请重新对比。");
        String name = Json.str(args,"name");
        Entry oldEntry = comparison.oldEntries.get(name), newEntry = comparison.newEntries.get(name);
        if (oldEntry == null && newEntry == null) throw new IOException("文件不在当前对比结果中。");
        byte[] oldBytes = read(comparison.left,name,oldEntry), newBytes = read(comparison.right,name,newEntry);
        String oldText = null, newText = null, engine = "文件信息", notice = "二进制或大文件展示大小与 SHA-256，不展示伪造的文本差异。";
        boolean classFile = name.endsWith(".class");
        boolean canRead = (oldEntry == null || oldBytes != null) && (newEntry == null || newBytes != null);
        if (canRead && classFile) {
            oldText = source(oldBytes,comparison.root.resolve("old-class"),progress);
            newText = source(newBytes,comparison.root.resolve("new-class"),progress);
            engine = "CFR / javap"; notice = "反编译结果仅供审阅，左右 JAR 均不会被修改。";
        } else if (canRead) {
            try { oldText = text(oldBytes); newText = text(newBytes); }
            catch (java.nio.charset.CharacterCodingException ignored) { oldText = null; newText = null; }
            if (oldText != null && newText != null) { engine = "UTF-8 文本"; notice = "只读对比，不修改左右 JAR。"; }
        }
        if (oldText == null || newText == null) { oldText = metadata(oldEntry); newText = metadata(newEntry); }
        return Map.of("title",name,"oldText",oldText,"newText",newText,"engine",engine,"notice",notice,
                "leftLabel",oldEntry == null ? "左侧 JAR（不存在）" : "左侧 JAR",
                "rightLabel",newEntry == null ? "右侧 JAR（不存在）" : "右侧 JAR","comparison",true);
    }
}
