package com.flux.codediff;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Entry point. The only supported mode is --stdio: newline-delimited JSON on
 * stdin/stdout. No HTTP server, port or web service is opened.
 */
public final class Main {
    private Main() {}

    public static void main(String[] args) throws Exception {
        if (!Arrays.asList(args).contains("--stdio")) {
            System.err.println("CodeDiff Core: 请使用 --stdio（JSON-Lines 协议）。不提供 HTTP 服务。");
            System.exit(2);
        }
        System.setProperty("java.awt.headless", "true");
        Fs.cleanupOldTemp();
        CoreService core = new CoreService();
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8), 1 << 16);
        BufferedWriter out = new BufferedWriter(new OutputStreamWriter(System.out, StandardCharsets.UTF_8), 1 << 16);
        Object writeLock = new Object();
        String line;
        while ((line = in.readLine()) != null) {
            if (line.isBlank()) continue;
            // Every request starts from the Chinese default; lang is read from
            // this request's args below, so a missing lang never keeps English.
            I18n.reset();
            Object id = null;
            try {
                Object parsed = Json.parse(line);
                Map<String, Object> req = Json.asObject(parsed, "请求");
                id = req.get("id");
                String cmd = Json.str(req, "cmd");
                Map<String, Object> cmdArgs;
                Object rawArgs = req.get("args");
                cmdArgs = rawArgs == null ? new LinkedHashMap<>() : Json.asObject(rawArgs, "args");
                I18n.set(Json.str(cmdArgs, "lang"));
                if (cmd == null || cmd.isBlank()) throw new IllegalArgumentException(I18n.t("缺少 cmd", "missing cmd"));
                final Object progressId = id;
                ProgressSink progress = msg -> {
                    try {
                        emit(out, writeLock, Model.obj("event", "progress", "id", progressId, "message", msg));
                    } catch (IOException e) {
                        throw new UncheckedIOException(e);
                    }
                };
                Object data = core.handle(cmd, cmdArgs, progress);
                emit(out, writeLock, Model.obj("id", id, "ok", true, "data", data));
            } catch (Throwable t) {
                String msg = t.getMessage();
                if (msg == null || msg.isBlank()) msg = t.getClass().getSimpleName();
                if (!(t instanceof IOException) && !(t instanceof IllegalArgumentException)) {
                    System.err.println("[codediff] 未预期错误: " + t);
                }
                try {
                    emit(out, writeLock, Model.obj("id", id, "ok", false, "error", msg));
                } catch (IOException e) {
                    System.err.println("[codediff] 无法写入响应，sidecar 退出: " + e.getMessage());
                    return;
                }
            }
        }
    }

    private static void emit(BufferedWriter out, Object lock, Map<String, Object> message) throws IOException {
        String line = Json.stringify(message);
        synchronized (lock) {
            out.write(line);
            out.write('\n');
            out.flush();
        }
    }
}
