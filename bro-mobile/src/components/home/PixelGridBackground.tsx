import { StyleSheet, useWindowDimensions } from "react-native";
import Svg, { Defs, Path, Pattern, Rect } from "react-native-svg";

export interface PixelGridBackgroundProps {
  lineColor: string;
  spacing?: number;
}

export function PixelGridBackground({ lineColor, spacing = 24 }: PixelGridBackgroundProps) {
  const { width, height } = useWindowDimensions();

  return (
    <Svg
      width={width}
      height={height}
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    >
      <Defs>
        <Pattern
          id="broGridPattern"
          width={spacing}
          height={spacing}
          patternUnits="userSpaceOnUse"
        >
          <Path
            d={`M ${spacing} 0 L 0 0 0 ${spacing}`}
            fill="none"
            stroke={lineColor}
            strokeWidth={1}
          />
        </Pattern>
      </Defs>
      <Rect x={0} y={0} width={width} height={height} fill="url(#broGridPattern)" />
    </Svg>
  );
}
