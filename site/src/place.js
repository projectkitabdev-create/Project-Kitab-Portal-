/* Where the three cities are on the map, shared by the scene (cameras) and the shapes (towers). */
export const N = 15000, MAP = .285, CITY = [[178.6, 178], [99, 368.4], [185.8, 490.6]], at = (x, y) => [(x - 262) * MAP, (y - 318) * MAP];
