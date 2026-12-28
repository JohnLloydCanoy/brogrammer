import { Component, type ErrorInfo, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  DEFAULT_UI_THEME,
  HOME_FONTS,
  resolveHomeTheme,
} from "../../constants/homeThemes";
import { reportClientError } from "../../services/core/clientLogger";
import { PixelGridBackground } from "../home/PixelGridBackground";
import { SettingsMonoButton } from "../settings/SettingsPixelControls";

export interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  error: Error | null;
}

/** Catch React render/lifecycle crashes, report them to bro-cli, and offer recovery. */
export class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const firstComponent = info.componentStack
      ?.trim()
      .split("\n")[0]
      ?.trim();
    const ctx = firstComponent
      ? `React render (${firstComponent})`
      : "React render";
    reportClientError("ui", ctx, error);
  }

  private handleReset = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    const palette = resolveHomeTheme(DEFAULT_UI_THEME);

    return (
      <View style={[styles.container, { backgroundColor: palette.canvas }]}>
        <PixelGridBackground lineColor={palette.heroGrid} />
        <View
          style={[
            styles.card,
            {
              backgroundColor: palette.elevated,
              borderColor: palette.dangerBorder,
            },
          ]}
        >
          <View style={styles.header}>
            <Ionicons
              name="alert-circle-outline"
              size={20}
              color={palette.dangerBorder}
            />
            <Text style={[styles.title, { color: palette.textPrimary }]}>
              Something went wrong
            </Text>
          </View>
          <View
            style={[
              styles.detailBox,
              {
                backgroundColor: palette.well,
                borderColor: palette.borderSubtle,
              },
            ]}
          >
            <Text
              style={[styles.detail, { color: palette.textSecondary }]}
              numberOfLines={4}
            >
              {this.state.error.message || "Unexpected UI error."}
            </Text>
          </View>
          <SettingsMonoButton
            label="Try Again"
            variant="primary"
            size="dock"
            fullWidth
            onPress={this.handleReset}
            palette={palette}
          />
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  card: {
    width: "100%",
    maxWidth: 360,
    borderWidth: 1,
    borderRadius: 4,
    padding: 18,
    gap: 14,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  title: {
    flex: 1,
    fontFamily: HOME_FONTS.sansBold,
    fontSize: 16,
    lineHeight: 21,
  },
  detailBox: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
  },
  detail: {
    fontFamily: HOME_FONTS.monoMedium,
    fontSize: 12,
    lineHeight: 17,
  },
});
