package com.flux.codediff;

import java.io.ByteArrayInputStream;
import java.io.DataInputStream;
import java.io.EOFException;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * Parses just enough of a JVM class file (constant pool, class header,
 * InnerClasses attribute) to identify the class without trusting its filename.
 */
public final class ClassFileInfo {
    public final String internalName;
    public final String packagePath;
    public final String packageName;
    public final String simpleName;
    public final String outerInternalName;
    public final boolean inner;
    public final int major;
    public final int minor;
    public final Set<String> methods;

    private ClassFileInfo(String internalName, String outerInternalName, boolean inner, int major, int minor, Set<String> methods) {
        this.internalName = internalName;
        int slash = internalName.lastIndexOf('/');
        this.packagePath = slash < 0 ? "" : internalName.substring(0, slash);
        this.packageName = packagePath.replace('/', '.');
        this.simpleName = slash < 0 ? internalName : internalName.substring(slash + 1);
        this.inner = inner;
        this.outerInternalName = outerInternalName;
        this.major = major;
        this.minor = minor;
        this.methods = Set.copyOf(methods);
    }

    public String entryPath() { return internalName + ".class"; }
    public String fqn() { return internalName.replace('/', '.'); }
    public String outerFqn() { return outerInternalName.replace('/', '.'); }
    public String javaVersion() { return majorToJava(major); }

    /** Prefix shared by an outer class and all of its nested classes. */
    public String familySimpleName() {
        int dollar = simpleName.indexOf('$');
        return dollar > 0 ? simpleName.substring(0, dollar) : simpleName;
    }

    public static ClassFileInfo parse(Path p) throws IOException {
        return parse(Files.readAllBytes(p));
    }

    public static ClassFileInfo parse(byte[] data) throws IOException {
        try (DataInputStream in = new DataInputStream(new ByteArrayInputStream(data))) {
            int magic = in.readInt();
            if (magic != 0xCAFEBABE) {
                throw new IOException(I18n.t("不是有效的 class 文件（魔数不匹配）", "Not a valid class file (bad magic number)"));
            }
            int minor = in.readUnsignedShort();
            int major = in.readUnsignedShort();
            int cpCount = in.readUnsignedShort();
            if (cpCount < 1) throw new IOException(I18n.t("常量池计数非法", "Invalid constant pool count"));
            String[] utf8 = new String[cpCount];
            int[] classNameIdx = new int[cpCount];
            for (int i = 1; i < cpCount; i++) {
                int tag = in.readUnsignedByte();
                switch (tag) {
                    case 1 -> utf8[i] = in.readUTF();
                    case 3, 4, 9, 10, 11, 12, 17, 18 -> in.readInt();
                    case 5, 6 -> { in.readLong(); i++; }
                    case 7 -> classNameIdx[i] = in.readUnsignedShort();
                    case 8, 16, 19, 20 -> in.readUnsignedShort();
                    case 15 -> { in.readUnsignedByte(); in.readUnsignedShort(); }
                    default -> throw new IOException(I18n.t("未知的常量池 tag: " + tag, "Unknown constant pool tag: " + tag));
                }
            }
            String[] classNames = new String[cpCount];
            for (int i = 1; i < cpCount; i++) {
                if (classNameIdx[i] > 0) {
                    if (classNameIdx[i] >= cpCount) {
                        throw new IOException(I18n.t("常量池 Class 索引越界", "Constant pool Class index out of range"));
                    }
                    classNames[i] = utf8[classNameIdx[i]];
                }
            }
            in.readUnsignedShort(); // access_flags
            int thisClass = in.readUnsignedShort();
            in.readUnsignedShort(); // super_class
            String internal;
            boolean moduleInfo = false;
            if (thisClass == 0) {
                // module-info.class has no this_class; use its conventional name.
                internal = "module-info";
                moduleInfo = true;
            } else {
                if (thisClass >= cpCount || classNames[thisClass] == null) {
                    throw new IOException(I18n.t("无法解析 this_class 类名", "Cannot resolve the this_class class name"));
                }
                internal = classNames[thisClass];
            }
            int interfaces = in.readUnsignedShort();
            in.skipNBytes((long) interfaces * 2L);
            skipMembers(in, null, utf8);
            Set<String> methods = new LinkedHashSet<>();
            skipMembers(in, methods, utf8);

            boolean inner = false;
            String outer = null;
            boolean foundInnerAttr = false;
            if (!moduleInfo) {
                int attrs = in.readUnsignedShort();
                for (int a = 0; a < attrs; a++) {
                    int nameIdx = in.readUnsignedShort();
                    long len = Integer.toUnsignedLong(in.readInt());
                    String attrName = nameIdx > 0 && nameIdx < cpCount ? utf8[nameIdx] : null;
                    if ("InnerClasses".equals(attrName) && len >= 2) {
                        int count = in.readUnsignedShort();
                        long expected = 2L + (long) count * 8L;
                        boolean match = false;
                        for (int c = 0; c < count; c++) {
                            int innerIdx = in.readUnsignedShort();
                            int outerIdx = in.readUnsignedShort();
                            int innerNameIdx = in.readUnsignedShort();
                            in.readUnsignedShort(); // inner_class_access_flags
                            String innerName = innerIdx > 0 && innerIdx < cpCount ? classNames[innerIdx] : null;
                            if (internal.equals(innerName)) {
                                match = true;
                                if (outerIdx > 0 && outerIdx < cpCount) outer = classNames[outerIdx];
                                inner = outerIdx > 0 || innerNameIdx > 0;
                            }
                        }
                        long remaining = len - expected;
                        if (remaining > 0) in.skipNBytes(remaining);
                        else if (remaining < 0) {
                            throw new IOException(I18n.t("InnerClasses 属性长度非法", "Invalid InnerClasses attribute length"));
                        }
                        if (match) foundInnerAttr = true;
                    } else {
                        in.skipNBytes(len);
                    }
                }
            }
            if (!foundInnerAttr && !moduleInfo) {
                int dollar = internal.lastIndexOf('$');
                int slash = internal.lastIndexOf('/');
                if (dollar > slash + 1) {
                    inner = true;
                    String base = internal.substring(0, dollar);
                    outer = base;
                }
            }
            if (outer == null) outer = inner ? deriveOuter(internal) : internal;
            return new ClassFileInfo(internal, outer, inner, major, minor, methods);
        } catch (EOFException e) {
            throw new IOException(I18n.t("class 文件不完整", "Incomplete class file"), e);
        } catch (RuntimeException e) {
            throw new IOException(I18n.t("解析 class 文件失败: " + e.getMessage(), "Failed to parse class file: " + e.getMessage()), e);
        }
    }

    private static void skipMembers(DataInputStream in, Set<String> names, String[] utf8) throws IOException {
        int count = in.readUnsignedShort();
        for (int i = 0; i < count; i++) {
            in.readUnsignedShort(); // access
            int nameIdx = in.readUnsignedShort();
            int descriptorIdx = in.readUnsignedShort();
            if (names != null && nameIdx > 0 && nameIdx < utf8.length && descriptorIdx > 0 && descriptorIdx < utf8.length
                    && utf8[nameIdx] != null && utf8[descriptorIdx] != null) {
                names.add(utf8[nameIdx] + "/" + methodParameterCount(utf8[descriptorIdx]));
            }
            int attrs = in.readUnsignedShort();
            for (int a = 0; a < attrs; a++) {
                in.readUnsignedShort();
                long len = Integer.toUnsignedLong(in.readInt());
                in.skipNBytes(len);
            }
        }
    }

    private static int methodParameterCount(String descriptor) {
        if (descriptor.isEmpty() || descriptor.charAt(0) != '(') return -1;
        int count = 0;
        for (int i = 1; i < descriptor.length() && descriptor.charAt(i) != ')'; count++) {
            char type = descriptor.charAt(i++);
            while (type == '[' && i < descriptor.length()) type = descriptor.charAt(i++);
            if (type == 'L') {
                int end = descriptor.indexOf(';', i);
                if (end < 0) return -1;
                i = end + 1;
            }
        }
        return count;
    }

    private static String deriveOuter(String internal) {
        int slash = internal.lastIndexOf('/');
        int dollar = internal.lastIndexOf('$');
        if (dollar <= slash + 1) return internal;
        return internal.substring(0, dollar);
    }

    public static String majorToJava(int major) {
        if (major >= 45 && major <= 48) return "1." + (major - 44);
        if (major >= 49) return String.valueOf(major - 44);
        return I18n.t("未知(" + major + ")", "unknown(" + major + ")");
    }

    /** Minimum JDK feature release that can run a class of this major version. */
    public static int requiredJava(int major) {
        if (major < 45) return 8;
        int feature = major - 44;
        return Math.max(8, feature);
    }
}
