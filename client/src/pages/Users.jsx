import { useEffect, useMemo, useState } from 'react';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';

const blank = { name: '', username: '', password: '', role: 'cashier', branch: '' };
const PAGE_SIZE = 10;

function Modal({ title, children, onClose }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section role="dialog" aria-modal="true" aria-label={title} className="card w-full max-w-lg space-y-4 p-5 shadow-xl">
        <div className="flex items-start justify-between gap-4"><h2 className="text-lg font-extrabold text-ink">{title}</h2><button type="button" aria-label="Close" className="btn-ghost !px-2 !py-1" onClick={onClose}>×</button></div>
        {children}
      </section>
    </div>
  );
}

export default function Users() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState({});
  const [branches, setBranches] = useState([]);
  const [f, setF] = useState(blank);
  const [msg, setMsg] = useState({ type: '', text: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState(null);
  const [showInitialPassword, setShowInitialPassword] = useState(false);

  const load = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const [userResult, roleResult, branchResult] = await Promise.all([
        api.get('/users'), api.get('/roles'), api.get('/branches'),
      ]);
      setUsers(userResult.data);
      setRoles(roleResult.data.info || {});
      setBranches(branchResult.data || []);
      setMsg((current) => current.type === 'err' && current.text.startsWith('Could not load') ? { type: '', text: '' } : current);
    } catch (x) {
      setMsg({ type: 'err', text: `Could not load users: ${errMsg(x)}` });
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return users.filter((u) => {
      const roleName = roles[u.role]?.label || u.role;
      const matchesText = !needle || [u.name, u.username, roleName, u.branch?.name, u.branch?.code].some((value) => String(value || '').toLowerCase().includes(needle));
      const matchesRole = roleFilter === 'all' || u.role === roleFilter;
      const matchesStatus = statusFilter === 'all' || (statusFilter === 'active' ? u.active : !u.active);
      return matchesText && matchesRole && matchesStatus;
    });
  }, [users, roles, query, roleFilter, statusFilter]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const shown = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const assignableRoles = Object.entries(roles).filter(([key]) => key !== 'owner' || me.role === 'owner');
  useEffect(() => { setPage((current) => Math.min(current, pages)); }, [pages]);

  const add = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { ...f };
      if (!payload.branch) delete payload.branch;
      await api.post('/users', payload);
      setF(blank);
      setMsg({ type: 'ok', text: 'User added.' });
      await load(false);
    } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
    finally { setSaving(false); }
  };

  const patch = async (id, body, success = 'Changes saved.') => {
    setSaving(true);
    try {
      await api.patch(`/users/${id}`, body);
      setMsg({ type: 'ok', text: success });
      setModal(null);
      await load(false);
    } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
    finally { setSaving(false); }
  };

  const resetPassword = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post(`/users/${modal.user._id}/reset-password`, { temporaryPassword: modal.password });
      setUsers((current) => current.map((u) => u._id === modal.user._id ? { ...u, mustChangePassword: true } : u));
      setMsg({ type: 'ok', text: `Password updated for ${modal.user.username}.` });
      setModal({ kind: 'reset-done', user: modal.user, password: modal.password, showPassword: true });
    } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
    finally { setSaving(false); }
  };

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-extrabold text-ink">Users</h1><p className="mt-1 text-sm text-slate-600">Manage staff access, assigned branches and account status.</p></div>
      {msg.text && <div role="status" className={`rounded-md px-3 py-2 text-sm ${msg.type === 'ok' ? 'bg-leaf-soft text-leaf' : 'bg-ruby-soft text-ruby'}`}>{msg.text}</div>}

      <form onSubmit={add} className="card grid gap-3 p-4 md:grid-cols-3 xl:grid-cols-6 xl:items-end">
        <div><label className="label" htmlFor="user-name">Name</label><input id="user-name" className="input" autoComplete="off" required minLength={2} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div><label className="label" htmlFor="user-username">Login ID</label><input id="user-username" className="input" autoComplete="off" required minLength={3} maxLength={40} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></div>
        <div><label className="label" htmlFor="user-password">Initial password</label><div className="flex gap-2"><input id="user-password" type={showInitialPassword ? 'text' : 'password'} autoComplete="new-password" minLength={12} className="input" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /><button type="button" className="btn-ghost shrink-0" onClick={() => setShowInitialPassword((v) => !v)}>{showInitialPassword ? 'Hide' : 'Show'}</button></div><p className="mt-1 text-xs text-slate-500">At least 12 characters</p></div>
        <div><label className="label" htmlFor="user-role">Role</label><select id="user-role" className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{assignableRoles.map(([key, role]) => <option key={key} value={key}>{role.label}</option>)}</select></div>
        <div><label className="label" htmlFor="user-branch">Branch</label><select id="user-branch" className="input" value={f.branch} onChange={(e) => setF({ ...f, branch: e.target.value })}><option value="">Use my branch</option>{branches.map((b) => <option key={b._id} value={b._id}>{b.name}{b.code ? ` · ${b.code}` : ''}</option>)}</select></div>
        <button className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Add user'}</button>
      </form>

      <section className="card space-y-4 p-4">
        <div className="grid gap-3 md:grid-cols-3">
          <div><label className="label" htmlFor="user-search">Search</label><input id="user-search" className="input" placeholder="Name, username, role or branch" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} /></div>
          <div><label className="label" htmlFor="user-role-filter">Role</label><select id="user-role-filter" className="input" value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}><option value="all">All roles</option>{Object.entries(roles).map(([key, role]) => <option key={key} value={key}>{role.label}</option>)}</select></div>
          <div><label className="label" htmlFor="user-status-filter">Status</label><select id="user-status-filter" className="input" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}><option value="all">All statuses</option><option value="active">Active</option><option value="disabled">Disabled</option></select></div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="border-b border-paper-line bg-paper text-slate-600"><tr><th className="p-3">Name</th><th className="p-3">Login ID</th><th className="p-3">Password</th><th className="p-3">Role</th><th className="p-3">Branch</th><th className="p-3">Status</th><th className="p-3 text-right">Actions</th></tr></thead>
            <tbody>
              {loading && <tr><td colSpan="7" className="p-6 text-center text-slate-500">Loading users…</td></tr>}
              {!loading && shown.map((u) => {
                const self = String(u._id) === String(me.id);
                return <tr key={u._id} className="border-b border-paper-line last:border-0">
                  <td className="p-3 font-semibold">{u.name}{self && <span className="ml-2 text-xs font-normal text-slate-500">You</span>}</td>
                  <td className="p-3">{u.username}</td>
                  <td className="p-3"><span className="text-slate-500">{u.mustChangePassword ? 'Change required' : 'Hidden'}</span><span className="ml-1 text-xs text-slate-400">(secure)</span></td>
                  <td className="p-3">{roles[u.role]?.label || u.role}</td>
                  <td className="p-3">{u.branch?.name || <span className="text-slate-400">Unassigned</span>}{u.branch?.code && <span className="ml-1 text-xs text-slate-500">({u.branch.code})</span>}</td>
                  <td className="p-3">{u.active ? <span className="text-leaf">Active</span> : <span className="text-ruby">Disabled</span>}{u.mustChangePassword && <span className="ml-2 rounded bg-gold-soft px-2 py-0.5 text-xs text-gold-deep">Password reset pending</span>}</td>
                  <td className="space-x-1 p-3 text-right">
                    <button className="btn-ghost" onClick={() => setModal({ kind: 'edit', user: u, name: u.name, username: u.username, branch: u.branch?._id || '' })}>Edit profile</button>
                    {!self && <><button className="btn-ghost" onClick={() => setModal({ kind: 'role', user: u, role: u.role })}>Role</button><button className="btn-ghost" onClick={() => setModal({ kind: 'status', user: u })}>{u.active ? 'Disable' : 'Enable'}</button>{me.role === 'owner' && <button className="btn-ghost" onClick={() => setModal({ kind: 'reset', user: u, password: '', showPassword: false })}>Set password</button>}</>}
                  </td>
                </tr>;
              })}
              {!loading && !shown.length && <tr><td colSpan="7" className="p-8 text-center text-slate-500">{msg.text.startsWith('Could not load users:') ? <span>Unable to display the user list. <button type="button" className="font-semibold text-ruby underline" onClick={() => load()}>Retry</button></span> : users.length ? 'No users match these filters.' : 'No staff accounts yet. Add the first user above.'}</td></tr>}
            </tbody>
          </table>
        </div>
        {me.role === 'owner' && <p className="text-xs text-slate-500">Login IDs are shown here. Existing passwords are stored securely and cannot be viewed; use Set password to replace one. The new password is shown once after saving.</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
          <span>Showing {filtered.length ? (page - 1) * PAGE_SIZE + 1 : 0}–{Math.min(page * PAGE_SIZE, filtered.length)} of {filtered.length}</span>
          <div className="flex items-center gap-2"><button className="btn-ghost" disabled={page <= 1} onClick={() => setPage((v) => Math.max(1, v - 1))}>Previous</button><span>Page {page} of {pages}</span><button className="btn-ghost" disabled={page >= pages} onClick={() => setPage((v) => Math.min(pages, v + 1))}>Next</button></div>
        </div>
      </section>

      {modal?.kind === 'edit' && <Modal title={`Edit ${modal.user.name}`} onClose={() => setModal(null)}><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); patch(modal.user._id, { name: modal.name, username: modal.username, ...(String(modal.user._id) !== String(me.id) ? { branch: modal.branch || null } : {}) }); }}>
        <div><label className="label" htmlFor="edit-name">Name</label><input id="edit-name" autoFocus className="input" required minLength={2} maxLength={80} value={modal.name} onChange={(e) => setModal({ ...modal, name: e.target.value })} /></div>
        <div><label className="label" htmlFor="edit-username">Username</label><input id="edit-username" className="input" required minLength={3} maxLength={40} value={modal.username} onChange={(e) => setModal({ ...modal, username: e.target.value })} /></div>
        {String(modal.user._id) !== String(me.id) && <div><label className="label" htmlFor="edit-branch">Assigned branch</label><select id="edit-branch" className="input" value={modal.branch} onChange={(e) => setModal({ ...modal, branch: e.target.value })}><option value="">Unassigned</option>{branches.map((b) => <option key={b._id} value={b._id}>{b.name}{b.code ? ` · ${b.code}` : ''}</option>)}</select></div>}
        <div className="flex justify-end gap-2 pt-2"><button type="button" className="btn-ghost" onClick={() => setModal(null)}>Cancel</button><button className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</button></div>
      </form></Modal>}

      {modal?.kind === 'role' && <Modal title="Confirm role change" onClose={() => setModal(null)}><p className="text-sm text-slate-600">Changing a role changes what this user can access.</p><label className="label" htmlFor="confirm-role">New role for {modal.user.name}</label><select id="confirm-role" className="input" value={modal.role} onChange={(e) => setModal({ ...modal, role: e.target.value })}>{assignableRoles.map(([key, role]) => <option key={key} value={key}>{role.label}</option>)}</select><div className="flex justify-end gap-2"><button className="btn-ghost" onClick={() => setModal(null)}>Cancel</button><button className="btn-primary" disabled={saving || modal.role === modal.user.role} onClick={() => patch(modal.user._id, { role: modal.role })}>{saving ? 'Saving…' : 'Confirm role'}</button></div></Modal>}

      {modal?.kind === 'status' && <Modal title={modal.user.active ? 'Disable user account?' : 'Enable user account?'} onClose={() => setModal(null)}><p className="text-sm text-slate-600">{modal.user.active ? `${modal.user.name} will no longer be able to sign in. Existing records stay attached to this account.` : `${modal.user.name} will be able to sign in again.`}</p><div className="flex justify-end gap-2"><button className="btn-ghost" onClick={() => setModal(null)}>Cancel</button><button className="btn-primary" disabled={saving} onClick={() => patch(modal.user._id, { active: !modal.user.active }, modal.user.active ? 'User account disabled.' : 'User account enabled.')}>{saving ? 'Saving…' : modal.user.active ? 'Disable account' : 'Enable account'}</button></div></Modal>}

      {modal?.kind === 'reset' && <Modal title={`Set a new password for ${modal.user.name}`} onClose={() => setModal(null)}><form className="space-y-3" onSubmit={resetPassword}><p className="text-sm text-slate-600">This ends their current sessions. They will sign in with this password once, then choose their own password.</p><div><label className="label" htmlFor="temporary-password">New sign-in password</label><div className="flex gap-2"><input id="temporary-password" type={modal.showPassword ? 'text' : 'password'} autoComplete="new-password" className="input" minLength={12} required value={modal.password} onChange={(e) => setModal({ ...modal, password: e.target.value })} /><button type="button" className="btn-ghost shrink-0" onClick={() => setModal({ ...modal, showPassword: !modal.showPassword })}>{modal.showPassword ? 'Hide' : 'Show'}</button></div><p className="mt-1 text-xs text-slate-500">At least 12 characters</p></div><div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setModal(null)}>Cancel</button><button className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Set password'}</button></div></form></Modal>}
      {modal?.kind === 'reset-done' && <Modal title="Password updated" onClose={() => setModal(null)}><p className="text-sm text-slate-600">Share this new sign-in password with {modal.user.name}. It is shown only in this screen and is not saved as readable text.</p><div><label className="label" htmlFor="new-login-password">New password for {modal.user.username}</label><div className="flex gap-2"><input id="new-login-password" readOnly type={modal.showPassword ? 'text' : 'password'} className="input font-mono" value={modal.password} /><button type="button" className="btn-ghost shrink-0" onClick={() => setModal({ ...modal, showPassword: !modal.showPassword })}>{modal.showPassword ? 'Hide' : 'Show'}</button></div></div><div className="flex justify-end"><button className="btn-primary" onClick={() => setModal(null)}>Done</button></div></Modal>}
    </div>
  );
}
