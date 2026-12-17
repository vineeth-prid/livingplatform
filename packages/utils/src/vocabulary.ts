/** How a community is run. Mirrors the API's `OperatingModel` enum. */
export type OperatingModel = 'RESIDENTIAL_COMMUNITY' | 'STANDALONE_PROPERTY';

/**
 * Words that change for a standalone property (P0-06). Whole labels only, so a
 * phrase is never half-translated; anything not listed reads as it does today.
 */
const STANDALONE: Record<string, string> = {
  Community: 'Property',
  Communities: 'Properties',
  community: 'property',
  communities: 'properties',
  'Community ops': 'Property ops',
  'Community settings': 'Property settings',
  Residents: 'Occupants',
  Resident: 'Occupant',
  residents: 'occupants',
  resident: 'occupant',
  'Association Admin': 'Owner',
  'Facility Manager': 'Property Manager',
  Units: 'Units & occupants',
};

/** A translator for one operating model. Communities get the identity. */
export function vocabulary(model: OperatingModel | null | undefined): (term: string) => string {
  if (model !== 'STANDALONE_PROPERTY') return (term) => term;
  return (term) => STANDALONE[term] ?? term;
}
