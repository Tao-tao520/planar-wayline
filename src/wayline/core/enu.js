const EARTH_RADIUS = 6378137; // meters
/**
 * Creates a local ENU coordinate projection centered at the given origin.
 * Designed for highly localized drone mapping flights (typically within a few square kilometers).
 * Uses an accurate equirectangular projection.
 */
export function createLocalProjection(origin) {
    const latRad = (origin.lat * Math.PI) / 180;
    const metersPerLng = ((Math.PI * EARTH_RADIUS) / 180) * Math.cos(latRad);
    const metersPerLat = (Math.PI * EARTH_RADIUS) / 180;
    return {
        toLocal(point) {
            const x = (point.lng - origin.lng) * metersPerLng;
            const y = (point.lat - origin.lat) * metersPerLat;
            return { x, y };
        },
        toLngLat(point) {
            const lng = origin.lng + point.x / metersPerLng;
            const lat = origin.lat + point.y / metersPerLat;
            return { lng, lat };
        }
    };
}
