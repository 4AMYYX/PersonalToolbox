package com.flux.codediff;

import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/** Snapshot-based, lazy, read-only archive browser. Imported code is never executed. */
final class ArchiveBrowser {
    private static final long MAX_ARCHIVE = 512L * 1024 * 1024;
    private static final int MAX_PREVIEW = 16 * 1024 * 1024;
    private static final class Node {
        String id = UUID.randomUUID().toString(), name, display, kind, entry;
        Path archive, standalone;
        int depth;
        long size;
        Map<String,Node> children;
        Map<String,Object> map() { return Map.of("id",id,"name",name,"path",display,"kind",kind,"size",size,"expandable",kind.equals("directory") || kind.equals("archive")); }
    }
    private static final class Browser {
        Path root;
        Node top;
        Map<String,Node> nodes = new LinkedHashMap<>();
        Map<String,Map<String,Object>> previews = new LinkedHashMap<>();
        Map<String,List<String>> methods = new LinkedHashMap<>();
        java.util.Set<String> invalidArchives = new java.util.HashSet<>();
    }
    private final Map<String,Browser> browsers = new LinkedHashMap<>();
    private final Decompiler decompiler = new Decompiler();

    Object open(Map<String,Object> args) throws IOException {
        Path source = Path.of(Json.str(args,"path"));
        String extension = Fs.extension(source.toString());
        if (!List.of("class","jar","war").contains(extension)) throw new IOException("请选择 class、JAR 或 WAR 文件。");
        if (!Files.isRegularFile(source) || Files.size(source) > MAX_ARCHIVE) throw new IOException("文件无法读取或超过 512 MB。");
        Files.createDirectories(Fs.tempRoot());
        Browser browser = new Browser(); browser.root = Files.createTempDirectory(Fs.tempRoot(),"browser-");
        try {
            Path copy = browser.root.resolve("source." + extension); Files.copy(source,copy);
            Node top = new Node(); top.name = source.getFileName().toString(); top.display = top.name; top.size = Files.size(copy);
            if (extension.equals("class")) {
                if (top.size > MAX_PREVIEW) throw new IOException("class 文件超过 16 MB，无法预览。");
                ClassFileInfo.parse(copy); top.kind = "class"; top.standalone = copy;
            } else { top.kind = "archive"; top.archive = copy; }
            browser.top = top; browser.nodes.put(top.id,top);
            if (top.kind.equals("archive")) scan(browser,top,copy);
            String id = UUID.randomUUID().toString(); browsers.put(id,browser);
            if (browsers.size() > 20) release(browsers.keySet().iterator().next());
            return Map.of("browserId",id,"root",top.map(),"sourcePath",source.toString());
        } catch (IOException | RuntimeException error) { Fs.deleteTree(browser.root); throw error; }
    }

    private static void scan(Browser browser, Node parent, Path archive) throws IOException {
        Map<String,Node> all = new LinkedHashMap<>();
        Map<String,Node> children = new LinkedHashMap<>();
        var seen = new java.util.HashSet<String>();
        long total = 0;
        try (ZipFile zip = new ZipFile(archive.toFile(),StandardCharsets.UTF_8)) {
            var entries = zip.entries();
            while (entries.hasMoreElements()) {
                ZipEntry e = entries.nextElement(); String name = e.getName();
                if (!seen.add(name)) throw new IOException("压缩包包含重复条目：" + name);
                if (seen.size() > 100000 || browser.nodes.size() + all.size() > 200000) throw new IOException("压缩包条目过多，无法展开。");
                if (name.startsWith("/") || name.contains("\\") || name.contains(":")) throw new IOException("压缩包路径不合法：" + name);
                String[] parts = name.split("/");
                for (String part : parts) if (part.isEmpty() || part.equals(".") || part.equals("..")) throw new IOException("压缩包路径不合法：" + name);
                if (e.getSize() < 0) throw new IOException("压缩包条目大小不合法。");
                total += e.getSize(); if(total > 2L * 1024 * 1024 * 1024) throw new IOException("压缩包解压后超过 2 GB，无法展开。");
                Map<String,Node> siblings = children;
                String prefix = "";
                for (int i=0;i<parts.length;i++) {
                    prefix += parts[i];
                    boolean directory = i < parts.length-1 || e.isDirectory();
                    Node node = siblings.get(parts[i]);
                    if (node == null) {
                        node = new Node(); node.name = parts[i]; node.display = parent.display + "!/" + prefix;
                        node.kind = directory ? "directory" : Fs.extension(parts[i]).equals("jar") ? "archive" : Fs.extension(parts[i]).equals("class") ? "class" : "file";
                        node.entry = prefix; node.archive = archive; node.size = directory ? 0 : e.getSize(); node.depth = parent.depth;
                        if (directory) node.children = new LinkedHashMap<>();
                        siblings.put(parts[i],node); all.put(node.id,node);
                    } else if (directory != node.kind.equals("directory")) throw new IOException("压缩包文件及目录重名：" + prefix);
                    if (directory) siblings = node.children;
                    prefix += "/";
                }
            }
        } catch (java.util.zip.ZipException e) { throw new IOException("不是有效的 JAR/WAR，或压缩包已损坏。",e); }
        parent.children = children; browser.nodes.putAll(all);
    }

    private Browser browser(Map<String,Object> args) throws IOException {
        Browser browser = browsers.get(Json.str(args,"browserId"));
        if (browser == null) throw new IOException("反编译文件会话已失效，请重新导入。");
        return browser;
    }
    private Node node(Browser browser, Map<String,Object> args) throws IOException {
        Node node = browser.nodes.get(Json.str(args,"nodeId"));
        if (node == null) throw new IOException("文件不属于当前导入的包。");
        return node;
    }
    private static byte[] bytes(Node node, int limit) throws IOException {
        if (node.size > limit) throw new IOException("文件过大，无法预览（上限 " + limit/1024/1024 + " MB）。");
        if (node.standalone != null) return Files.readAllBytes(node.standalone);
        try (ZipFile zip = new ZipFile(node.archive.toFile(),StandardCharsets.UTF_8); InputStream in = zip.getInputStream(zip.getEntry(node.entry))) {
            byte[] data = in.readNBytes(limit+1);
            CRC32 crc = new CRC32(); crc.update(data);
            if (data.length > limit || data.length != node.size || crc.getValue() != zip.getEntry(node.entry).getCrc()) throw new IOException("文件内容校验失败：" + node.name);
            return data;
        }
    }

    Object children(Map<String,Object> args, ProgressSink progress) throws IOException {
        Browser browser = browser(args); Node node = node(browser,args);
        if (!node.kind.equals("archive") && !node.kind.equals("directory")) return List.of();
        loadNestedArchive(browser,node,progress);
        return node.children.values().stream().sorted(Comparator.comparing((Node n) -> n.kind.equals("directory") || n.kind.equals("archive") ? 0 : 1).thenComparing(n -> n.name,String.CASE_INSENSITIVE_ORDER)).map(Node::map).toList();
    }

    private static void loadNestedArchive(Browser browser, Node node, ProgressSink progress) throws IOException {
        if (node.children != null) return;
        if (node.depth >= 5) throw new IOException("内嵌 JAR 超过 5 层，无法继续展开。");
        if (browser.invalidArchives.contains(node.id)) throw new IOException("内嵌 JAR 无法读取：" + node.name);
        if (progress != null) progress.send("正在索引内嵌 JAR：" + node.name);
        Path copy = browser.root.resolve(UUID.randomUUID() + ".jar");
        try {
            // Bounded streaming avoids loading a whole nested JAR into the Java heap.
            try (ZipFile zip = new ZipFile(node.archive.toFile(),StandardCharsets.UTF_8);
                 InputStream in = zip.getInputStream(zip.getEntry(node.entry)); var out = Files.newOutputStream(copy)) {
                if (node.size > MAX_ARCHIVE) throw new IOException("内嵌 JAR 超过 512 MB。");
                byte[] buffer = new byte[65536]; long size = 0; int n; CRC32 crc = new CRC32();
                while ((n=in.read(buffer)) != -1) { size += n; if (size > MAX_ARCHIVE) throw new IOException("内嵌 JAR 超过 512 MB。"); out.write(buffer,0,n); crc.update(buffer,0,n); }
                ZipEntry entry = zip.getEntry(node.entry);
                if (entry == null || size != node.size || crc.getValue() != entry.getCrc()) throw new IOException("内嵌 JAR 校验失败。");
            }
            node.depth++; try { scan(browser,node,copy); } finally { node.depth--; }
        } catch (IOException | RuntimeException error) {
            browser.invalidArchives.add(node.id); Files.deleteIfExists(copy); throw error;
        }
    }

    Object classes(Map<String,Object> args, ProgressSink progress) throws IOException {
        Browser browser = browser(args);
        // Index embedded JARs across a WAR without requiring the user to expand every tree node.
        while (true) {
            List<Node> pending = browser.nodes.values().stream().filter(n -> n.kind.equals("archive") && n.children == null && !browser.invalidArchives.contains(n.id)).toList();
            if (pending.isEmpty()) break;
            for (Node archive : pending) {
                try { loadNestedArchive(browser,archive,progress); }
                catch (IOException ignored) { browser.invalidArchives.add(archive.id); }
            }
        }
        String source = args.get("source") instanceof String text ? text : "";
        var identifiers = new java.util.HashSet<String>();
        var matcher = java.util.regex.Pattern.compile("[A-Za-z_$][\\w$]*").matcher(source);
        while (matcher.find()) identifiers.add(matcher.group());
        List<Map<String,Object>> result = new ArrayList<>();
        for (Node node : browser.nodes.values()) {
            if (!node.kind.equals("class") || node.entry == null || !node.entry.endsWith(".class")) continue;
            String name = node.entry;
            for (String prefix : List.of("WEB-INF/classes/", "BOOT-INF/classes/")) {
                if (name.startsWith(prefix)) { name = name.substring(prefix.length()); break; }
            }
            name = name.substring(0, name.length() - 6).replace('/', '.').replace('$', '.');
            String simpleName = name.substring(name.lastIndexOf('.') + 1);
            List<String> methods = List.of();
            if (!source.isEmpty() && (identifiers.contains(simpleName) || identifiers.contains(node.name.replaceFirst("\\.class$", "")))) {
                methods = browser.methods.get(node.id);
                if (methods == null) {
                    try { methods = ClassFileInfo.parse(bytes(node, MAX_PREVIEW)).methods.stream().sorted().toList(); }
                    catch (IOException ignored) { methods = List.of(); }
                    browser.methods.put(node.id, methods);
                }
            }
            result.add(Map.of("id", node.id, "name", name, "methods", methods));
        }
        return result;
    }

    Object view(Map<String,Object> args, ProgressSink progress) throws IOException {
        Browser browser = browser(args); Node node = node(browser,args);
        if (node.kind.equals("archive") || node.kind.equals("directory")) throw new IOException("请选择一个 class 或资源文件。");
        if (browser.previews.containsKey(node.id)) return browser.previews.get(node.id);
        Map<String,Object> out = new LinkedHashMap<>(); out.put("title",node.display);
        if (node.kind.equals("class")) {
            byte[] data = bytes(node,MAX_PREVIEW); ClassFileInfo info = ClassFileInfo.parse(data);
            Path root = browser.root.resolve("code").resolve(node.id), classFile = root.resolve(info.entryPath()).normalize();
            if (!classFile.startsWith(root) || info.entryPath().contains("\\")) throw new IOException("class 包名不合法。");
            Files.createDirectories(classFile.getParent()); Files.write(classFile,data);
            Decompiler.Result result = decompiler.decompile(classFile,root,info.fqn(),info.major,null,Fs.detectJdks(),progress);
            if (result.text.length() > 1000000) throw new IOException("反编译结果过大，无法显示。");
            out.put("text",result.text); out.put("engine",result.engine); out.put("language","java");
            out.put("notice",result.fallbackReason == null ? "Java " + info.javaVersion() + " · 反编译结果只读" : result.fallbackReason);
        } else {
            String text = null;
            if (node.size <= 1024 * 1024) {
                byte[] data = bytes(node,1024*1024); boolean binary = false;
                for (byte b : data) if (b == 0) { binary = true; break; }
                if (!binary) try { text = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(data)).toString(); }
                catch (java.nio.charset.CharacterCodingException ignored) { }
            }
            out.put("text",text == null ? "文件：" + node.display + "\n大小：" + node.size + " bytes\n\n此文件为二进制、非 UTF-8 或超过 1 MB，不提供文本预览。" : text);
            out.put("engine",text == null ? "文件信息" : "UTF-8 文本"); out.put("notice","只读查看，不修改原包"); out.put("language","text");
        }
        browser.previews.put(node.id,out);
        while (browser.previews.size() > 12) browser.previews.remove(browser.previews.keySet().iterator().next());
        return out;
    }

    Object copyPath(Map<String,Object> args) throws IOException {
        Browser browser=browser(args);Node node=node(browser,args);
        if(node.kind.equals("class")) return ClassFileInfo.parse(bytes(node,MAX_PREVIEW)).fqn();
        String path=node.entry==null?node.name:node.entry;
        if(path.startsWith("WEB-INF/classes/"))path=path.substring("WEB-INF/classes/".length());
        return path.replace('/','.');
    }

    Object release(String id) throws IOException { Browser browser = browsers.remove(id); if (browser != null) Fs.deleteTree(browser.root); return true; }
}
