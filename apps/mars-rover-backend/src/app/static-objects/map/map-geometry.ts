/* Static mesh geometry used for the instanced map GLB. */

// Octahedron vertices (20% scale) for Nodes
export const staticOctahedron = [
  0.2, 0, 0,    // 0
  -0.2, 0, 0,   // 1
  0, 0.2, 0,    // 2
  0, -0.2, 0,   // 3
  0, 0, 0.2,    // 4
  0, 0, -0.2    // 5
];

// Octahedron face indices (8 triangular faces)
export const staticOctahedronIndices = [
  0, 2, 4,  // top-front-right
  0, 4, 3,  // bottom-front-right
  0, 3, 5,  // bottom-back-right
  0, 5, 2,  // top-back-right
  1, 4, 2,  // top-front-left
  1, 3, 4,  // bottom-front-left
  1, 5, 3,  // bottom-back-left
  1, 2, 5   // top-back-left
];

// Box vertices (Width=0.15, Height=0.03, Length=1.0) for Edges
export const staticBox = [
  -0.075, -0.015, 0.5,
   0.075, -0.015, 0.5,
   0.075,  0.015, 0.5,
  -0.075,  0.015, 0.5,
  
  -0.075, -0.015, -0.5,
  -0.075,  0.015, -0.5,
   0.075,  0.015, -0.5,
   0.075, -0.015, -0.5,
  
  -0.075,  0.015, -0.5,
  -0.075,  0.015, 0.5,
   0.075,  0.015, 0.5,
   0.075,  0.015, -0.5,
  
  -0.075, -0.015, -0.5,
   0.075, -0.015, -0.5,
   0.075, -0.015, 0.5,
  -0.075, -0.015, 0.5,
  
   0.075, -0.015, -0.5,
   0.075,  0.015, -0.5,
   0.075,  0.015, 0.5,
   0.075, -0.015, 0.5,
  
  -0.075, -0.015, -0.5,
  -0.075, -0.015, 0.5,
  -0.075,  0.015, 0.5,
  -0.075,  0.015, -0.5,
];

export const staticBoxIndices = [
  0, 1, 2,   0, 2, 3,       // Front
  4, 5, 6,   4, 6, 7,       // Back
  8, 9, 10,  8, 10, 11,     // Top
  12, 13, 14, 12, 14, 15,   // Bottom
  16, 17, 18, 16, 18, 19,   // Right
  20, 21, 22, 20, 22, 23    // Left
];
