import { useState } from 'react';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';

export default function Account() {
  const { user, updateUser } = useAuth();
  const [profile, setProfile] = useState({ name: user.name || '', username: user.username || '' });
  const [password, setPassword] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [profileMessage, setProfileMessage] = useState(null);
  const [passwordMessage, setPasswordMessage] = useState(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const saveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const payload = { name: profile.name, ...(user.role === 'owner' ? { username: profile.username } : {}) };
      const { data } = await api.patch('/auth/profile', payload);
      updateUser(data);
      setProfileMessage({ type: 'ok', text: 'Your profile has been updated.' });
    } catch (x) { setProfileMessage({ type: 'err', text: errMsg(x) }); }
    finally { setSavingProfile(false); }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    if (password.newPassword !== password.confirm) return setPasswordMessage({ type: 'err', text: 'The new passwords do not match.' });
    setSavingPassword(true);
    try {
      const { data } = await api.post('/auth/change-password', { currentPassword: password.currentPassword, newPassword: password.newPassword });
      localStorage.setItem('wn_token', data.token);
      updateUser(data.user);
      setPassword({ currentPassword: '', newPassword: '', confirm: '' });
      setPasswordMessage({ type: 'ok', text: 'Password updated. Your other signed-in sessions have ended.' });
    } catch (x) { setPasswordMessage({ type: 'err', text: errMsg(x) }); }
    finally { setSavingPassword(false); }
  };

  const notice = (msg) => msg && <div role="status" className={`rounded-md px-3 py-2 text-sm ${msg.type === 'ok' ? 'bg-leaf-soft text-leaf' : 'bg-ruby-soft text-ruby'}`}>{msg.text}</div>;

  return (
    <div className="max-w-3xl space-y-5">
      <div><h1 className="text-2xl font-extrabold text-ink">My account</h1><p className="mt-1 text-sm text-slate-600">View your account details. The shop owner manages login IDs and passwords.</p></div>

      <form onSubmit={saveProfile} className="card space-y-4 p-5">
        <h2 className="font-extrabold text-ink">Profile</h2>
        {notice(profileMessage)}
        <div className="grid gap-4 md:grid-cols-2">
          <div><label className="label" htmlFor="account-name">Name</label><input id="account-name" className="input" minLength={2} maxLength={80} required value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></div>
          <div><label className="label" htmlFor="account-username">Login ID</label>{user.role === 'owner' ? <input id="account-username" className="input" minLength={3} maxLength={40} required value={profile.username} onChange={(e) => setProfile({ ...profile, username: e.target.value })} /> : <p id="account-username" className="input bg-paper">{user.username}</p>}</div>
        </div>
        <p className="text-xs text-slate-500">Role: {user.roleLabel}. Contact an administrator to change your role or branch.</p>
        <button className="btn-primary" disabled={savingProfile}>{savingProfile ? 'Saving…' : 'Save profile'}</button>
      </form>

      {user.role === 'owner' && <form onSubmit={changePassword} className="card space-y-4 p-5">
        <h2 className="font-extrabold text-ink">Change password</h2>
        {notice(passwordMessage)}
        <div><label className="label" htmlFor="current-password">Current password</label><input id="current-password" type="password" autoComplete="current-password" className="input" required value={password.currentPassword} onChange={(e) => setPassword({ ...password, currentPassword: e.target.value })} /></div>
        <div className="grid gap-4 md:grid-cols-2">
          <div><label className="label" htmlFor="new-password">New password</label><input id="new-password" type="password" autoComplete="new-password" className="input" minLength={12} required value={password.newPassword} onChange={(e) => setPassword({ ...password, newPassword: e.target.value })} /><p className="mt-1 text-xs text-slate-500">Use at least 12 characters.</p></div>
          <div><label className="label" htmlFor="confirm-password">Confirm new password</label><input id="confirm-password" type="password" autoComplete="new-password" className="input" minLength={12} required value={password.confirm} onChange={(e) => setPassword({ ...password, confirm: e.target.value })} /></div>
        </div>
        <button className="btn-primary" disabled={savingPassword}>{savingPassword ? 'Updating…' : 'Update password'}</button>
      </form>}
    </div>
  );
}
