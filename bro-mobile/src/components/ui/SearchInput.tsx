import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { COLORS, RADII } from "../../theme";

export interface SearchInputProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  clearAccessibilityLabel?: string;
  bordered?: boolean;
}

/** Shared search bar with leading search icon and conditional clear button. */
export function SearchInput({
  value,
  onChangeText,
  placeholder,
  clearAccessibilityLabel = "Clear search",
  bordered = false,
}: SearchInputProps) {
  return (
    <View style={[styles.box, bordered ? styles.bordered : undefined]}>
      <Ionicons name="search" size={16} color={COLORS.textMuted} />
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={COLORS.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
      />
      {value.length > 0 ? (
        <Pressable
          style={styles.clearBtn}
          accessibilityRole="button"
          accessibilityLabel={clearAccessibilityLabel}
          onPress={() => onChangeText("")}
        >
          <Ionicons name="close-circle" size={16} color={COLORS.textMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    paddingHorizontal: 10,
    gap: 8,
  },
  bordered: {
    borderColor: COLORS.surfaceAlt,
    borderWidth: 1,
  },
  input: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 14,
    paddingVertical: 9,
  },
  clearBtn: {
    padding: 4,
  },
});
