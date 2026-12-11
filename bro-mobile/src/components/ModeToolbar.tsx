import { Pressable, StyleSheet, Text, View } from "react-native";
import type { AgentMode, CommandMode } from "../types/protocol";

interface ModeToolbarProps {
  mode: CommandMode;
  agentMode: AgentMode;
  activeChatLabel: string;
  activeModelLabel: string;
  disabled: boolean;
  onModeChange: (mode: CommandMode) => void;
  onAgentModeChange: (agentMode: AgentMode) => void;
  onOpenSessions: () => void;
  onOpenModels: () => void;
}

export function ModeToolbar({
  mode,
  agentMode,
  activeChatLabel,
  activeModelLabel,
  disabled,
  onModeChange,
  onAgentModeChange,
  onOpenSessions,
  onOpenModels,
}: ModeToolbarProps) {
  return (
    <View style={styles.bar}>
      <View style={styles.row}>
        <View style={styles.segmentGroup}>
          <Pressable
            style={[styles.segment, mode === "shell" ? styles.segmentActive : undefined]}
            onPress={() => onModeChange("shell")}
            disabled={disabled}
          >
            <Text style={[styles.segText, mode === "shell" ? styles.segTextActive : undefined]}>
              Shell
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segment, mode === "agent" ? styles.segmentAgent : undefined]}
            onPress={() => onModeChange("agent")}
            disabled={disabled}
          >
            <Text style={[styles.segText, mode === "agent" ? styles.segTextActive : undefined]}>
              Agent
            </Text>
          </Pressable>
        </View>

        {mode === "agent" ? (
          <View style={styles.segmentGroup}>
            <Pressable
              style={[styles.segment, agentMode === "safe" ? styles.segmentSafe : undefined]}
              onPress={() => onAgentModeChange("safe")}
              disabled={disabled}
            >
              <Text
                style={[styles.segText, agentMode === "safe" ? styles.segTextActive : undefined]}
              >
                Safe
              </Text>
            </Pressable>
            <Pressable
              style={[styles.segment, agentMode === "auto" ? styles.segmentAuto : undefined]}
              onPress={() => onAgentModeChange("auto")}
              disabled={disabled}
            >
              <Text
                style={[styles.segText, agentMode === "auto" ? styles.segTextActive : undefined]}
              >
                Full-Auto
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {mode === "agent" ? (
        <>
          <Pressable
            style={styles.chatBtn}
            onPress={onOpenSessions}
            disabled={disabled}
          >
            <Text style={styles.chatLabel} numberOfLines={1}>
              Chat: {activeChatLabel}
            </Text>
            <Text style={styles.chatAction}>Switch</Text>
          </Pressable>
          <Pressable
            style={styles.chatBtn}
            onPress={onOpenModels}
            disabled={disabled}
          >
            <Text style={styles.chatLabel} numberOfLines={1}>
              Model: {activeModelLabel}
            </Text>
            <Text style={styles.chatAction}>Change</Text>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: "#0F172A",
    borderBottomColor: "#1E293B",
    borderBottomWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  segmentGroup: {
    flexDirection: "row",
    backgroundColor: "#1E293B",
    borderRadius: 8,
    padding: 2,
  },
  segment: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
  },
  segmentActive: {
    backgroundColor: "#0284C7",
  },
  segmentAgent: {
    backgroundColor: "#6366F1",
  },
  segmentSafe: {
    backgroundColor: "#059669",
  },
  segmentAuto: {
    backgroundColor: "#D97706",
  },
  segText: {
    color: "#94A3B8",
    fontSize: 12,
    fontWeight: "600",
  },
  segTextActive: {
    color: "#F8FAFC",
  },
  chatBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#1E293B",
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 8,
  },
  chatLabel: {
    flex: 1,
    color: "#E2E8F0",
    fontSize: 12,
  },
  chatAction: {
    color: "#38BDF8",
    fontSize: 12,
    fontWeight: "600",
  },
});
