import {
  DEFAULT_FAVORITE_DRAWING_TOOLS,
  type DrawingTool,
} from "@/lib/stores/drawing-store";

export interface RadialWheelAnchor {
  x: number;
  y: number;
}

export interface RadialSliceSlot {
  index: number;
  tool: DrawingTool;
  angleRad: number; // Center angle in radians (-PI/2 = top)
  x: number; // Relative offset from center (px)
  y: number; // Relative offset from center (px)
}

export const RADIAL_HOLD_DELAY_MS = 180;
export const RADIAL_DEADZONE_PX = 24;
export const RADIAL_RING_RADIUS_PX = 78;
export const RADIAL_OUTER_RADIUS_PX = 112;
export const RADIAL_MAX_SLOTS = 8;

/**
 * Resolve the list of drawing tools shown in the Alt-hold radial wheel.
 * Uses user favorites capped to [1, maxSlots]; falls back to the top 6
 * default favorite drawing tools when the favorites list is empty.
 */
export function resolveRadialTools(
  favorites: readonly DrawingTool[],
  maxSlots = RADIAL_MAX_SLOTS
): DrawingTool[] {
  const cap = Math.max(1, Math.min(RADIAL_MAX_SLOTS, Math.floor(maxSlots)));
  const unique: DrawingTool[] = [];
  for (const tool of favorites) {
    if (!unique.includes(tool)) {
      unique.push(tool);
      if (unique.length >= cap) break;
    }
  }
  if (unique.length > 0) return unique;
  return DEFAULT_FAVORITE_DRAWING_TOOLS.slice(0, Math.min(6, cap));
}

/**
 * Clamp the radial wheel center anchor inside the viewport bounds so
 * slices never clip off screen edges or corners.
 */
export function clampWheelAnchor(
  anchor: RadialWheelAnchor,
  viewport: { width: number; height: number },
  outerRadius = RADIAL_OUTER_RADIUS_PX,
  padding = 16
): RadialWheelAnchor {
  const margin = Math.max(0, outerRadius + padding);
  const minX = Math.min(margin, viewport.width / 2);
  const maxX = Math.max(viewport.width / 2, viewport.width - margin);
  const minY = Math.min(margin, viewport.height / 2);
  const maxY = Math.max(viewport.height / 2, viewport.height - margin);
  return {
    x: Math.max(minX, Math.min(maxX, anchor.x)),
    y: Math.max(minY, Math.min(maxY, anchor.y)),
  };
}

/**
 * Compute evenly spaced radial slot offsets starting at the top (-PI/2)
 * going clockwise in screen coordinates.
 */
export function computeRadialSlotCoords(
  tools: readonly DrawingTool[],
  ringRadius = RADIAL_RING_RADIUS_PX
): RadialSliceSlot[] {
  const count = tools.length;
  if (count === 0) return [];
  const step = (Math.PI * 2) / count;
  return tools.map((tool, index) => {
    const angleRad = -Math.PI / 2 + index * step;
    return {
      index,
      tool,
      angleRad,
      x: Math.cos(angleRad) * ringRadius,
      y: Math.sin(angleRad) * ringRadius,
    };
  });
}

/**
 * Map a pointer vector (dx, dy) relative to the wheel center to the nearest
 * slice index, or null if inside the center cancel deadzone.
 */
export function pickRadialSliceIndex(
  dx: number,
  dy: number,
  count: number,
  deadzonePx = RADIAL_DEADZONE_PX
): number | null {
  if (count <= 0) return null;
  const dist = Math.hypot(dx, dy);
  if (dist < deadzonePx) return null;
  const tau = Math.PI * 2;
  const step = tau / count;
  const rawAngle = Math.atan2(dy, dx);
  const shifted = (((rawAngle + Math.PI / 2 + step / 2) % tau) + tau) % tau;
  return Math.floor(shifted / step) % count;
}
