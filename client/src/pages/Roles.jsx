import { useEffect, useState } from 'react';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';

const blank = { name: '', description: '', permissions: [] };

function RoleEditor({ value, catalog, busy, onChange, onCancel, onSave }) {
  const togglePermission = (permission) => {
    const permissions = value.permissions.includes(permission)
      ? value.permissions.filter((p) => p !== permission)
      : [...value.permissions, permission];
    onChange({ ...value, permissions });
  };
  return (
    <form className="space-y-4" onSubmit={onSave}>
      <div className="grid gap-3 md:grid-cols-2">
        <div><label className="label" htmlFor="custom-role-name">Role name</label><input id="custom-role-name" autoFocus className="input" minLength={2} maxLength={40} required value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} /></div>
        <div><label className="label" htmlFor="custom-role-description">Description</label><input id="custom-role-description" className="input" maxLength={180} value={value.description} onChange={(e) => onChange({ ...value, description: e.target.value })} /></div>
      </div>
      <fieldset><legend className="label mb-2">Permissions</legend><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {catalog.map((permission) => <label key={permission} className="flex items-center gap-2 rounded-lg border border-paper-line px-3 py-2 text-sm"><input type="checkbox" checked={value.permissions.includes(permission)} onChange={() => togglePermission(permission)} /><span>{permission}</span></label>)}
      </div><p className="mt-2 text-xs text-slate-500">User administration, access policy and system settings remain restricted to administrator roles.</p></fieldset>
      <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button><button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save role'}</button></div>
    </form>
  );
}

export default function Roles() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [editor, setEditor] = useState(null);
  const [deleteRole, setDeleteRole] = useState(null);

  const load = async () => {
    setLoading(true);
    try { const response = await api.get('/roles'); setData(response.data); }
    catch (e) { setMessage({ type: 'err', text: `Could not load roles: ${errMsg(e)}` }); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editor._id) await api.patch(`/roles/${editor._id}`, editor);
      else await api.post('/roles', editor);
      setEditor(null);
      setMessage({ type: 'ok', text: 'Role saved. Its permissions are enforced by the server.' });
      await load();
    } catch (x) { setMessage({ type: 'err', text: errMsg(x) }); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/roles/${deleteRole._id}`);
      setDeleteRole(null);
      setMessage({ type: 'ok', text: 'Custom role deleted.' });
      await load();
    } catch (x) { setMessage({ type: 'err', text: errMsg(x) }); }
    finally { setBusy(false); }
  };

  if (loading && !data) return <p className="p-4 text-sm text-slate-500">Loading roles…</p>;
  if (!data) return <div role="alert" className="rounded-md bg-ruby-soft p-3 text-sm text-ruby">{message?.text || 'Could not load roles.'}<button className="ml-3 underline" onClick={load}>Retry</button></div>;
  const customRoles = data.customRoles || [];

  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl font-extrabold text-ink">Roles and access</h1><p className="mt-1 text-sm text-slate-600">Every permission below is checked on the server. Custom roles cannot receive administrator-only access.</p></div>
      {message && <div role="status" className={`rounded-md px-3 py-2 text-sm ${message.type === 'ok' ? 'bg-leaf-soft text-leaf' : 'bg-ruby-soft text-ruby'}`}>{message.text}</div>}

      <section className="card overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-paper-line bg-paper text-slate-600"><tr><th className="p-3">Role</th><th className="p-3">Responsibilities</th><th className="p-3">Access</th></tr></thead>
          <tbody>{Object.entries(data.info).map(([key, role]) => <tr key={key} className={`border-b border-paper-line align-top last:border-0 ${user.role === key ? 'bg-gold-soft/50' : ''}`}>
            <td className="p-3 font-bold text-ink">{role.label}{user.role === key && <span className="ml-2 text-xs font-semibold text-gold-deep">You</span>}</td>
            <td className="p-3">{role.does}</td>
            <td className="p-3 text-slate-600">{key === 'owner' ? 'All permissions' : (data.permissions[key] || []).join(', ') || 'No permissions selected'}</td>
          </tr>)}</tbody>
        </table>
      </section>

      <section className="card space-y-4 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-extrabold text-ink">Custom roles</h2><p className="text-sm text-slate-600">Create a role with only the permissions a staff member needs.</p></div><button className="btn-primary" onClick={() => setEditor({ ...blank })}>Create custom role</button></div>
        {customRoles.length === 0 ? <p className="rounded-lg bg-paper p-4 text-sm text-slate-500">No custom roles yet.</p> : <div className="divide-y divide-paper-line">{customRoles.map((role) => <div key={role._id} className="flex flex-wrap items-start justify-between gap-3 py-3"><div><div className="font-bold text-ink">{role.name}</div><p className="text-sm text-slate-600">{role.description || 'No description'}</p><div className="mt-1 text-xs text-slate-500">{role.permissions.length ? role.permissions.join(' · ') : 'No permissions selected'}</div></div><div className="flex gap-2"><button className="btn-ghost" onClick={() => setEditor({ _id: role._id, name: role.name, description: role.description || '', permissions: [...role.permissions] })}>Edit</button><button className="btn-ghost text-ruby" onClick={() => setDeleteRole(role)}>Delete</button></div></div>)}</div>}
      </section>

      {editor && <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/50 p-4"><section role="dialog" aria-modal="true" aria-label={editor._id ? 'Edit custom role' : 'Create custom role'} className="card my-6 w-full max-w-4xl space-y-4 p-5 shadow-xl"><div className="flex items-center justify-between"><h2 className="text-lg font-extrabold text-ink">{editor._id ? 'Edit custom role' : 'Create custom role'}</h2><button className="btn-ghost" aria-label="Close" onClick={() => setEditor(null)}>×</button></div><RoleEditor value={editor} catalog={data.permissionCatalog || []} busy={busy} onChange={setEditor} onCancel={() => setEditor(null)} onSave={save} /></section></div>}
      {deleteRole && <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"><section role="dialog" aria-modal="true" aria-label="Delete custom role" className="card w-full max-w-md space-y-4 p-5 shadow-xl"><h2 className="text-lg font-extrabold text-ink">Delete {deleteRole.name}?</h2><p className="text-sm text-slate-600">This role can only be deleted after all assigned users have been moved to another role.</p><div className="flex justify-end gap-2"><button className="btn-ghost" onClick={() => setDeleteRole(null)}>Cancel</button><button className="btn-primary !bg-ruby" disabled={busy} onClick={remove}>{busy ? 'Deleting…' : 'Delete role'}</button></div></section></div>}
    </div>
  );
}
