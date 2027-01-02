// @quad/config/rides — where a campus's shared rides go and where people meet for them (docs/RIDES.md §2).
// Its own entry, so a page that needs a campus's name does not carry this with it. A ride starts at one of
// these spots and never at a dorm or a typed address, which is why there is no free text for either.
export interface RidePlace {
  readonly id: string;
  readonly name: string;
  /** For a key. */
  readonly short: string;
  /** Miles by road from campus, for the gas. */
  readonly miles: number;
}
export interface RideSpot {
  readonly id: string;
  readonly name: string;
}

const PLACES: Readonly<Record<string, readonly RidePlace[]>> = {
  ten_rutgers: [
    { id: 'airport', name: 'Newark Airport', short: 'Airport', miles: 22 },
    { id: 'train', name: 'Train station', short: 'Train', miles: 3 },
    { id: 'new-york', name: 'New York', short: 'New York', miles: 35 },
  ],
};
const SPOTS: Readonly<Record<string, readonly RideSpot[]>> = {
  ten_rutgers: [
    { id: 'college-ave', name: 'College Ave Student Center' },
    { id: 'livingston', name: 'Livingston Student Center' },
    { id: 'busch', name: 'Busch Student Center' },
    { id: 'cook', name: 'Cook Student Center' },
    { id: 'douglass', name: 'Douglass Student Center' },
  ],
};

/** None for a campus nobody has set up yet, which then has no ride share. */
export const placesOf = (tenantId: string): readonly RidePlace[] => PLACES[tenantId] ?? [];
export const spotsOf = (tenantId: string): readonly RideSpot[] => SPOTS[tenantId] ?? [];
export const placeOf = (tenantId: string, id: unknown): RidePlace | null => placesOf(tenantId).find((p) => p.id === id) ?? null;
export const spotOf = (tenantId: string, id: unknown): RideSpot | null => spotsOf(tenantId).find((s) => s.id === id) ?? null;
