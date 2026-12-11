import { useRef, type ComponentRef } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import type { FeedEntry } from "../hooks/useBrogrammerSession";
import { PlanCard } from "./PlanCard";

interface OutputStreamViewProps {
  entries: readonly FeedEntry[];
  renderEditCard?: (entry: FeedEntry) => React.ReactNode;
}

export function OutputStreamView({ entries, renderEditCard }: OutputStreamViewProps) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  if (entries.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>Ready for voice or text</Text>
        <Text style={styles.emptySub}>
          Speak hands-free and say &quot;Send it&quot;, or type a command below.
        </Text>
      </View>
    );
  }

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.scroll}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
    >
      {entries.map((entry) => (
        <View key={entry.taskId} style={styles.card}>
          <View style={styles.cardHeader}>
            <Text
              style={[
                styles.modeBadge,
                entry.localSystem
                  ? styles.localBadge
                  : entry.mode === "agent"
                    ? styles.agentBadge
                    : styles.shellBadge,
              ]}
            >
              {entry.localSystem ? "MODEL" : entry.mode.toUpperCase()}
            </Text>
            <Text style={styles.commandText}>{entry.commandText}</Text>
          </View>

          {entry.segments.length > 0 ? (
            <View style={styles.outputBox}>
              {entry.segments.map((seg, idx) => (
                <Text
                  key={`${entry.taskId}-${idx}`}
                  style={[
                    styles.mono,
                    seg.stream === "stderr"
                      ? styles.stderrText
                      : seg.stream === "agent"
                        ? styles.agentText
                        : styles.stdoutText,
                  ]}
                >
                  {seg.data}
                </Text>
              ))}
            </View>
          ) : entry.running ? (
            <Text style={styles.runningHint}>Running...</Text>
          ) : null}

          {entry.planDocument ? <PlanCard markdown={entry.planDocument} /> : null}

          {entry.editSummary && renderEditCard ? renderEditCard(entry) : null}

          {entry.localSystem ? null : entry.error ? (
            <Text style={styles.errorLine}>Error: {entry.error}</Text>
          ) : entry.exitCode !== undefined ? (
            <Text
              style={[
                styles.exitLine,
                entry.exitCode === 0 ? styles.exitOk : styles.exitFail,
              ]}
            >
              Exited with code {entry.exitCode}
            </Text>
          ) : null}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: "#0B0F17",
  },
  content: {
    padding: 12,
    gap: 10,
  },
  empty: {
    flex: 1,
    backgroundColor: "#0B0F17",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    gap: 6,
  },
  emptyTitle: {
    color: "#E2E8F0",
    fontSize: 17,
    fontWeight: "600",
  },
  emptySub: {
    color: "#64748B",
    fontSize: 13,
    textAlign: "center",
  },
  card: {
    backgroundColor: "#111827",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  modeBadge: {
    fontSize: 10,
    fontWeight: "700",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    overflow: "hidden",
  },
  shellBadge: {
    backgroundColor: "#1E293B",
    color: "#93C5FD",
  },
  agentBadge: {
    backgroundColor: "#1E1B4B",
    color: "#C4B5FD",
  },
  localBadge: {
    backgroundColor: "#082F49",
    color: "#38BDF8",
  },
  commandText: {
    flex: 1,
    color: "#F8FAFC",
    fontSize: 14,
    fontWeight: "600",
  },
  outputBox: {
    backgroundColor: "#060911",
    borderRadius: 6,
    padding: 8,
  },
  mono: {
    fontFamily: "monospace",
    fontSize: 12,
    lineHeight: 18,
  },
  stdoutText: {
    color: "#E2E8F0",
  },
  stderrText: {
    color: "#FCA5A5",
  },
  agentText: {
    color: "#A5F3FC",
  },
  runningHint: {
    color: "#64748B",
    fontSize: 12,
    fontStyle: "italic",
  },
  errorLine: {
    color: "#FDA4AF",
    fontSize: 12,
    fontWeight: "500",
  },
  exitLine: {
    fontSize: 11,
    fontWeight: "600",
  },
  exitOk: {
    color: "#34D399",
  },
  exitFail: {
    color: "#FB7185",
  },
});
