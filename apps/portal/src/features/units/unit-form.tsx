import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { qk } from '@living/hooks';
import type { Floor, Unit } from '@living/types';

import { living } from '../../lib/living';
import { useCommunity } from '../community/community-context';
import { FormDrawer, type FieldDef } from '../master-data';
import { opt, OWNERSHIP, UNIT_STATUS } from '../master-data/options';
import { announceTemporaryPassword } from '../shared/reset-password-button';

/**
 * Floor picker scoped to the selected block.
 *
 * Also self-corrects: if the block changes and the floor already chosen belongs
 * to the old one, it clears rather than silently submitting a floor from
 * another tower.
 */
const OCCUPANCY = [
  { value: 'FAMILY', label: 'Family' },
  { value: 'BACHELORS', label: 'Bachelors' },
  { value: 'COUPLE', label: 'Couple' },
  { value: 'INDIVIDUAL', label: 'Individual' },
  { value: 'COMPANY_LEASE', label: 'Company lease' },
];

function FloorSelect({
  floors,
  blockId,
  value,
  onChange,
  error,
}: {
  floors: Floor[];
  blockId: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
}) {
  const available = blockId ? floors.filter((f) => f.blockId === blockId) : [];

  const valid = !value || available.some((f) => f.id === value);
  useEffect(() => {
    if (!valid) onChange('');
  }, [valid, onChange]);

  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-strong">Floor</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={!blockId}
        className="h-11 rounded-control border border-border bg-raised px-3 text-base text-strong outline-none transition-shadow focus-visible:shadow-ring disabled:opacity-60"
      >
        <option value="">
          {!blockId
            ? 'Choose a block first'
            : available.length === 0
              ? 'No floors in this block'
              : 'Select…'}
        </option>
        {available.map((f) => (
          <option key={f.id} value={f.id}>{f.name ?? `Level ${f.level}`}</option>
        ))}
      </select>
      {error && <span className="text-sm text-danger-fg">{error}</span>}
    </label>
  );
}

export function UnitForm({
  open, onOpenChange, communityId, unit, onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  communityId: string;
  unit?: Unit;
  onSaved?: () => void;
}) {
  const qc = useQueryClient();
  const editing = !!unit;
  const standalone = useCommunity().community?.operatingModel === 'STANDALONE_PROPERTY';

  // Block / floor options for the placement selects (community hierarchy).
  const { data: blocks } = useQuery({
    queryKey: [...qk.community(communityId), 'blocks', 'options'],
    queryFn: () => living.community.listBlocks(communityId, { limit: 100, sortBy: 'sortOrder', sortDir: 'asc' }),
    enabled: open,
  });
  const { data: floors } = useQuery({
    queryKey: [...qk.community(communityId), 'floors', 'options'],
    queryFn: () => living.community.listFloors(communityId, { limit: 100, sortBy: 'level', sortDir: 'asc' }),
    enabled: open,
  });

  const soleBlockId = standalone && blocks?.items.length === 1 ? blocks.items[0]!.id : null;

  const fields: FieldDef[] = [
    { name: 'unitNumber', label: 'Unit number', required: true, half: true, placeholder: 'A-1203' },
    { name: 'type', label: 'Type', half: true, placeholder: '2BHK' },
    // A standalone property with one block places every unit in it (P1-14).
    ...(soleBlockId
      ? []
      : [{
          name: 'blockId', label: 'Block', type: 'select', half: true,
          options: (blocks?.items ?? []).map((b) => ({ value: b.id, label: `${b.name} (${b.code})` })),
        } as FieldDef]),
    {
      // Floors belong to a block, so the list must follow the block chosen
      // above. Showing every floor in the community let an admin place a unit
      // on a floor in a different tower entirely.
      name: 'floorId', label: 'Floor', type: 'custom', half: true,
      render: (value, setValue, error, values) => (
        <FloorSelect
          floors={floors?.items ?? []}
          blockId={soleBlockId ?? values?.blockId ?? ''}
          value={value}
          onChange={setValue}
          error={error}
        />
      ),
    },
    { name: 'bedrooms', label: 'Bedrooms', type: 'number', half: true },
    { name: 'bathrooms', label: 'Bathrooms', type: 'number', half: true },
    { name: 'parkingSlots', label: 'Parking slots', type: 'number', half: true },
    { name: 'builtUpArea', label: 'Built-up area (sqft)', type: 'number', half: true },
    { name: 'status', label: 'Status', type: 'select', options: opt(UNIT_STATUS), half: true },
    // How the unit is HELD — a property of the flat, and distinct from the
    // "Occupied By" role noted below. The bulk importer has always accepted this
    // column and the list both shows and filters on it, so leaving it off this
    // form meant a unit added individually silently took the UNKNOWN default and
    // could only be corrected by re-importing it.
    { name: 'ownership', label: 'Ownership', type: 'select', options: opt(OWNERSHIP), half: true },
    // Standalone properties record who lives in the unit (P1-06).
    ...(standalone
      ? [{ name: 'occupancyType', label: 'Occupancy', type: 'select', options: OCCUPANCY, half: true } as FieldDef]
      : []),
    // "Occupied By" removed: owner-vs-tenant is a property of the RESIDENT
    // mapped to the unit, not of the unit itself, and it is captured when a
    // resident is assigned. Two places to state the same fact meant they
    // disagreed. The owner's own details stay here.
    //
    // Required on create: the owner is recorded (with a login) together with
    // the unit, because maintenance is billed only to owners. Later changes to
    // ownership go through the Owners panel on the unit, not these fields.
    { name: 'ownerName', label: 'Owner name', required: !editing, half: true },
    { name: 'ownerPhone', label: 'Owner mobile', type: 'tel', required: !editing, half: true },
  ];

  return (
    <FormDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? 'Edit unit' : 'Add unit'}
      description={editing ? undefined : "Choose “Owner occupied” if the owner lives here. They are then recorded as the flat's resident and can use the app for this home."}
      fields={fields}
      submitLabel={editing ? 'Save changes' : 'Add unit'}
      initial={
        editing
          ? {
              unitNumber: unit.unitNumber, type: unit.type ?? '',
              blockId: unit.blockId ?? '', floorId: unit.floorId ?? '',
              bedrooms: unit.bedrooms != null ? String(unit.bedrooms) : '',
              bathrooms: unit.bathrooms != null ? String(unit.bathrooms) : '',
              parkingSlots: String(unit.parkingSlots ?? 0),
              builtUpArea: unit.builtUpArea != null ? String(unit.builtUpArea) : '',
              status: unit.status, ownership: unit.ownership,
              occupancyType: unit.occupancyType ?? '',
              ownerName: unit.ownerName ?? '', ownerPhone: unit.ownerPhone ?? '',
            }
          : {}
      }
      onSubmit={async (formValues) => {
        const values = soleBlockId ? { ...formValues, blockId: soleBlockId } : formValues;
        const result = editing
          ? await living.community.updateUnit(unit.id, values)
          : await living.community.createUnit(communityId, values);
        await qc.invalidateQueries({ queryKey: ['units'] });
        if (editing) await qc.invalidateQueries({ queryKey: ['unit', unit.id] });
        else announceTemporaryPassword(String(values.ownerName ?? '').trim(), result);
        onSaved?.();
        return result;
      }}
    />
  );
}
