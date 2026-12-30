export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// 16x18 Brogrammer Gorilla brand mark (shared by Settings, Scanning, and FileTree headers).
export const LOOK_OUTLINE_RECTS: readonly PixelRect[] = [
  { x: 5, y: 0, width: 6, height: 1 },
  { x: 4, y: 1, width: 1, height: 1 },
  { x: 11, y: 1, width: 1, height: 1 },
  { x: 3, y: 2, width: 1, height: 1 },
  { x: 12, y: 2, width: 1, height: 1 },
  { x: 2, y: 3, width: 1, height: 1 },
  { x: 13, y: 3, width: 1, height: 1 },
  { x: 1, y: 4, width: 1, height: 3 },
  { x: 14, y: 4, width: 1, height: 3 },
  { x: 0, y: 7, width: 2, height: 4 },
  { x: 14, y: 7, width: 2, height: 4 },
  { x: 1, y: 11, width: 1, height: 4 },
  { x: 14, y: 11, width: 1, height: 4 },
  { x: 2, y: 15, width: 1, height: 1 },
  { x: 13, y: 15, width: 1, height: 1 },
  { x: 3, y: 16, width: 1, height: 1 },
  { x: 12, y: 16, width: 1, height: 1 },
  { x: 4, y: 17, width: 8, height: 1 },
];

export const LOOK_FACE_RECTS: readonly PixelRect[] = [
  { x: 4, y: 6, width: 2, height: 1 },
  { x: 10, y: 6, width: 2, height: 1 },
  { x: 3, y: 7, width: 10, height: 1 },
  { x: 3, y: 8, width: 1, height: 1 },
  { x: 12, y: 8, width: 1, height: 1 },
  { x: 3, y: 9, width: 2, height: 1 },
  { x: 7, y: 9, width: 2, height: 1 },
  { x: 11, y: 9, width: 2, height: 1 },
  { x: 4, y: 10, width: 8, height: 1 },
  { x: 5, y: 11, width: 1, height: 1 },
  { x: 7, y: 11, width: 2, height: 1 },
  { x: 10, y: 11, width: 1, height: 1 },
  { x: 4, y: 12, width: 8, height: 2 },
  { x: 5, y: 15, width: 6, height: 1 },
];
