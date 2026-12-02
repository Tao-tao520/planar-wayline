/**
 * Calculates the simple average centroid of a coordinate array.
 *
 * @param points Array of coordinates with lng and lat
 * @returns Centroid coordinate with lng and lat
 */
export function polygonCentroid(points) {
    if (points.length === 0) {
        return { lng: 0, lat: 0 };
    }
    let sumLng = 0;
    let sumLat = 0;
    for (const p of points) {
        sumLng += p.lng;
        sumLat += p.lat;
    }
    return {
        lng: sumLng / points.length,
        lat: sumLat / points.length
    };
}
/**
 * Rotates a 2D point around the coordinate origin (0, 0) by a given angle in degrees.
 * Standard counter-clockwise rotation.
 *
 * @param point 2D point with x and y (in meters)
 * @param angleDeg Rotation angle in degrees
 * @returns Rotated 2D point
 */
export function rotatePoint(point, angleDeg) {
    const angleRad = (angleDeg * Math.PI) / 180;
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);
    return {
        x: point.x * cos - point.y * sin,
        y: point.x * sin + point.y * cos
    };
}
/**
 * Calculates the total length (distance) along a sequence of 2D points in meters.
 *
 * @param points Sequence of 2D points
 * @returns Total distance in meters
 */
export function lineLength(points) {
    if (points.length < 2) {
        return 0;
    }
    let total = 0;
    for (let i = 0; i < points.length - 1; i++) {
        const p1 = points[i];
        const p2 = points[i + 1];
        if (!p1 || !p2) {
            continue;
        }
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        total += Math.sqrt(dx * dx + dy * dy);
    }
    return total;
}
/**
 * Helper to compute bounding box of a polygon/sequence of 2D points.
 *
 * @param points Sequence of 2D points
 * @returns Bounding box with min/max x and y coordinates
 */
export function getPolygonBoundingBox(points) {
    const first = points[0];
    if (!first) {
        return { minX: 0, maxX: 0, minY: 0, maxY: 0 };
    }
    let minX = first.x;
    let maxX = first.x;
    let minY = first.y;
    let maxY = first.y;
    for (let i = 1; i < points.length; i++) {
        const p = points[i];
        if (!p) {
            continue;
        }
        if (p.x < minX)
            minX = p.x;
        if (p.x > maxX)
            maxX = p.x;
        if (p.y < minY)
            minY = p.y;
        if (p.y > maxY)
            maxY = p.y;
    }
    return { minX, maxX, minY, maxY };
}
/**
 * Intersects a line segment (p1 to p2) with a vertical line at coordinate x.
 * Uses a semi-open interval coordinate check to avoid double-counting vertex intersections.
 *
 * @param p1 Start of the segment
 * @param p2 End of the segment
 * @param x Vertical line coordinate
 * @returns y-coordinate of the intersection, or null if no intersection
 */
export function intersectSegmentWithVerticalLine(p1, p2, x) {
    if ((p1.x <= x && p2.x > x) || (p2.x <= x && p1.x > x)) {
        if (Math.abs(p2.x - p1.x) < 1e-9) {
            return p1.y; // avoid division by zero
        }
        const t = (x - p1.x) / (p2.x - p1.x);
        return p1.y + t * (p2.y - p1.y);
    }
    return null;
}
/**
 * Computes all intersection y-coordinates of a vertical line x with a 2D polygon boundary.
 * The polygon will be closed automatically if the first and last points are not equal.
 *
 * @param polygon Vertices of the polygon
 * @param x Vertical line coordinate
 * @returns Sorted array of y-coordinates representing intersection points
 */
export function getVerticalLinePolygonIntersections(polygon, x) {
    const n = polygon.length;
    if (n < 3) {
        return [];
    }
    const first = polygon[0];
    const last = polygon[n - 1];
    if (!first || !last) {
        return [];
    }
    const intersections = [];
    // Close the polygon if first and last points are different
    const isClosed = first.x === last.x && first.y === last.y;
    const points = isClosed ? polygon : [...polygon, first];
    for (let i = 0; i < points.length - 1; i++) {
        const p1 = points[i];
        const p2 = points[i + 1];
        if (!p1 || !p2) {
            continue;
        }
        const y = intersectSegmentWithVerticalLine(p1, p2, x);
        if (y !== null) {
            intersections.push(y);
        }
    }
    // Sort intersections from min to max y
    return intersections.sort((a, b) => a - b);
}
/**
 * Intersects a line segment (p1 to p2) with a horizontal line at coordinate y.
 * Uses a semi-open interval coordinate check to avoid double-counting vertex intersections.
 *
 * @param p1 Start of the segment
 * @param p2 End of the segment
 * @param y Horizontal line coordinate
 * @returns x-coordinate of the intersection, or null if no intersection
 */
export function intersectSegmentWithHorizontalLine(p1, p2, y) {
    if ((p1.y <= y && p2.y > y) || (p2.y <= y && p1.y > y)) {
        if (Math.abs(p2.y - p1.y) < 1e-9) {
            return p1.x; // avoid division by zero
        }
        const t = (y - p1.y) / (p2.y - p1.y);
        return p1.x + t * (p2.x - p1.x);
    }
    return null;
}
/**
 * Computes all intersection x-coordinates of a horizontal line y with a 2D polygon boundary.
 * The polygon will be closed automatically if the first and last points are not equal.
 *
 * @param polygon Vertices of the polygon
 * @param y Horizontal line coordinate
 * @returns Sorted array of x-coordinates representing intersection points
 */
export function getHorizontalLinePolygonIntersections(polygon, y) {
    const n = polygon.length;
    if (n < 3) {
        return [];
    }
    const first = polygon[0];
    const last = polygon[n - 1];
    if (!first || !last) {
        return [];
    }
    const intersections = [];
    // Close the polygon if first and last points are different
    const isClosed = first.x === last.x && first.y === last.y;
    const points = isClosed ? polygon : [...polygon, first];
    for (let i = 0; i < points.length - 1; i++) {
        const p1 = points[i];
        const p2 = points[i + 1];
        if (!p1 || !p2) {
            continue;
        }
        const xIntersect = intersectSegmentWithHorizontalLine(p1, p2, y);
        if (xIntersect !== null) {
            intersections.push(xIntersect);
        }
    }
    // Sort intersections from min to max x
    return intersections.sort((a, b) => a - b);
}
/**
 * Computes the area of a 2D polygon using the Shoelace formula.
 *
 * @param points Vertices of the polygon in local ENU coordinates
 * @returns The calculated area in square meters
 */
export function polygonArea(points) {
    const n = points.length;
    if (n < 3) {
        return 0;
    }
    let area = 0;
    for (let i = 0; i < n; i++) {
        const p1 = points[i];
        const p2 = points[(i + 1) % n];
        if (p1 && p2) {
            area += p1.x * p2.y - p2.x * p1.y;
        }
    }
    return Math.abs(area) / 2;
}
/**
 * Offsets/buffers a 2D polygon by a given distance in meters.
 * Positive distance expands outwards; negative shrinks inwards.
 * Aligned with DJI FlightHub 2 oblique expansion for outer facade reconstruction.
 */
export function offsetPolygon(points, distanceM) {
    if (points.length < 3 || Math.abs(distanceM) < 1e-6) {
        return points.map(p => ({ ...p }));
    }
    const isClosed = points[0].x === points[points.length - 1].x && points[0].y === points[points.length - 1].y;
    const pts = isClosed ? points.slice(0, -1) : points.slice();
    const n = pts.length;
    if (n < 3) {
        return points.map(p => ({ ...p }));
    }
    // Determine orientation (counter-clockwise vs clockwise)
    let area = 0;
    for (let i = 0; i < n; i++) {
        const p1 = pts[i];
        const p2 = pts[(i + 1) % n];
        area += p1.x * p2.y - p2.x * p1.y;
    }
    const ccw = area > 0;
    // Offset each edge outward
    const lines = [];
    for (let i = 0; i < n; i++) {
        const p1 = pts[i];
        const p2 = pts[(i + 1) % n];
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy);
        if (len < 1e-6)
            continue;
        const tx = dx / len;
        const ty = dy / len;
        const nx = ccw ? ty : -ty;
        const ny = ccw ? -tx : tx;
        const offsetX = p1.x + nx * distanceM;
        const offsetY = p1.y + ny * distanceM;
        const c = nx * offsetX + ny * offsetY;
        lines.push({ a: nx, b: ny, c });
    }
    const m = lines.length;
    if (m < 3) {
        return points.map(p => ({ ...p }));
    }
    const newPts = [];
    for (let i = 0; i < m; i++) {
        const l1 = lines[i];
        const l2 = lines[(i + 1) % m];
        const det = l1.a * l2.b - l1.b * l2.a;
        if (Math.abs(det) < 1e-6) {
            newPts.push({ ...pts[(i + 1) % n] });
        }
        else {
            const x = (l1.c * l2.b - l1.b * l2.c) / det;
            const y = (l1.a * l2.c - l1.c * l2.a) / det;
            newPts.push({ x, y });
        }
    }
    if (isClosed && newPts.length > 0) {
        newPts.push({ ...newPts[0] });
    }
    return newPts;
}
