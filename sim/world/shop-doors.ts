export const SHOP_DOOR = {
  openRadius: 3.6,
  closeRadius: 4.6,
  holdSeconds: 1.2,
  openSeconds: 0.7,
  closeSeconds: 1.1,
  sensorOutset: 0.9,
} as const;

export interface ShopDoorState {
  open: number;
  hold: number;
  sensed: boolean;
}

export const closedShopDoor = (): ShopDoorState => ({ open: 0, hold: 0, sensed: false });

export function senseShopDoor(state: ShopDoorState, distance: number): boolean {
  state.sensed = state.sensed ? distance < SHOP_DOOR.closeRadius : distance < SHOP_DOOR.openRadius;
  return state.sensed;
}

export function stepShopDoor(state: ShopDoorState, distance: number, dt: number): ShopDoorState {
  if (senseShopDoor(state, distance)) state.hold = SHOP_DOOR.holdSeconds;
  else state.hold = Math.max(0, state.hold - dt);
  const opening = state.sensed || state.hold > 0;
  state.open = opening
    ? Math.min(1, state.open + dt / SHOP_DOOR.openSeconds)
    : Math.max(0, state.open - dt / SHOP_DOOR.closeSeconds);
  return state;
}

export const shopDoorSlide = (open: number): number => open * open * (3 - 2 * open);
