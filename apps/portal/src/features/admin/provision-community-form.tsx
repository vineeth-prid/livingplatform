import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { living } from '../../lib/living';
import { FormDrawer, type FieldDef } from '../master-data';

const TYPE_OPTIONS = [
  { value: 'APARTMENT', label: 'Apartment' },
  { value: 'VILLA', label: 'Villa' },
  { value: 'MIXED', label: 'Mixed use' },
  { value: 'COMMERCIAL', label: 'Commercial' },
];

const communityFields: FieldDef[] = [
  { name: 'name', label: 'Community name', required: true, placeholder: 'The Arbour' },
  { name: 'code', label: 'Code', required: true, half: true, placeholder: 'ARB' },
  { name: 'type', label: 'Type', type: 'select', required: true, half: true, options: TYPE_OPTIONS },
  { name: 'city', label: 'City', half: true },
  { name: 'state', label: 'State', half: true },
  { name: 'adminEmail', label: 'Association admin email', type: 'email', required: true, placeholder: 'admin@thearbour.com' },
];

// P1-12: one owner, one building. A mobile number that already owns a
// property adds this one to the same portfolio ("Add to existing owner").
const propertyFields: FieldDef[] = [
  { name: 'name', label: 'Property name', required: true, placeholder: 'Sai Residency' },
  { name: 'code', label: 'Code', required: true, half: true, placeholder: 'SAI' },
  { name: 'type', label: 'Type', type: 'select', half: true, options: TYPE_OPTIONS },
  { name: 'addressLine1', label: 'Address' },
  { name: 'city', label: 'City', half: true },
  { name: 'state', label: 'State', half: true },
  { name: 'pincode', label: 'PIN code', half: true },
  { name: 'ownerFirstName', label: 'Owner first name', required: true, half: true },
  { name: 'ownerLastName', label: 'Owner last name', required: true, half: true },
  { name: 'ownerPhone', label: 'Owner mobile (login username)', type: 'tel', required: true, half: true },
  { name: 'ownerEmail', label: 'Owner email', type: 'email', half: true },
  { name: 'floors', label: 'Floors', type: 'number', half: true, placeholder: '4' },
  { name: 'unitsPerFloor', label: 'Units per floor', type: 'number', half: true, placeholder: '2' },
  {
    name: 'startFloor', label: 'Numbering starts at', type: 'select', half: true,
    options: [{ value: '1', label: 'First floor (101…)' }, { value: '0', label: 'Ground floor (G01…)' }],
  },
  { name: 'unitPrefix', label: 'Unit prefix', half: true, placeholder: 'Optional, e.g. A-' },
];

type Model = 'community' | 'property';

/** What the page shows once, after provisioning. */
export interface ProvisionedLogin {
  title: string;
  loginLabel: string;
  login: string;
  /** Null when an existing owner account was reused — it keeps its password. */
  temporaryPassword: string | null;
}

const num = (v?: string) => (v && v.trim() !== '' ? Number(v) : undefined);

/**
 * Platform-Admin provisioning drawer. Community: the community and its
 * Association Admin. Standalone property: the building, its units and its
 * owner. The one-time password comes back and is shown once by the page.
 */
export function ProvisionCommunityForm({
  open, onOpenChange, onProvisioned,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onProvisioned: (login: ProvisionedLogin) => void;
}) {
  const qc = useQueryClient();
  const [model, setModel] = useState<Model>('community');

  const picker: FieldDef = {
    name: 'model',
    label: 'What are you provisioning?',
    type: 'custom',
    render: () => (
      <div role="radiogroup" className="grid grid-cols-2 gap-2">
        {([['community', 'Community'], ['property', 'Standalone property']] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={model === value}
            onClick={() => setModel(value)}
            className={
              'rounded-md border px-3 py-2 text-sm transition-colors ' +
              (model === value ? 'border-brand bg-brand/10 text-strong' : 'border-border-subtle text-subtle hover:text-strong')
            }
          >
            {label}
          </button>
        ))}
      </div>
    ),
  };

  return (
    <FormDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={model === 'community' ? 'Provision community' : 'Provision property'}
      description={
        model === 'community'
          ? 'Creates the community and its Association Admin. Share the one-time password with them; they sign in and build it out.'
          : "Creates the building, its floors and units, and the owner's login. An owner mobile that already owns a property adds this one to their portfolio."
      }
      fields={[picker, ...(model === 'community' ? communityFields : propertyFields)]}
      submitLabel="Provision"
      onSubmit={async (values) => {
        let login: ProvisionedLogin;
        if (model === 'community') {
          const result = await living.platform.provisionCommunity({
            name: values.name ?? '',
            code: (values.code ?? '').toUpperCase(),
            type: values.type ?? '',
            city: values.city,
            state: values.state,
            adminEmail: values.adminEmail ?? '',
          });
          login = {
            title: 'Association admin created — share these once',
            loginLabel: 'Email',
            login: result.admin.email,
            temporaryPassword: result.admin.temporaryPassword,
          };
        } else {
          const result = await living.platform.provisionProperty({
            name: values.name ?? '',
            code: (values.code ?? '').toUpperCase(),
            ...(values.type ? { type: values.type } : {}),
            addressLine1: values.addressLine1 || undefined,
            city: values.city || undefined,
            state: values.state || undefined,
            pincode: values.pincode || undefined,
            ownerFirstName: values.ownerFirstName ?? '',
            ownerLastName: values.ownerLastName ?? '',
            ownerPhone: values.ownerPhone ?? '',
            ownerEmail: values.ownerEmail || undefined,
            floors: num(values.floors),
            unitsPerFloor: num(values.unitsPerFloor),
            startFloor: values.startFloor === '0' ? 0 : values.startFloor === '1' ? 1 : undefined,
            unitPrefix: values.unitPrefix || undefined,
          });
          login = {
            title: result.owner.addedToExistingPortfolio
              ? `Added to the owner's portfolio — ${result.units} units created`
              : `Property and owner created — ${result.units} units. Share these once`,
            loginLabel: 'Owner username',
            login: result.owner.username,
            temporaryPassword: result.owner.temporaryPassword,
          };
        }
        await qc.invalidateQueries({ queryKey: ['communities'] });
        onProvisioned(login);
        return login;
      }}
    />
  );
}
