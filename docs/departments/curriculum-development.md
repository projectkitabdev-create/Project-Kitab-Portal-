# Curriculum Development: workflow requirements

Source: the department's workflow document, sent to the owner on 2026-12-02 (summarised here; the
original stays with the owner). Status: **covered by the workflow builder** (16 Dec 2026): the department's steps run as a
workflow set up on the Workflows page, and its KPIs run in Reports.

## Principles the portal must respect
- **Child-centred:** every module is written for a specific age group, its attention span and interests.
- **Practical:** activities must work with minimal resources.
- **Quality:** accurate, consistent modules. **No AI-written content:** AI may be used only for
  reference or research. (The portal should state this on the submission form.)

## Member experience asked for
- Onboarding that explains the department's responsibilities, guidelines and module formats.
  → Fits the onboarding book: a department template for Curriculum Development.
- Every task carries **topic, target age group, requirements and deadline**.
- Freedom to experiment within basic guidelines; regular feedback from team leads.

## Module workflow (seven stages)
Topic planning → Task allocation → Research & creation → Submission → Review → Revision → Approval.
Review can loop through Revision any number of times before Approval.

## Hand-off to Volunteer Management (continuous loop)
1. Curriculum Development finalises a module.
2. Volunteer Management receives the approved module plus implementation instructions.
3. Volunteers run sessions with it.
4. Volunteer Management collects feedback (activities, children's engagement, practical difficulties).
5. Feedback returns to Curriculum Development for improvements (a new revision of the module).

## Portal features requested
- **Task dashboard:** assigned tasks, deadlines, progress.
- **Submission section:** document uploads and submission history.
- **Module repository:** approved modules organised by topic and age group.

## Meetings (for reference; not a portal feature yet)
New topic and activity ideas, creative challenges, peer review of finished modules, difficulties and
suggestions, progress and upcoming tasks.

## Mapping to the current build (first look)
| Asked for | Exists today | Gap |
|---|---|---|
| Task dashboard | `work_assignments` + My work | Fields for topic and age group; progress stages |
| Submission + history | `work_submissions` (revisions, review notes) | File uploads: needs a free storage choice (Supabase Storage free tier) — an owner decision |
| Review → revision → approval | Submission review statuses | Seven named stages instead of the generic ones |
| Module repository | none | New: modules table, by topic and age group, with versions |
| Hand-off and feedback loop | none | New: module → Volunteer Management with instructions; feedback back to the module |
