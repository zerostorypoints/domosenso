// What flows where now, in W, from the four readings: the home takes the sun first, then the battery,
// and the grid gives the rest (the package's rule). What the sun has left charges the battery, then
// goes to the grid; a battery charging beyond that takes from the grid.
export const IDLE = 30;     // an inverter reports a few watts either way at rest
export function flowsOf({ home, solar, battery, grid }) {
  if (home == null) return null;
  const load = Math.max(0, home), sun = Math.max(0, solar ?? 0);
  const gives = Math.max(0, battery ?? 0), charges = Math.max(0, -(battery ?? 0));
  const solar_home = Math.min(load, sun);
  const battery_home = Math.min(load - solar_home, gives);
  const solar_battery = Math.min(sun - solar_home, charges);
  const sells = Math.max(0, -(grid ?? 0));
  const solar_grid = Math.min(sun - solar_home - solar_battery, sells);
  return {
    solar_home, battery_home, grid_home: load - solar_home - battery_home,
    solar_battery, grid_battery: charges - solar_battery,
    solar_grid, battery_grid: Math.min(gives - battery_home, sells - solar_grid),
  };
}
