import { useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { qk, Can } from '@living/hooks';
import { Button, Card } from '@living/ui';
import { DoorOpen, KeyRound, Upload } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import type { Unit } from '@living/types';

import { useCommunity } from '../community/community-context';
import { living } from '../../lib/living';
import { ListScaffold, StatusBadge, useListQuery, type ListColumn } from '../master-data';
import { opt, OWNERSHIP, UNIT_STATUS } from '../master-data/options';
import { BulkUploadDrawer } from '../shared/bulk-upload';
import { UnitForm } from './unit-form';

const ownershipLabel = (o: string) => o.charAt(0) + o.slice(1).toLowerCase().replace(/_/g, ' ');

/**
 * Open notices to vacate (P1-16): owner, property manager and platform admin.
 * Polls so a notice raised in the resident app shows up without a reload.
 */
function VacateNoticesCard({ communityId }: { communityId: string }) {
  const { data } = useQuery({
    queryKey: ['vacate-notices', communityId, 'OPEN'],
    queryFn: () => living.community.listVacateNotices(communityId, 'OPEN'),
    refetchInterval: 60_000,
  });
  if (!data?.length) return null;
  const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <Card id="vacate-notices" className="mb-4 p-0">
      <div className="flex items-center gap-2 border-b border-border-subtle px-5 py-3">
        <DoorOpen className="h-4 w-4 text-brand" />
        <h2 className="text-sm font-semibold text-strong">Notices to vacate</h2>
        <span className="text-xs text-subtle">{data.length} open</span>
      </div>
      <ul className="divide-y divide-border-subtle">
        {data.map((n) => (
          <li key={n.id} className="grid gap-1 px-5 py-3 text-sm sm:grid-cols-[6rem_1fr_9rem_9rem] sm:items-center">
            <Link to="/units/$unitId" params={{ unitId: n.unitId }} className="font-mono font-medium text-strong hover:underline">
              {n.unitNumber}
            </Link>
            <span className="min-w-0">
              <span className="text-strong">{n.occupant.name}</span>
              {n.reason && <span className="block truncate text-xs text-subtle">{n.reason}</span>}
            </span>
            <span><span className="text-xs text-subtle">Moving out </span>{day(n.intendedMoveOutDate)}</span>
            <span className="text-xs text-subtle">Raised {day(n.createdAt)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function UnitsListPage() {
  const { communityId, community } = useCommunity();
  const standalone = community?.operatingModel === 'STANDALONE_PROPERTY';
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Resolve block ids → names once, so the list can show block without N+1 fetches.
  const { data: blocks } = useQuery({
    queryKey: [...qk.community(communityId ?? ''), 'blocks', 'map'],
    queryFn: () => living.community.listBlocks(communityId!, { limit: 100 }),
    enabled: !!communityId,
  });
  const blockName = useMemo(() => {
    const m = new Map<string, string>();
    for (const b of blocks?.items ?? []) m.set(b.id, b.name);
    return m;
  }, [blocks]);

  // A single-block property shows Floor → Unit; the block adds nothing (P1-14).
  const multiBlock = (blocks?.items.length ?? 0) > 1;
  const columns: ListColumn<Unit>[] = [
    { key: 'unitNumber', header: 'Unit', sortKey: 'unitNumber', cell: (u) => <span className="font-mono font-medium text-strong">{u.unitNumber}</span> },
    ...(multiBlock || !standalone
      ? [{ key: 'block', header: 'Block', cell: (u: Unit) => u.blockId ? (blockName.get(u.blockId) ?? '—') : <span className="text-subtle">—</span> }]
      : []),
    { key: 'type', header: 'Type', sortKey: 'type', cell: (u) => u.type ?? <span className="text-subtle">—</span> },
    { key: 'beds', header: 'Beds', align: 'center', cell: (u) => u.bedrooms ?? '—' },
    { key: 'ownership', header: 'Ownership', cell: (u) => <span className="text-sm text-muted">{ownershipLabel(u.ownership)}</span> },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (u) => <StatusBadge status={u.status} /> },
  ];

  const query = useListQuery<Unit>({
    queryKey: qk.units(communityId ?? '', 'list'),
    basePath: '/units',
    filterKeys: ['status', 'ownership', 'blockId'],
    defaultSort: 'unitNumber',
    enabled: !!communityId,
    fetch: (params) => living.community.listUnits(communityId!, params),
  });

  /*
    Units nobody is recorded as owning.

    The ownership migration deliberately refused to infer an owner from whoever
    happened to live in a flat, so this is the admin's worklist. Shown as a
    banner rather than a separate page: it is temporary work with a natural end,
    and it disappears the moment the last unit is resolved.
  */
  const gaps = useQuery({
    queryKey: ['units', communityId, 'ownership-gaps'],
    queryFn: () => living.people.ownershipGaps(communityId!, 1),
    enabled: !!communityId,
    staleTime: 5 * 60_000,
  });

  return (
    <>
      {standalone && communityId && (
        <Can perm="vacate-notice:read">
          <VacateNoticesCard communityId={communityId} />
        </Can>
      )}
      {(gaps.data?.total ?? 0) > 0 && (
        <div className="mb-4 flex items-start gap-2.5 rounded-card bg-[var(--warning-bg)] px-4 py-3 text-sm text-[var(--warning-fg)]">
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>Some units have no owner recorded.</strong> Maintenance charges are billed to
            the owner, so open a unit and add one under <strong>Ownership</strong>. Until then those
            flats keep behaving as they do today — except that a tenant is never shown the bill.
          </span>
        </div>
      )}
      <ListScaffold
        title="Units"
        description="Every home and space across the community."
        query={query}
        columns={columns}
        rowKey={(u) => u.id}
        onRowClick={(u) => navigate({ to: `/units/${u.id}` })}
        searchPlaceholder="Search unit number…"
        filters={[
          { key: 'status', placeholder: 'All statuses', options: opt(UNIT_STATUS) },
          { key: 'ownership', placeholder: 'All ownership', options: opt(OWNERSHIP) },
          ...(blocks?.items.length && (multiBlock || !standalone)
            ? [{ key: 'blockId', placeholder: 'All blocks', options: blocks.items.map((b) => ({ value: b.id, label: b.name })) }]
            : []),
        ]}
        createPermission="unit:create"
        createLabel="Add unit"
        onCreate={() => setCreating(true)}
        headerActions={
          <Can perm="unit:create">
            <Button variant="secondary" onClick={() => setUploading(true)}>
              <Upload className="h-4 w-4" /> Bulk upload
            </Button>
          </Can>
        }
      />
      {communityId && (
        <>
          <UnitForm open={creating} onOpenChange={setCreating} communityId={communityId} onSaved={() => query.refetch()} />
          <BulkUploadDrawer open={uploading} onOpenChange={setUploading} kind="units" communityId={communityId} onDone={() => query.refetch()} />
        </>
      )}
    </>
  );
}
