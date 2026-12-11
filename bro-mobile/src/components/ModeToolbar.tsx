import { Pressable, StyleSheet, Text, View } from "react-native";
import type { AgentMode, CommandMode } from "../types/protocol";

interface ModeToolbarProps {
  mode: CommandMode;
  agentMode: AgentMode;
  disabled: boolean;
  onModeChange: (mode: CommandMode) => void;
  onAgentModeChange: (agentMode: AgentMode) => void;
}

export function ModeToolbar({
  mode,
  agentMode,
  disabled,
  onModeChange,
  onAgentModeChange,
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
});
