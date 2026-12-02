export const shipmentTransitions: Record<string, string[]> = {
  PREPARING: ['BOOKED', 'CANCELLED'], BOOKED: ['IN_TRANSIT', 'CANCELLED'], IN_TRANSIT: ['CUSTOMS', 'OUT_FOR_DELIVERY', 'EXCEPTION'], CUSTOMS: ['IN_TRANSIT', 'EXCEPTION'], OUT_FOR_DELIVERY: ['DELIVERED', 'EXCEPTION'], EXCEPTION: ['IN_TRANSIT', 'CANCELLED'], DELIVERED: [], CANCELLED: [],
};
export function canShipmentTransition(from: string, to: string) { return shipmentTransitions[from]?.includes(to) ?? false; }
