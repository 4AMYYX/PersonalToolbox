package com.flux.codediff;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Line-level review statistics used by the diff dialog. This is an independent
 * implementation based on a classic longest-common-subsequence table; Monaco
 * performs the actual visual diff in the renderer.
 */
public final class LineDiff {
    private LineDiff() {}

    /** Maximum DP cells before falling back to paired line replacement. */
    private static final long MAX_TABLE_CELLS = 6_000_000L;

    public record Row(String type, int ln, int rn, String lt, String rt) {}

    public record Stats(int added, int removed, int modified) {}

    private record Edit(int kind, int oldIndex, int newIndex) {}
    // kind: 0 = equal, 1 = removed from old, 2 = added in new

    public static List<String> lines(String text) {
        if (text == null || text.isEmpty()) return List.of();
        String normalized = text.replace("\r\n", "\n").replace('\r', '\n');
        String[] parts = normalized.split("\n", -1);
        List<String> result = new ArrayList<>(parts.length);
        Collections.addAll(result, parts);
        if (!result.isEmpty() && result.get(result.size() - 1).isEmpty()) result.remove(result.size() - 1);
        return result;
    }

    public static Stats stats(String oldText, String newText) {
        List<Row> rows = diff(lines(oldText), lines(newText));
        int added = 0, removed = 0, modified = 0;
        for (Row row : rows) {
            switch (row.type()) {
                case "add" -> added++;
                case "del" -> removed++;
                case "mod" -> modified++;
                default -> { }
            }
        }
        return new Stats(added, removed, modified);
    }

    public static List<Row> diff(List<String> a, List<String> b) {
        int n = a.size(), m = b.size();
        List<Row> rows = new ArrayList<>(n + m);

        int prefix = 0;
        while (prefix < n && prefix < m && a.get(prefix).equals(b.get(prefix))) prefix++;
        int suffix = 0;
        while (suffix < n - prefix && suffix < m - prefix
                && a.get(n - 1 - suffix).equals(b.get(m - 1 - suffix))) suffix++;

        for (int i = 0; i < prefix; i++) {
            rows.add(new Row("same", i + 1, i + 1, a.get(i), b.get(i)));
        }

        int an = n - prefix - suffix;
        int bn = m - prefix - suffix;
        if (an > 0 || bn > 0) {
            List<String> left = a.subList(prefix, prefix + an);
            List<String> right = b.subList(prefix, prefix + bn);
            if ((long) an * (long) bn > MAX_TABLE_CELLS) {
                appendPairedReplacement(rows, left, right, prefix, prefix);
            } else {
                appendLcsDiff(rows, left, right, prefix, prefix);
            }
        }

        for (int k = 0; k < suffix; k++) {
            int oi = n - suffix + k;
            int ni = m - suffix + k;
            rows.add(new Row("same", oi + 1, ni + 1, a.get(oi), b.get(ni)));
        }
        return rows;
    }

    /** Fills an LCS length/direction table and emits the resulting line rows. */
    private static void appendLcsDiff(List<Row> rows, List<String> a, List<String> b,
                                      int oldOffset, int newOffset) {
        int n = a.size(), m = b.size();
        int width = m + 1;
        byte[] direction = new byte[(n + 1) * width];
        int[] previous = new int[width];
        int[] current = new int[width];

        for (int i = 1; i <= n; i++) {
            String leftLine = a.get(i - 1);
            current[0] = 0;
            int base = i * width;
            for (int j = 1; j <= m; j++) {
                if (leftLine.equals(b.get(j - 1))) {
                    current[j] = previous[j - 1] + 1;
                    direction[base + j] = 1; // diagonal: equal
                } else if (previous[j] >= current[j - 1]) {
                    current[j] = previous[j];
                    direction[base + j] = 2; // up: remove old line
                } else {
                    current[j] = current[j - 1];
                    direction[base + j] = 3; // left: add new line
                }
            }
            int[] swap = previous;
            previous = current;
            current = swap;
        }

        List<Edit> reversed = new ArrayList<>(n + m);
        int i = n, j = m;
        while (i > 0 || j > 0) {
            byte step = (i > 0 && j > 0) ? direction[i * width + j] : 0;
            if (step == 1) {
                reversed.add(new Edit(0, i - 1, j - 1));
                i--;
                j--;
            } else if (j == 0 || (i > 0 && step == 2)) {
                reversed.add(new Edit(1, i - 1, -1));
                i--;
            } else {
                reversed.add(new Edit(2, -1, j - 1));
                j--;
            }
        }
        Collections.reverse(reversed);

        int p = 0;
        while (p < reversed.size()) {
            Edit edit = reversed.get(p);
            if (edit.kind == 0) {
                rows.add(new Row("same", oldOffset + edit.oldIndex + 1, newOffset + edit.newIndex + 1,
                        a.get(edit.oldIndex), b.get(edit.newIndex)));
                p++;
                continue;
            }
            List<Integer> removed = new ArrayList<>();
            List<Integer> added = new ArrayList<>();
            while (p < reversed.size() && reversed.get(p).kind != 0) {
                Edit change = reversed.get(p++);
                if (change.kind == 1) removed.add(change.oldIndex);
                else added.add(change.newIndex);
            }
            int count = Math.max(removed.size(), added.size());
            for (int k = 0; k < count; k++) {
                boolean hasOld = k < removed.size();
                boolean hasNew = k < added.size();
                int oi = hasOld ? removed.get(k) : -1;
                int ni = hasNew ? added.get(k) : -1;
                String type = hasOld && hasNew ? "mod" : hasOld ? "del" : "add";
                rows.add(new Row(
                        type,
                        hasOld ? oldOffset + oi + 1 : -1,
                        hasNew ? newOffset + ni + 1 : -1,
                        hasOld ? a.get(oi) : null,
                        hasNew ? b.get(ni) : null));
            }
        }
    }

    /** O(n) fallback for very large middle sections: pair lines positionally. */
    private static void appendPairedReplacement(List<Row> rows, List<String> a, List<String> b,
                                                int oldOffset, int newOffset) {
        int common = Math.min(a.size(), b.size());
        for (int k = 0; k < common; k++) {
            rows.add(new Row("mod", oldOffset + k + 1, newOffset + k + 1, a.get(k), b.get(k)));
        }
        for (int k = common; k < a.size(); k++) {
            rows.add(new Row("del", oldOffset + k + 1, -1, a.get(k), null));
        }
        for (int k = common; k < b.size(); k++) {
            rows.add(new Row("add", -1, newOffset + k + 1, null, b.get(k)));
        }
    }
}
