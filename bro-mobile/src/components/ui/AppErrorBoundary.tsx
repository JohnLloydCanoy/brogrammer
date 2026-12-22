import { Component, type ErrorInfo, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { reportClientError } from "../../services/core/clientLogger";
import { COLORS, COMMON_UI } from "../../theme";
import { Button } from "./buttons/Button";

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

    return (
      <View style={[COMMON_UI.centeredScreen, styles.container]}>
        <Text style={styles.title}>Something went wrong</Text>
        <Text style={styles.detail} numberOfLines={4}>
          {this.state.error.message || "Unexpected UI error."}
        </Text>
        <Button label="Try Again" variant="primary" onPress={this.handleReset} />
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 24,
    gap: 12,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 18,
    fontWeight: "700",
    textAlign: "center",
  },
  detail: {
    color: COLORS.textMuted,
    fontSize: 13,
    textAlign: "center",
  },
});
