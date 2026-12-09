import Dash from '@/components/Dash.js';
import { Alert, PageHead } from '@/components/ui.js';
import { saveRolePermissions } from '@/app/actions/admin.js';
import { guard } from '@/lib/guard.js';
import { isPlatformUser, userRoles } from '@/lib/permissions.js';
import { redirect } from 'next/navigation';
import { db } from '@/lib/db.js';
import { PERMISSIONS, LOCKED_ROLES, SUPER_ONLY, VISIBLE_ROLES } from '@/lib/catalog.js';

export const dynamic = 'force-dynamic';

export default async function RolesPage({ searchParams }) {
  const sp = await searchParams;
  const me = await guard('role.manage');
  if (!(await isPlatformUser(me.id))) redirect('/forbidden'); // roles are shared by every client: Super Admin and Owner only
  const myKeys = (await userRoles(me.id)).map((r) => r.key);
  // A Super Admin or an owner can change every role. An Admin changes the team roles; the Admin role itself stays as it is.
  const top = myKeys.includes('super_admin') || myKeys.includes('owner');
  const roles = await db.rows(
    `select r.*, (select count(*)::int from memberships m where m.role_id = r.id) as people from roles r
      where r.key = any($1)
      order by array_position($1::text[], r.key)`,
    [VISIBLE_ROLES]
  );
  const granted = new Set((await db.rows('select r.key, rp.permission from role_permissions rp join roles r on r.id = rp.role_id')).map((x) => `${x.key}|${x.permission}`));
  const groups = [...new Set(PERMISSIONS.map((p) => p.group))];

  return (
    <Dash active="roles">
      <PageHead title="Roles & access" sub={top ? 'Tick what each role can do, then save. Super Admin is locked so you cannot lock yourself out. Platform settings are only ever the Super Admin\'s.' : 'Tick what the team roles can do (the Photographer, the Registration desk, the Intern and the Guest), then save. The Admin role is kept as it is. Every change is recorded in the Audit log.'} />
      <Alert error={sp.error} notice={sp.notice} />

      <form action={saveRolePermissions} className="card tight">
        <div className="toolbar"><span className="muted small">Roles that apply to one event are given to a person for a single event (for example Registration desk for one event only).</span><button className="small" style={{ marginLeft: 'auto', marginTop: 0 }}>Save changes</button></div>
        <div style={{ overflowX: 'auto' }}>
          <table className="matrix tbl-pad">
            <thead>
              <tr><th style={{ minWidth: 300 }}>Permission</th>{roles.map((r) => (
                <th key={r.id}>{r.name}<div style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 500, color: '#9aa0bb' }}>{r.scope === 'event' ? 'One event' : 'Organisation'} · {r.people} {r.people === 1 ? 'person' : 'people'}</div></th>
              ))}</tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <GroupRows key={g} group={g} roles={roles} granted={granted} top={top} />
              ))}
            </tbody>
          </table>
        </div>
        <div className="toolbar" style={{ borderTop: '1px solid var(--line)', borderBottom: 0 }}><button className="small" style={{ marginTop: 0 }}>Save changes</button></div>
      </form>

    </Dash>
  );
}

function GroupRows({ group, roles, granted, top }) {
  return (
    <>
      <tr className="grp"><td colSpan={roles.length + 1}>{group}</td></tr>
      {PERMISSIONS.filter((p) => p.group === group).map((p) => (
        <tr key={p.key}>
          <td><b>{p.label}</b><div className="muted small">{p.key}</div></td>
          {roles.map((r) => {
            const locked = LOCKED_ROLES.includes(r.key) || SUPER_ONLY.includes(p.key) || (!top && r.key === 'admin');
            const on = (r.key === 'super_admin') || (r.key === 'owner' && !SUPER_ONLY.includes(p.key)) || granted.has(`${r.key}|${p.key}`);
            return (
              <td key={r.id}>
                <input type="checkbox" name={`p__${r.key}__${p.key}`} defaultChecked={on} disabled={locked} aria-label={`${r.name}: ${p.label}`} />
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}
