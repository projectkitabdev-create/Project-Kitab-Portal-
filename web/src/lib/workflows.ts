import { useEffect, useState } from 'react';
import { keepRecent, readRecent } from './offline';
import { supabase } from './supabase';
import { formatDate } from './data';

/**
 * Department workflows (migration 1600): each department works through its own stages and its
 * tasks carry its own fields. The catalogue is small reference data, read once per screen.
 */
export type WorkflowField = { name: string; label: string; type: 'text' | 'select' | 'date'; options?: string[]; required?: boolean; hint?: string };
export type WorkflowTemplate = { template_id: string; name: string; description: string; submit_note: string; fields: WorkflowField[]; sort_order: number };
export type WorkflowStage = { template_id: string; stage_id: string; label: string; hint: string; sort_order: number };
export type Workflows = {
  templates: WorkflowTemplate[];
  stagesOf: (templateId: string | null | undefined) => WorkflowStage[];
  templateOf: (templateId: string | null | undefined) => WorkflowTemplate | undefined;
  /** The workflow a department's NEW tasks use ("general" until a leader picks one). */
  departmentTemplate: (departmentId: string) => string;
  reload: () => void;
  loading: boolean;
};

type DeptRow = { department_id: string; template_id: string };

export function useWorkflows(): Workflows {
  const [kept] = useState(() => readRecent<{ t: WorkflowTemplate[]; s: WorkflowStage[]; d: DeptRow[] }>('workflows'));
  const [templates, setTemplates] = useState<WorkflowTemplate[]>(kept?.t ?? []);
  const [stages, setStages] = useState<WorkflowStage[]>(kept?.s ?? []);
  const [chosen, setChosen] = useState<DeptRow[]>(kept?.d ?? []);
  const [loading, setLoading] = useState(!kept);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let active = true;
    void Promise.all([
      supabase.from('workflow_templates').select('template_id, name, description, submit_note, fields, sort_order').order('sort_order'),
      supabase.from('workflow_stages').select('template_id, stage_id, label, hint, sort_order').order('sort_order'),
      supabase.from('department_workflows').select('department_id, template_id')
    ]).then(([t, s, d]) => {
      if (!active) return;
      setTemplates(Array.isArray(t.data) ? (t.data as WorkflowTemplate[]) : []);
      setStages(Array.isArray(s.data) ? (s.data as WorkflowStage[]) : []);
      setChosen(Array.isArray(d.data) ? (d.data as DeptRow[]) : []);
      if (Array.isArray(t.data) && Array.isArray(s.data) && Array.isArray(d.data)) keepRecent('workflows', { t: t.data, s: s.data, d: d.data });
      setLoading(false);
    });
    return () => { active = false; };
  }, [tick]);
  return {
    templates,
    stagesOf: (id) => stages.filter((s) => s.template_id === id).sort((a, b) => a.sort_order - b.sort_order),
    templateOf: (id) => templates.find((t) => t.template_id === id),
    departmentTemplate: (dept) => chosen.find((c) => c.department_id === dept)?.template_id ?? 'general',
    reload: () => setTick((n) => n + 1),
    loading
  };
}

/** A task's filled-in fields, in the workflow's order, ready to show ("Format: Website blog"). */
export function detailPairs(template: WorkflowTemplate | undefined, details: Record<string, string> | null | undefined): { label: string; value: string }[] {
  if (!template || !details) return [];
  return template.fields
    .filter((f) => details[f.name])
    .map((f) => ({ label: f.label, value: f.type === 'date' ? formatDate(details[f.name]) : details[f.name] }));
}
