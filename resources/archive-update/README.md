# 更新工具运行资源

- Java 核心源码：`src/main/archive-update/java/com/flux/codediff/`，由用户提供的本地 CodeDiffTools 项目迁入后独立维护。
- `core.json` 指向当前 Java 核心 JAR。构建产物使用源码哈希命名，开发时不覆盖仍被旧客户端占用的文件。
- `cfr-0.152.jar` 复用 CodeDiffTools 提供的本地副本，许可见同目录 `CFR-LICENSE.txt`；上游：[CFR 0.152](https://github.com/leibnitz27/cfr/tree/0.152)。
- `runtime/` 当前复用本地 CodeDiffTools 的 Java 17 精简运行时，保留其 legal 目录。运行时目录由 Git 忽略，构建缺失时由 JDK 17+ 的 jlink 本地生成。
- 开发构建命令：`npm run build:update-core`。可用 `TOOLBOX_BUILD_JDK` 指定完整 JDK 17+；打包前会执行同一构建脚本。
- electron-builder 通过 `extraResources` 将此目录复制到安装包的 `resources/archive-update`，终端用户无需安装 Java，无需另行运行 CodeDiffTools。

不在此目录放入用户选择的 JAR/WAR/class。快照仅写入操作系统临时目录 `personal-toolbox-archive-update`，用户导入路径和报文只保存在当前工具会话。
