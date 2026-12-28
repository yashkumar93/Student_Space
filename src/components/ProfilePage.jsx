import { toast } from '@/components/ui/toast';
﻿import React, { useState } from 'react';
import { Check, Shuffle, LogOut } from 'lucide-react';
import StudentAvatar, { avatarColor, colors } from './StudentAvatar';
import { callSessionRpc, isStudentAuthError } from '../lib/supabase';

export default function ProfilePage({ session, onLogout, onSave }) {
  const { student, token } = session;
  const [roll, setRoll] = useState(student.roll_number || '');
  const [variant, setVariant] = useState(student.avatar_variant || 0);
  const [color, setColor] = useState(avatarColor(student));
  const [profileMessage, setProfileMessage] = useState('');
  const [passwordMessage, setPasswordMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [changing, setChanging] = useState(false);
  const changed = roll.trim() !== (student.roll_number || '') ||
    variant !== (student.avatar_variant || 0) || color !== avatarColor(student);

  async function saveProfile(event) {
    event.preventDefault();
    setSaving(true);
    const { error } = await callSessionRpc('save_student_profile', {
      p_roll_number: roll.trim(), p_variant: variant, p_color: color,
    }, token);
    setSaving(false);
    if (isStudentAuthError(error)) return onLogout();
    if (error) return setProfileMessage('Could not save your profile. Please try again.');
    onSave({ roll_number: roll.trim(), avatar_variant: variant, avatar_color: color });
    setProfileMessage('');
    toast({ state: 'success', message: 'Profile saved.' });
  }

  async function changePassword(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const { current, next, confirm } = form.elements;
    if (next.value !== confirm.value) return setPasswordMessage('The new passwords do not match.');
    if (new TextEncoder().encode(next.value).length > 72) return setPasswordMessage('Use a password of 72 bytes or fewer.');
    setChanging(true);
    const { error } = await callSessionRpc('change_student_password', {
      p_current: current.value, p_new: next.value,
    }, token);
    setChanging(false);
    if (isStudentAuthError(error)) return onLogout();
    if (error) return setPasswordMessage(error.code === 'P0001' ? error.message : 'Could not change your password. Please try again.');
    form.reset();
    setPasswordMessage('Password changed. Other sessions have been signed out.');
  }

  return (
    <main className="wrap profile-page" tabIndex={-1}>
      <h1>Profile details</h1>
      <form onSubmit={saveProfile} onChange={() => setProfileMessage('')}>
        <fieldset className="profile-layout" disabled={saving}>
          <div className="profile-art" style={{ backgroundColor: '#' + color }}>
            <StudentAvatar student={{ ...student, avatar_color: color, avatar_variant: variant }} size={264} />
            <button className="profile-shuffle" type="button" onClick={() => {
              setVariant(Math.floor(Math.random() * 2147483647));
              setProfileMessage('');
            }}><Shuffle size={16} /> Shuffle portrait</button>
          </div>
          <div className="profile-fields">
            <div><span className="profile-label">Student name</span><h2>{student.username}</h2></div>
            <label>Roll number<input value={roll} onChange={e => setRoll(e.target.value)} maxLength={64} placeholder="Enter your roll number" /></label>
            <fieldset className="profile-palette"><legend>Avatar background</legend>
              {Object.entries(colors).map(([name, hex]) => (
                <label key={hex} title={name} style={{ backgroundColor: '#' + hex }}>
                  <input type="radio" name="background" aria-label={name} checked={color === hex} onChange={() => setColor(hex)} />
                  {color === hex && <Check size={18} aria-hidden="true" />}
                </label>
              ))}
            </fieldset>
            <button className="portal-login-submit" disabled={!changed || saving}>{saving ? 'Saving…' : 'Save profile'}</button>
            <p role="status">{profileMessage}</p>
          </div>
        </fieldset>
      </form>
      <details className="profile-security">
        <summary>Change password</summary>
        <form onSubmit={changePassword} onChange={() => setPasswordMessage('')}>
          <label>Current password<input type="password" name="current" autoComplete="current-password" required /></label>
          <label>New password<input type="password" name="next" minLength={8} autoComplete="new-password" placeholder="At least 8 characters" required /></label>
          <label>Confirm new password<input type="password" name="confirm" autoComplete="new-password" required /></label>
          <button className="portal-login-submit" disabled={changing}>{changing ? 'Updating…' : 'Update password'}</button>
          <p role="status">{passwordMessage}</p>
        </form>
      </details>
      <button type="button" className="portal-nav-button profile-logout" onClick={onLogout}><LogOut size={16} /> Log out</button>
    </main>
  );
}
