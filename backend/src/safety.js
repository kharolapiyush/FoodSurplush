// Flags incomplete or risky food-handling information on a listing.
// FoodBridge does NOT certify food as safe: these are prompts for humans to check.

// Platform heuristic (not a legal standard): cooked food held without refrigeration
// for a long time should get a closer look before it is collected.
export const MAX_UNREFRIGERATED_HOURS = 6;

export function safetyFlags(listing) {
  const flags = [];
  if (!listing.prepared_at) flags.push('Preparation time is missing');
  if (!listing.storage) flags.push('Storage condition is not specified');
  if (!listing.packed) flags.push('Food is not reported as covered or packed');
  if (listing.allergens == null || String(listing.allergens).trim() === '') {
    flags.push('Allergen information is missing (write "none" if there are none)');
  }
  if (!listing.hygiene_confirmed) flags.push('Donor has not confirmed hygienic handling');

  if (listing.prepared_at && listing.deadline_at && listing.storage !== 'refrigerated') {
    const holdHours = (Date.parse(listing.deadline_at) - Date.parse(listing.prepared_at)) / 3.6e6;
    if (holdHours > MAX_UNREFRIGERATED_HOURS) {
      flags.push(
        `Collection deadline is ${holdHours.toFixed(1)} h after preparation without refrigeration`
      );
    }
  }
  return flags;
}
