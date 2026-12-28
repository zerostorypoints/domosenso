// What a virtual meter of the component energy-meter reads (SPEC-115): the entity of the plug or meter behind it; null for any other entity.
export const sourceOf = (hass, id) => {
  const a = hass.states?.[id]?.attributes;
  return a?.component === "energy-meter" && a.source ? a.source : null;
};
