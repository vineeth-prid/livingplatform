import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { qk } from '@living/hooks';
import { LivingApiError } from '@living/living-sdk';
import type { Community } from '@living/types';
import {
  Button, Card, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
  DropdownMenuTrigger, EmptyState, FilterSelect, LoadingState, PageContainer, PageHeader,
  PageTransition, Pagination, SearchInput, toast, useConfirm,
} from '@living/ui';
import {
  Building2, Copy, KeyRound, LogIn, MoreHorizontal, Pencil, Plus, Power, SearchX, Trash2,
} from 'lucide-react';

import { living } from '../../lib/living';
import { beginImpersonation, cancelImpersonation } from './impersonation';
import { CommunityAdminCredentials } from './community-admin-credentials';
import { CommunityEditForm } from './community-edit-form';
import { ProvisionCommunityForm, type ProvisionedLogin } from './provision-community-form';
import { Tabs } from '../shared/tabs';

const typeLabel = (t: string) => t.charAt(0) + t.slice(1).toLowerCase();

/** One column grid for the header and every row, so the register lines up. */
const ROW =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 py-3 ' +
  'md:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto]';

/** Operating model filter (P0-07). A payload without the field is a community. */
const MODEL_OPTIONS = [
  { value: 'RESIDENTIAL_COMMUNITY', label: 'Communities' },
  { value: 'STANDALONE_PROPERTY', label: 'Standalone properties' },
];
const modelOf = (c: Community) => c.operatingModel ?? 'RESIDENTIAL_COMMUNITY';

/**
 * Platform-Admin control plane: every community across all tenants, and the
 * one-flow provisioning of a new community + its Association Admin. Associations
 * cannot reach this — it's the operator's oversight of what exists "under him".
 */
const TABS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'inactive', label: 'Inactive' },
];

export function AdminCommunitiesPage() {
  const qc = useQueryClient();
  const [provisioning, setProvisioning] = useState(false);
  const [credentials, setCredentials] = useState<ProvisionedLogin | null>(null);
  const [loggingInId, setLoggingInId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Community | null>(null);
  const [viewingCreds, setViewingCreds] = useState<Community | null>(null);
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [model, setModel] = useState('');
  const [page, setPage] = useState(1);
  const confirm = useConfirm();

  // Every community, filtered and paged here (10 a page) so tabs and search
  // cover the whole list, not just the page on screen.
  const { data, isLoading } = useQuery({
    queryKey: qk.communities({ limit: 500 }),
    queryFn: () => living.community.list({ limit: 500, sortBy: 'name', sortDir: 'asc' }),
  });

  const remove = useMutation({
    mutationFn: (c: Community) => living.community.remove(c.id),
    onSuccess: (_r, c) => { void qc.invalidateQueries({ queryKey: ['communities'] }); toast.success(`${c.name} deleted`); },
    onError: (e) => toast.error(e instanceof LivingApiError ? e.message : 'Could not delete the community'),
  });
  async function onDelete(c: Community) {
    const ok = await confirm({
      title: `Delete ${c.name}?`,
      description:
        'The community disappears from the platform and nobody in it — admin, residents, staff or vendors — can open it any more. ' +
        'Its records are kept (not erased) for audit, but there is no undo button here.',
      confirmLabel: `Delete ${c.code}`,
      tone: 'danger',
    });
    if (ok) remove.mutate(c);
  }

  const toggleStatus = useMutation({
    mutationFn: (c: Community) =>
      living.community.update(c.id, { status: c.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['communities'] }); toast.success('Status updated'); },
    onError: (e) => toast.error(e instanceof LivingApiError ? e.message : 'Could not update status'),
  });

  const all = data?.items ?? [];
  const q = search.trim().toLowerCase();
  const communities = all
    .filter((c) => (tab === 'all' ? true : tab === 'active' ? c.status === 'ACTIVE' : c.status !== 'ACTIVE'))
    .filter((c) => (model === '' ? true : modelOf(c) === model))
    .filter((c) =>
      q === ''
        ? true
        : [c.name, c.code, c.city, c.state].some((f) => f?.toLowerCase().includes(q)));
  const PER_PAGE = 10;
  const totalPages = Math.max(1, Math.ceil(communities.length / PER_PAGE));
  // A new filter, or a deletion that empties the last page, starts again in range.
  useEffect(() => setPage(1), [tab, q, model]);
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);
  const pageRows = communities.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  const copy = (text: string) => {
    void navigator.clipboard.writeText(text).then(() => toast.success('Copied'));
  };

  // Swap into the community admin's session; a full reload re-bootstraps the app
  // as that admin. The banner (dashboard shell) offers the return trip.
  const loginAs = async (id: string, name: string) => {
    if (loggingInId) return; // a second click while the swap is in flight
    setLoggingInId(id);
    // Stash first: the call below replaces our tokens, so this is the last
    // moment the platform-admin session can be captured.
    beginImpersonation(name);
    try {
      await living.platform.loginAsCommunity(id);
      window.location.assign('/');
    } catch (err) {
      // Restores the platform tokens, not just the stash — see cancelImpersonation.
      cancelImpersonation();
      setLoggingInId(null);
      toast.error(err instanceof LivingApiError ? err.message : 'Could not sign in as this community');
    }
  };

  return (
    <PageTransition>
      <PageContainer>
        <PageHeader
          eyebrow="Platform admin"
          title="Properties & communities"
          description="Every community and standalone property across all customers. Provision a new one here."
          actions={
            <Button onClick={() => setProvisioning(true)}>
              <Plus className="h-4 w-4" /> Provision
            </Button>
          }
        />

        {credentials && (
          <Card variant="elevated" className="mb-6 flex flex-col gap-3 border-brand/30">
            <div className="flex items-center gap-2 text-strong">
              <KeyRound className="h-4 w-4 text-brand" />
              <span className="text-sm font-semibold">{credentials.title}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <CredField label={credentials.loginLabel} value={credentials.login} onCopy={copy} />
              {credentials.temporaryPassword && (
                <CredField label="Temporary password" value={credentials.temporaryPassword} onCopy={copy} mono />
              )}
            </div>
            <p className="text-xs text-subtle">
              {credentials.temporaryPassword
                ? 'The password is shown only now. They sign in and should change it immediately.'
                : 'They sign in with their existing password; the new property is already in their workspace switcher.'}
            </p>
            <div>
              <Button variant="secondary" size="sm" onClick={() => setCredentials(null)}>Dismiss</Button>
            </div>
          </Card>
        )}

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Tabs tabs={TABS} active={tab} onChange={setTab} />
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <FilterSelect
              value={model}
              onValueChange={setModel}
              options={MODEL_OPTIONS}
              placeholder="All operating models"
              className="w-full sm:w-52"
            />
            <SearchInput
              value={search}
              onValueChange={setSearch}
              placeholder="Search"
              className="w-full sm:w-64"
            />
          </div>
        </div>

        {isLoading ? (
          <LoadingState />
        ) : communities.length === 0 && all.length > 0 ? (
          <EmptyState
            icon={SearchX}
            title="No matches"
            description="Nothing fits these filters."
            action={
              <Button variant="secondary" onClick={() => { setTab('all'); setModel(''); setSearch(''); }}>
                Clear filters
              </Button>
            }
          />
        ) : communities.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="No communities"
            description="Provision your first community and its association admin to get started."
            action={<Button onClick={() => setProvisioning(true)}><Plus className="h-4 w-4" /> Provision community</Button>}
          />
        ) : (
          <Card variant="elevated" padded={false} className="overflow-hidden">
            <div className={`${ROW} hidden border-b border-border-subtle py-2 text-xs text-subtle md:grid`} aria-hidden>
              <span className="pl-5">Name</span>
              <span>Location</span>
              <span>Type</span>
              <span />
            </div>
            <ul className="flex flex-col divide-y divide-border-subtle">
              {pageRows.map((c) => {
                const active = c.status === 'ACTIVE';
                const busy = (toggleStatus.isPending && toggleStatus.variables?.id === c.id)
                  || (remove.isPending && remove.variables?.id === c.id);
                return (
                  <li key={c.id} className={ROW}>
                    <button type="button" onClick={() => setEditing(c)}
                      className="flex min-w-0 items-center gap-3 text-left transition-colors hover:text-brand">
                      {/* Signature: the register's status dot */}
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${active ? 'bg-success-solid' : 'bg-border-strong'}`}
                        title={active ? 'Active' : 'Inactive'}
                      />
                      <span className="sr-only">{active ? 'Active' : 'Inactive'}</span>
                      <span className={`truncate text-sm font-medium ${active ? 'text-strong' : 'text-subtle'}`}>{c.name}</span>
                      <span className="shrink-0 font-mono text-xs text-subtle">{c.code}</span>
                    </button>
                    <span className="hidden truncate text-sm text-subtle md:block">
                      {[c.city, c.state].filter(Boolean).join(', ') || '—'}
                    </span>
                    <span className="hidden truncate text-sm text-subtle md:block">
                      {modelOf(c) === 'STANDALONE_PROPERTY' ? 'Property' : 'Community'} · {typeLabel(c.type)}
                    </span>
                    <span className="flex items-center justify-end gap-1">
                      <Button variant="ghost" size="sm" loading={loggingInId === c.id} onClick={() => loginAs(c.id, c.name)}>
                        <LogIn className="h-4 w-4" /> Log in as admin
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="sm" loading={busy} aria-label={`More actions for ${c.name}`}>
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                          <DropdownMenuItem onSelect={() => setEditing(c)}>
                            <Pencil className="h-4 w-4" /> Edit details
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setViewingCreds(c)}>
                            <KeyRound className="h-4 w-4" /> Admin login
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => toggleStatus.mutate(c)}>
                            <Power className="h-4 w-4" /> {active ? 'Deactivate' : 'Activate'}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onSelect={() => void onDelete(c)} className="text-danger-fg focus:text-danger-fg">
                            <Trash2 className="h-4 w-4" /> Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </span>
                  </li>
                );
              })}
            </ul>
            {communities.length > PER_PAGE && (
              <div className="border-t border-border-subtle px-5 pb-3">
                <Pagination
                  meta={{ page, limit: PER_PAGE, total: communities.length, totalPages }}
                  onPageChange={setPage}
                />
              </div>
            )}
          </Card>
        )}

        <ProvisionCommunityForm
          open={provisioning}
          onOpenChange={setProvisioning}
          onProvisioned={setCredentials}
        />
        {viewingCreds && (
          <CommunityAdminCredentials
            communityId={viewingCreds.id}
            communityName={viewingCreds.name}
            open={!!viewingCreds}
            onOpenChange={(o) => !o && setViewingCreds(null)}
          />
        )}
        {editing && (
          <CommunityEditForm
            community={editing}
            open={!!editing}
            onOpenChange={(o) => !o && setEditing(null)}
          />
        )}
      </PageContainer>
    </PageTransition>
  );
}

function CredField({
  label, value, onCopy, mono,
}: {
  label: string;
  value: string;
  onCopy: (v: string) => void;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-subtle">{label}</span>
      <div className="flex items-center gap-2">
        <code className={`flex-1 truncate rounded-control bg-sunken px-2.5 py-1.5 text-sm text-strong ${mono ? 'font-mono' : ''}`}>
          {value}
        </code>
        <Button variant="ghost" size="sm" onClick={() => onCopy(value)} aria-label={`Copy ${label}`}>
          <Copy className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
