import { createContext } from "react";

/**
 * True while something (a dialog) covers the grid. Preview views are native layers
 * drawn above the page, so they hide themselves while it's true.
 */
export const OverlayContext = createContext(false);
