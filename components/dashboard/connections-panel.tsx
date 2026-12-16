'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingState } from '@/components/dashboard/shared';
import { useToast } from '@/hooks/use-toast';
import {
  insertIntegrationRow,
  deleteIntegrationRow,
  updateIntegrationRow,
} from '@/lib/integrations';

export interface FieldDef {
  key: string;
  label: string;
  placeholder?: string;
  type?: 'text' | 'password';
  required?: boolean;
}

export interface ColumnDef {
  key: string;
  label: string;
  render?: (row: Record<string, unknown>) => string | null | undefined;
}

interface ConnectionsPanelProps {
  title: string;
  description: string;
  emptyTitle: string;
  emptyDescription: string;
  table:
    | 'google_connections'
    | 'ai_provider_keys'
    | 'social_connections'
    | 'automation_connections'
    | 'notification_channels';
  fetchRows: () => Promise<unknown[]>;
  createFields: FieldDef[];
  columns: ColumnDef[];
  initialValues?: Record<string, unknown>;
}

export function ConnectionsPanel({
  title,
  description,
  emptyTitle,
  emptyDescription,
  table,
  fetchRows,
  createFields,
  columns,
  initialValues = {},
}: ConnectionsPanelProps) {
  const { toast } = useToast();
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRows((await fetchRows()) as Record<string, unknown>[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, [fetchRows]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = useCallback(async () => {
    const missing = createFields.filter((f) => f.required && !form[f.key]?.trim());
    if (missing.length > 0) {
      toast({
        title: 'Missing fields',
        description: `Please fill in: ${missing.map((f) => f.label).join(', ')}`,
        variant: 'destructive',
      });
      return;
    }
    setSaving(true);
    try {
      await insertIntegrationRow(table, { ...initialValues, ...form });
      toast({ title: 'Created' });
      setShowCreate(false);
      setForm({});
      await load();
    } catch (err) {
      toast({
        title: 'Create failed',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  }, [createFields, form, initialValues, load, table, toast]);

  const handleDelete = useCallback(async (id: string) => {
    try {
      await deleteIntegrationRow(table, id);
      setRows((prev) => prev.filter((r) => r.id !== id));
      toast({ title: 'Deleted' });
    } catch (err) {
      toast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setDeletingId(null);
    }
  }, [table, toast]);

  const handleToggle = useCallback(async (row: Record<string, unknown>, field: string) => {
    try {
      const updated = await updateIntegrationRow(table, row.id as string, {
        [field]: !row[field],
      });
      setRows((prev) => prev.map((r) => (r.id === row.id ? updated : r)));
    } catch (err) {
      toast({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    }
  }, [table, toast]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={() => setShowCreate(true)}>
            <Plus className="mr-2 h-4 w-4" />
            Add
          </Button>
        </div>
      </div>

      {loading ? (
        <LoadingState message="Loading..." />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : rows.length === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((row) => (
            <Card key={row.id as string} className="glass glass-hover p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  {columns.map((col) => {
                    const value = col.render ? col.render(row) : (row[col.key] as string);
                    if (value == null) return null;
                    return (
                      <p key={col.key} className={col.key === columns[0].key ? 'truncate text-sm font-semibold' : 'mt-0.5 truncate text-xs text-muted-foreground'}>
                        {value}
                      </p>
                    );
                  })}
                </div>
                <div className="flex shrink-0 gap-1">
                  {typeof row.is_active === 'boolean' && (
                    <button
                      type="button"
                      onClick={() => handleToggle(row, 'is_active')}
                      className={`relative h-5 w-9 rounded-full transition-colors ${
                        row.is_active ? 'bg-primary' : 'bg-muted'
                      }`}
                      title={row.is_active ? 'Active — click to pause' : 'Paused — click to activate'}
                    >
                      <span
                        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                          row.is_active ? 'translate-x-4' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setDeletingId(row.id as string);
                      handleDelete(row.id as string);
                    }}
                    disabled={deletingId === row.id}
                    title="Delete"
                  >
                    {deletingId === row.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    )}
                  </Button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {row.status != null && (
                  <Badge
                    variant="secondary"
                    className={
                      row.status === 'connected' || row.status === 'active'
                        ? 'bg-success/15 text-success'
                        : 'bg-warning/15 text-warning'
                    }
                  >
                    {String(row.status)}
                  </Badge>
                )}
                {row.is_active != null && (
                  <Badge variant="outline">
                    {row.is_active ? 'Enabled' : 'Disabled'}
                  </Badge>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add {title}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {createFields.map((f) => (
              <div key={f.key} className="space-y-1.5">
                <Label>{f.label}</Label>
                <Input
                  type={f.type ?? 'text'}
                  value={form[f.key] ?? ''}
                  placeholder={f.placeholder}
                  onChange={(e) => setForm((prev) => ({ ...prev, [f.key]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreate} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
