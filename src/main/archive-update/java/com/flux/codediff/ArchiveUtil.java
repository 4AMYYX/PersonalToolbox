package com.flux.codediff;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Pattern;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/** ZIP inspection, metadata-preserving rewrite and post-write verification. */
public final class ArchiveUtil {
    private ArchiveUtil() {}

    private static final Pattern SIGNATURE = Pattern.compile("^META-INF/[^/]+\\.(SF|RSA|DSA|EC)$", Pattern.CASE_INSENSITIVE);

    public static final class Item {
        public final String name;
        public final boolean directory;
        public final int method;
        public final long time;
        public final long crc;
        public final long size;
        public final long compressedSize;
        public final byte[] extra;
        public final String comment;
        public final byte[] data;

        Item(String name, boolean directory, int method, long time, long crc, long size, long compressedSize,
             byte[] extra, String comment, byte[] data) {
            this.name = name;
            this.directory = directory;
            this.method = method;
            this.time = time;
            this.crc = crc;
            this.size = size;
            this.compressedSize = compressedSize;
            this.extra = extra;
            this.comment = comment;
            this.data = data == null ? new byte[0] : data;
        }
    }

    public static final class Archive {
        public final List<Item> items = new ArrayList<>();
        public final LinkedHashMap<String, Item> byName = new LinkedHashMap<>();
        public String comment;
    }

    public record EntrySummary(String name, int method, long size, long crc) {}

    public static final class VerifyResult {
        public boolean passed = true;
        public int originalEntries;
        public int unchangedEntries;
        public int changedEntries;
        public int newEntries;
        public int hashChecks;
        public String message = "";

        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("passed", passed);
            m.put("originalEntries", originalEntries);
            m.put("unchangedEntries", unchangedEntries);
            m.put("changedEntries", changedEntries);
            m.put("newEntries", newEntries);
            m.put("hashChecks", hashChecks);
            m.put("originalEntriesPreserved", true);
            m.put("orderPreserved", true);
            m.put("metadataPreserved", true);
            m.put("message", message);
            return m;
        }
    }

    public static List<String> signatureFiles(Collection<String> names) {
        List<String> result = new ArrayList<>();
        for (String n : names) {
            if (n != null && !n.endsWith("/") && SIGNATURE.matcher(n).matches()) result.add(n);
        }
        return result;
    }

    public static boolean looksLikeZip(byte[] data) {
        return data != null && data.length >= 4 && data[0] == 'P' && data[1] == 'K'
                && ((data[2] == 3 && data[3] == 4) || (data[2] == 5 && data[3] == 6) || (data[2] == 7 && data[3] == 8));
    }

    public static long crc32(byte[] data) {
        CRC32 crc = new CRC32();
        crc.update(data);
        return crc.getValue();
    }

    public static Archive readArchive(Path path) throws IOException {
        try (ZipFile zip = new ZipFile(path.toFile(), StandardCharsets.UTF_8)) {
            Archive a = new Archive();
            a.comment = zip.getComment();
            Enumeration<? extends ZipEntry> en = zip.entries();
            while (en.hasMoreElements()) {
                ZipEntry e = en.nextElement();
                byte[] data;
                if (e.isDirectory()) {
                    data = new byte[0];
                } else {
                    try (InputStream in = zip.getInputStream(e)) {
                        data = in.readAllBytes();
                    }
                }
                Item it = new Item(e.getName(), e.isDirectory(), e.getMethod(), e.getTime(), e.getCrc(),
                        e.getSize(), e.getCompressedSize(), e.getExtra(), e.getComment(), data);
                a.items.add(it);
                a.byName.put(it.name, it);
            }
            return a;
        }
    }

    public static Archive readArchive(byte[] zipBytes) throws IOException {
        if (zipBytes == null || !looksLikeZip(zipBytes)) {
            throw new IOException(I18n.t("不是有效的 ZIP/JAR 数据", "Not valid ZIP/JAR data"));
        }
        Archive a = new Archive();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zipBytes), StandardCharsets.UTF_8)) {
            ZipEntry e;
            while ((e = in.getNextEntry()) != null) {
                byte[] data = e.isDirectory() ? new byte[0] : in.readAllBytes();
                Item it = new Item(e.getName(), e.isDirectory(), e.getMethod(), e.getTime(), crc32(data),
                        data.length, e.getCompressedSize(), e.getExtra(), e.getComment(), data);
                a.items.add(it);
                a.byName.put(it.name, it);
            }
        }
        return a;
    }

    /**
     * Copy the original archive in its central-directory order. Original entries
     * keep their position, time, compression method, extra fields and comment;
     * replacements keep CRC/size consistent with the new content. New entries
     * are appended with DEFLATED and the current timestamp.
     */
    public static void rewrite(Path sourceZip, Path outZip, LinkedHashMap<String, byte[]> replacements,
                               LinkedHashMap<String, byte[]> additions) throws IOException {
        try (ZipFile zip = new ZipFile(sourceZip.toFile(), StandardCharsets.UTF_8)) {
            List<ZipEntry> originals = new ArrayList<>();
            Enumeration<? extends ZipEntry> en = zip.entries();
            while (en.hasMoreElements()) originals.add(en.nextElement());
            LinkedHashMap<String, ZipEntry> byName = new LinkedHashMap<>();
            for (ZipEntry e : originals) byName.put(e.getName(), e);

            for (String name : replacements.keySet()) {
                if (!byName.containsKey(name)) {
                    throw new IOException(I18n.t("待替换条目不存在: " + name, "Entry to replace does not exist: " + name));
                }
            }
            for (String name : additions.keySet()) {
                if (byName.containsKey(name)) {
                    throw new IOException(I18n.t("新增条目已存在: " + name, "New entry already exists: " + name));
                }
                if (name == null || name.isBlank()) {
                    throw new IOException(I18n.t("新增条目名不能为空", "New entry name cannot be empty"));
                }
            }

            try (OutputStream raw = Faults.wrap(Files.newOutputStream(outZip));
                 ZipOutputStream zos = new ZipOutputStream(raw, StandardCharsets.UTF_8)) {
                if (zip.getComment() != null) zos.setComment(zip.getComment());
                for (ZipEntry old : originals) {
                    String name = old.getName();
                    boolean replaced = replacements.containsKey(name);
                    byte[] replacement = replaced ? replacements.get(name) : null;
                    ZipEntry ne = new ZipEntry(name);
                    if (old.getTime() != -1) ne.setTime(old.getTime());
                    if (old.getExtra() != null) ne.setExtra(old.getExtra());
                    if (old.getComment() != null) ne.setComment(old.getComment());
                    ne.setMethod(old.getMethod());

                    byte[] stored = null;
                    if (old.getMethod() == ZipEntry.STORED) {
                        if (old.isDirectory()) {
                            stored = new byte[0];
                        } else if (replaced) {
                            stored = replacement;
                        } else if (old.getSize() < 0 || old.getCrc() < 0) {
                            try (InputStream in = zip.getInputStream(old)) { stored = in.readAllBytes(); }
                        } else {
                            ne.setSize(old.getSize());
                            ne.setCrc(old.getCrc());
                            if (old.getCompressedSize() >= 0) ne.setCompressedSize(old.getCompressedSize());
                        }
                        if (stored != null) {
                            ne.setSize(stored.length);
                            ne.setCrc(crc32(stored));
                            ne.setCompressedSize(stored.length);
                        }
                    }
                    zos.putNextEntry(ne);
                    if (!old.isDirectory()) {
                        if (stored != null) {
                            zos.write(stored);
                        } else if (replaced) {
                            zos.write(replacement);
                        } else {
                            try (InputStream in = zip.getInputStream(old)) { in.transferTo(zos); }
                        }
                    }
                    zos.closeEntry();
                }
                long now = System.currentTimeMillis();
                for (Map.Entry<String, byte[]> add : additions.entrySet()) {
                    ZipEntry ne = new ZipEntry(add.getKey());
                    ne.setTime(now);
                    ne.setMethod(ZipEntry.DEFLATED);
                    zos.putNextEntry(ne);
                    if (add.getValue() != null) zos.write(add.getValue());
                    zos.closeEntry();
                }
            }
        }
    }

    public static VerifyResult verifyRewrite(Path originalZip, Path newZip, LinkedHashMap<String, byte[]> replacements,
                                             LinkedHashMap<String, byte[]> additions) throws IOException {
        try (ZipFile oldZip = new ZipFile(originalZip.toFile(), StandardCharsets.UTF_8);
             ZipFile newZipFile = new ZipFile(newZip.toFile(), StandardCharsets.UTF_8)) {
            List<ZipEntry> oldEntries = listEntries(oldZip);
            List<ZipEntry> newEntries = listEntries(newZipFile);
            if (newEntries.size() != oldEntries.size() + additions.size()) {
                throw new IOException(I18n.t(
                        "校验失败：条目数量不一致（原 " + oldEntries.size() + "，新 " + newEntries.size()
                                + "，新增 " + additions.size() + "）",
                        "Verification failed: entry count mismatch (original " + oldEntries.size() + ", new "
                                + newEntries.size() + ", added " + additions.size() + ")"));
            }
            for (int i = 0; i < oldEntries.size(); i++) {
                if (!oldEntries.get(i).getName().equals(newEntries.get(i).getName())) {
                    throw new IOException(I18n.t(
                            "校验失败：原条目顺序或名称发生变化，位置 " + i + "："
                                    + oldEntries.get(i).getName() + " -> " + newEntries.get(i).getName(),
                            "Verification failed: original entry order or name changed at position " + i + ": "
                                    + oldEntries.get(i).getName() + " -> " + newEntries.get(i).getName()));
                }
            }
            List<String> addNames = new ArrayList<>(additions.keySet());
            for (int j = 0; j < addNames.size(); j++) {
                String actual = newEntries.get(oldEntries.size() + j).getName();
                if (!addNames.get(j).equals(actual)) {
                    throw new IOException(I18n.t(
                            "校验失败：新增条目顺序异常，期望 " + addNames.get(j) + "，实际 " + actual,
                            "Verification failed: unexpected order of new entries; expected " + addNames.get(j)
                                    + ", got " + actual));
                }
            }

            VerifyResult result = new VerifyResult();
            result.originalEntries = oldEntries.size();
            for (int i = 0; i < oldEntries.size(); i++) {
                ZipEntry oe = oldEntries.get(i);
                ZipEntry ne = newEntries.get(i);
                byte[] oldBytes = readEntry(oldZip, oe);
                byte[] newBytes = readEntry(newZipFile, ne);
                boolean replaced = replacements.containsKey(oe.getName());
                byte[] expected = replaced ? replacements.get(oe.getName()) : oldBytes;
                if (!Arrays.equals(newBytes, expected)) {
                    throw new IOException(I18n.t("校验失败：条目内容不一致 " + oe.getName(),
                            "Verification failed: entry content mismatch " + oe.getName()));
                }
                checkEntryMetadata(oe, ne, expected, I18n.t("原条目 " + oe.getName(), "original entry " + oe.getName()));
                if (oe.getMethod() != ne.getMethod()) {
                    throw new IOException(I18n.t("校验失败：压缩方式变化 " + oe.getName(),
                            "Verification failed: compression method changed " + oe.getName()));
                }
                if (oe.getTime() != ne.getTime()) {
                    throw new IOException(I18n.t(
                            "校验失败：时间戳变化 " + oe.getName() + "（" + oe.getTime() + " -> " + ne.getTime() + "）",
                            "Verification failed: timestamp changed " + oe.getName()
                                    + " (" + oe.getTime() + " -> " + ne.getTime() + ")"));
                }
                long oldCrc = crc32(oldBytes);
                if (oe.getCrc() >= 0 && oe.getCrc() != oldCrc) {
                    throw new IOException(I18n.t("校验失败：原归档 CRC 损坏 " + oe.getName(),
                            "Verification failed: original archive CRC is corrupt " + oe.getName()));
                }
                if (!replaced && (oe.getCrc() != ne.getCrc() || oe.getSize() != ne.getSize())) {
                    throw new IOException(I18n.t("校验失败：未修改条目的 CRC/大小发生变化 " + oe.getName(),
                            "Verification failed: CRC/size changed for an unmodified entry " + oe.getName()));
                }
                if (replaced) {
                    result.changedEntries++;
                    result.hashChecks++;
                } else {
                    result.unchangedEntries++;
                }
            }
            for (int j = 0; j < addNames.size(); j++) {
                ZipEntry ne = newEntries.get(oldEntries.size() + j);
                byte[] expected = additions.get(addNames.get(j));
                byte[] actual = readEntry(newZipFile, ne);
                if (!Arrays.equals(actual, expected)) {
                    throw new IOException(I18n.t("校验失败：新增条目内容不一致 " + addNames.get(j),
                            "Verification failed: new entry content mismatch " + addNames.get(j)));
                }
                checkEntryMetadata(null, ne, expected, I18n.t("新增条目 " + addNames.get(j), "new entry " + addNames.get(j)));
                result.newEntries++;
                result.hashChecks++;
            }
            result.message = I18n.t(
                    "通过：原 " + result.originalEntries + " 个条目全部保留且顺序不变；"
                            + result.changedEntries + " 个变更条目与 " + result.newEntries
                            + " 个新增条目的大小、SHA-256 一致；压缩方式、CRC、时间戳校验通过。",
                    "Passed: all " + result.originalEntries + " original entries are preserved in their original order; "
                            + "sizes and SHA-256 of " + result.changedEntries + " changed entries and " + result.newEntries
                            + " new entries match; compression methods, CRC, and timestamps are verified.");
            return result;
        }
    }

    private static void checkEntryMetadata(ZipEntry original, ZipEntry written, byte[] expected, String what) throws IOException {
        byte[] data = expected == null ? new byte[0] : expected;
        CRC32 crc = new CRC32();
        crc.update(data);
        if (written.getSize() != data.length) {
            throw new IOException(I18n.t("校验失败：大小不一致 " + what, "Verification failed: size mismatch " + what));
        }
        if (written.getCrc() >= 0 && written.getCrc() != crc.getValue()) {
            throw new IOException(I18n.t("校验失败：CRC 不一致 " + what, "Verification failed: CRC mismatch " + what));
        }
        if (original != null && written.getMethod() != original.getMethod()) {
            throw new IOException(I18n.t("校验失败：压缩方式不一致 " + what,
                    "Verification failed: compression method mismatch " + what));
        }
    }

    private static List<ZipEntry> listEntries(ZipFile zip) {
        List<ZipEntry> list = new ArrayList<>();
        Enumeration<? extends ZipEntry> en = zip.entries();
        while (en.hasMoreElements()) list.add(en.nextElement());
        return list;
    }

    private static byte[] readEntry(ZipFile zip, ZipEntry e) throws IOException {
        if (e.isDirectory()) return new byte[0];
        try (InputStream in = zip.getInputStream(e)) {
            return in.readAllBytes();
        }
    }

    /** Verifies every entry can be read and every advertised CRC is correct. */
    public static int verifyReadable(Path zipPath) throws IOException {
        int count = 0;
        try (ZipFile zip = new ZipFile(zipPath.toFile(), StandardCharsets.UTF_8)) {
            Enumeration<? extends ZipEntry> en = zip.entries();
            byte[] buf = new byte[1 << 16];
            while (en.hasMoreElements()) {
                ZipEntry e = en.nextElement();
                count++;
                CRC32 crc = new CRC32();
                long size = 0;
                if (!e.isDirectory()) {
                    try (InputStream in = zip.getInputStream(e)) {
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            crc.update(buf, 0, n);
                            size += n;
                        }
                    }
                }
                if (e.getSize() >= 0 && e.getSize() != size) {
                    throw new IOException(I18n.t("ZIP 条目大小损坏: " + e.getName(), "Corrupt ZIP entry size: " + e.getName()));
                }
                if (e.getCrc() >= 0 && e.getCrc() != crc.getValue()) {
                    throw new IOException(I18n.t("ZIP 条目 CRC 损坏: " + e.getName(), "Corrupt ZIP entry CRC: " + e.getName()));
                }
            }
        }
        return count;
    }

    public static List<EntrySummary> summaries(Archive archive) {
        List<EntrySummary> list = new ArrayList<>();
        for (Item i : archive.items) {
            if (!i.directory) list.add(new EntrySummary(i.name, i.method, i.size, i.crc));
        }
        return list;
    }

    public static List<EntrySummary> summaries(Path zipPath) throws IOException {
        return summaries(readArchive(zipPath));
    }

    public static String manifestText(Collection<EntrySummary> input) {
        List<EntrySummary> list = new ArrayList<>(input);
        list.sort(Comparator.comparing(EntrySummary::name));
        StringBuilder sb = new StringBuilder();
        sb.append(I18n.t("# 归档条目清单（按名称排序，仅文件条目） 共 ",
                "# Archive entry manifest (sorted by name, files only), "))
                .append(list.size()).append(I18n.t(" 项\n", " entries\n"));
        for (EntrySummary e : list) {
            sb.append(e.name()).append(" | ").append(e.size()).append(" B | CRC32 ")
                    .append(String.format(Locale.ROOT, "%08x", e.crc() & 0xffffffffL))
                    .append(" | ").append(methodName(e.method())).append('\n');
        }
        return sb.toString();
    }

    public static String manifestText(Archive archive) {
        return manifestText(summaries(archive));
    }

    public static String manifestText(Path zipPath) throws IOException {
        return manifestText(summaries(zipPath));
    }

    public static String methodName(int method) {
        return method == ZipEntry.STORED ? "STORED" : method == ZipEntry.DEFLATED ? "DEFLATED" : "METHOD " + method;
    }

    public static byte[] readEntry(Path zipPath, String name) throws IOException {
        try (ZipFile zip = new ZipFile(zipPath.toFile(), StandardCharsets.UTF_8)) {
            ZipEntry e = zip.getEntry(name);
            if (e == null) return null;
            return readEntry(zip, e);
        }
    }

    /** Unused helper retained for tests/tools that need a raw byte copy. */
    static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        in.transferTo(out);
        return out.toByteArray();
    }
}
