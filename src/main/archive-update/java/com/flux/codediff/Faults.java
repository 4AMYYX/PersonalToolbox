package com.flux.codediff;

import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Deterministic failure injection used only by the acceptance harness.
 * Enabled exclusively through the CODEDIFF_FAULT_POINT environment variable
 * of the sidecar process; the UI never exposes a way to arm it.
 *
 * Supported points: write, after-backup, after-commit.
 */
final class Faults {
    private static final AtomicBoolean ARMED_WRITE = new AtomicBoolean(false);
    private static volatile String point = normalize(System.getenv("CODEDIFF_FAULT_POINT"));
    private static final long AFTER_BYTES = parseLong(System.getenv("CODEDIFF_FAULT_AFTER_BYTES"), 0L);

    private Faults() {}

    static final class InjectedFaultException extends IOException {
        private static final long serialVersionUID = 1L;
        InjectedFaultException(String message) { super(message); }
    }

    private static String normalize(String s) {
        if (s == null) return null;
        s = s.trim().toLowerCase(java.util.Locale.ROOT);
        return s.isEmpty() ? null : s;
    }

    private static long parseLong(String s, long def) {
        try { return s == null ? def : Long.parseLong(s.trim()); }
        catch (Exception e) { return def; }
    }

    static void trigger(String p) throws IOException {
        String current = point;
        if (current != null && current.equals(p)) {
            point = null; // one-shot: a retry should be able to succeed
            throw new InjectedFaultException(I18n.t("注入故障（仅验收环境）: " + p,
                    "Injected fault (acceptance environment only): " + p));
        }
    }

    static OutputStream wrap(OutputStream out) {
        if (!"write".equals(point)) return out;
        return new FilterOutputStream(out) {
            private long written;
            @Override public void write(int b) throws IOException {
                out.write(b);
                written++;
                maybeFail();
            }
            @Override public void write(byte[] b, int off, int len) throws IOException {
                out.write(b, off, len);
                written += len;
                maybeFail();
            }
            @Override public void close() throws IOException { out.close(); }
            private void maybeFail() throws IOException {
                if (written > AFTER_BYTES && ARMED_WRITE.compareAndSet(false, true)) {
                    point = null;
                    throw new InjectedFaultException(I18n.t("模拟写入中断（仅验收环境）: write",
                            "Simulated write interruption (acceptance environment only): write"));
                }
            }
        };
    }
}
