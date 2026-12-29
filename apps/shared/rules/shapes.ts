// The screen's shape decides the layout, and nothing else does (the user,
// 2026.12.27). Which device it is (phone, tablet, or computer) only says what
// it can do: that's pane.can, and never asked here.
//   small       narrow: a phone held upright, or a narrow window. One thing at
//               a time, with a bar at the bottom
//   large       taller than wide, with room: a tablet held upright, or a tall
//               window. The chapter above, the panel under it, and a line
//               between them that can be dragged
//   horizontal  wider than tall. The chapter, and beside it the panel, when
//               there's room (roomy). A phone on its side is one of these with
//               no room

/** What the screen's shape is called, and whether the panel has room by it. */
export interface Shape {
  readonly is: 'small' | 'large' | 'horizontal';
  readonly roomy: boolean;
}

export const shapeOf = (w: number, h: number): Shape => {
  const is = w <= 640 ? 'small' : h > w ? 'large' : 'horizontal';
  return {
    is,
    roomy: is === 'large' || (is === 'horizontal' && w >= 1100 && h >= 500),
  };
};
