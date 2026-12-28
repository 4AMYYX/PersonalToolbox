package com.flux.codediff;

/**
 * Per-request message language for the JSON-Lines sidecar.
 *
 * <p>The sidecar handles each request (including all of its progress
 * callbacks) synchronously on the reader thread, so a {@link ThreadLocal}
 * keeps the active language isolated per request. Chinese is the default and
 * the fallback for any missing or unknown {@code lang} value; English is used
 * only when the request carries {@code "lang": "en"}.</p>
 */
final class I18n {
    private static final ThreadLocal<Boolean> ENGLISH = ThreadLocal.withInitial(() -> Boolean.FALSE);

    private I18n() {}

    /** Sets the active language for the current request. */
    static void set(String lang) {
        ENGLISH.set(lang != null && "en".equalsIgnoreCase(lang.trim()));
    }

    /** Resets the active language to Chinese; called before every request. */
    static void reset() {
        ENGLISH.set(Boolean.FALSE);
    }

    static boolean isEnglish() {
        return Boolean.TRUE.equals(ENGLISH.get());
    }

    /** Returns {@code zh} unless the current request selected English, then {@code en}. */
    static String t(String zh, String en) {
        return isEnglish() ? en : zh;
    }
}
