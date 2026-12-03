# Management trial: practice area

Management members learn the portal on the live site, using pretend work kept apart in two practice
departments (migration 2700). All practice people and content are synthetic.

## Before the session
1. Supabase dashboard → SQL Editor → run:
   ```sql
   select app.load_practice_data();
   ```
   It returns how many leaders joined. Every current leader (department heads, HR, Integrated
   Operations, IO Director, Campaigns Leadership, Executive Council, Managing Trustees) becomes manager of
   **Practice: Writing desk** and **Practice: Design desk**, and gets a welcome note in their Inbox.
   Leaders appointed later are not added; run removal and loading again to include them.
2. Ask everyone to sign in and open **Getting started** in the menu. It shows the pages they can use, each
   with a "Try:" step in the practice area.

## What is in the practice area
- A blog post waiting for review, a task in progress and an approved poster.
- A request waiting to be accepted, and an accepted one waiting to be delivered.
- Issues at the department head, IO Manager and board steps.
- A workflow waiting for HR and Integrated Operations.
- A drive next Saturday to say you are going to.

The four practice people are inactive: they cannot sign in, get no email and are not counted.

## After the trial
```sql
select app.remove_practice_data();
```
It deletes everything in the practice departments, including what leaders created there, plus the
practice roles and people. Real work and real roles are untouched. Audit entries stay, because the audit
log is append-only. If a real department has started using a workflow approved in the practice area,
removal stops with `PRACTICE_WORKFLOW_IN_REAL_USE` and changes nothing.
