import React, { useState, useEffect } from 'react';
import { User, Mail, Phone, ShieldCheck, Lock, CheckCircle2, AlertCircle, Ticket, PhoneCall, KeyRound } from 'lucide-react';
import { authApi, customerApi } from '../api/client';

export function ProfileView({ currentUser, onUserUpdated, onNavigateExplore, onNavigateTokens }) {
  const [name, setName] = useState(currentUser?.name || '');
  const [phone, setPhone] = useState(currentUser?.phoneNumber || currentUser?.phone || '');
  const [countryCode, setCountryCode] = useState(currentUser?.phoneCountryCode || '+91');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');

  const [phoneOtp, setPhoneOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [phoneActionLoading, setPhoneActionLoading] = useState(false);
  const [phoneMsg, setPhoneMsg] = useState('');
  const [phoneErr, setPhoneErr] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMsg, setPwMsg] = useState('');
  const [pwErr, setPwErr] = useState('');

  useEffect(() => {
    setName(currentUser?.name || '');
    setPhone(currentUser?.phoneNumber || currentUser?.phone || '');
    setCountryCode(currentUser?.phoneCountryCode || '+91');
  }, [currentUser]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [otpCooldown]);

  const syncUser = (updatedUser) => {
    if (!updatedUser) return;
    localStorage.setItem('queueless_current_user', JSON.stringify(updatedUser));
    if (onUserUpdated) onUserUpdated(updatedUser);
  };

  const handleUpdateRegisteredPhone = async () => {
    setPhoneActionLoading(true);
    setPhoneMsg('');
    setPhoneErr('');
    try {
      const res = await customerApi.updatePhone(phone.trim(), countryCode);
      if (res.success && res.data?.user) {
        syncUser(res.data.user);
        setOtpSent(false);
        setPhoneOtp('');
        setPhoneMsg(res.message || 'Mobile number saved.');
      }
    } catch (err) {
      setPhoneErr(err.message || 'Could not update mobile number.');
    } finally {
      setPhoneActionLoading(false);
    }
  };

  const handleSendPhoneOtp = async () => {
    setPhoneActionLoading(true);
    setPhoneMsg('');
    setPhoneErr('');
    try {
      const res = await customerApi.sendPhoneOtp(phone.trim(), countryCode);
      if (res.success) {
        setOtpSent(true);
        setOtpCooldown(res.data?.cooldownSeconds || 30);
        setPhoneMsg(res.message || 'Verification OTP sent via SMS.');
      }
    } catch (err) {
      setPhoneErr(err.message || 'Phone OTP delivery failed.');
    } finally {
      setPhoneActionLoading(false);
    }
  };

  const handleVerifyPhoneOtp = async (e) => {
    e.preventDefault();
    setPhoneActionLoading(true);
    setPhoneMsg('');
    setPhoneErr('');
    try {
      const res = await customerApi.verifyPhoneOtp(phoneOtp.trim());
      if (res.success && res.data?.user) {
        syncUser(res.data.user);
        setOtpSent(false);
        setPhoneOtp('');
        setPhoneMsg(res.message || 'Mobile number verified successfully.');
      }
    } catch (err) {
      setPhoneErr(err.message || 'Invalid verification OTP.');
    } finally {
      setPhoneActionLoading(false);
    }
  };

  const handleToggleConsent = async (nextConsent) => {
    setPhoneActionLoading(true);
    setPhoneMsg('');
    setPhoneErr('');
    try {
      const res = await customerApi.updateVoiceConsent(nextConsent);
      if (res.success && res.data?.user) {
        syncUser(res.data.user);
        setPhoneMsg(res.message);
      }
    } catch (err) {
      setPhoneErr(err.message || 'Could not update voice reminder preference.');
    } finally {
      setPhoneActionLoading(false);
    }
  };

  if (!currentUser) {
    return (
      <div className="glass-panel" style={{ maxWidth: '520px', margin: '2rem auto', padding: '2.5rem', textAlign: 'center' }}>
        <User size={44} style={{ color: 'var(--text-muted)', margin: '0 auto 0.75rem' }} />
        <h2 style={{ fontSize: '1.25rem', fontWeight: 700 }}>Sign in to view your profile</h2>
        <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', margin: '0.5rem 0 1.25rem' }}>
          Manage your contact information, view your account role, and update your password securely.
        </p>
        <button type="button" onClick={onNavigateExplore} className="btn-primary">
          Explore Venues
        </button>
      </div>
    );
  }

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileSaving(true);
    setProfileMsg('');
    setProfileErr('');
      try {
      const res = await authApi.updateProfile({ name: name.trim(), phone: phone.trim(), countryCode });
      if (res.success && res.data?.user) {
        syncUser(res.data.user);
        setProfileMsg('Profile details updated in MongoDB.');
      }
    } catch (err) {
      setProfileErr(err.message || 'Could not update profile.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwMsg('');
    setPwErr('');
    if (newPassword.length < 6) {
      setPwErr('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwErr('New passwords do not match.');
      return;
    }
    setPwSaving(true);
    try {
      const res = await authApi.changePassword({ currentPassword, newPassword });
      if (res.success) {
        setPwMsg('Password changed successfully.');
        setCurrentPassword('');
        setNewPassword('');
        setConfirmNewPassword('');
      }
    } catch (err) {
      setPwErr(err.message || 'Failed to update password.');
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h2 style={{ fontSize: '1.6rem', fontWeight: 800, margin: 0 }}>Account & Profile Settings</h2>
          <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Keep your contact information updated for token SMS/email notifications and manage your password.
          </p>
        </div>
        <button type="button" onClick={onNavigateTokens} className="btn-secondary">
          <Ticket size={15} />
          <span>View My Bookings & History</span>
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.25rem' }}>
        {/* Profile Form */}
        <section className="glass-panel" style={{ padding: '1.5rem' }}>
          <h3 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <User size={18} />
            <span>Personal Details</span>
          </h3>

          {profileErr && (
            <div role="alert" style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', background: 'var(--rose-subtle)', border: '1px solid var(--rose-border)', color: 'var(--rose-text)', fontSize: '0.82rem', marginBottom: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <AlertCircle size={15} /> <span>{profileErr}</span>
            </div>
          )}
          {profileMsg && (
            <div role="status" style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', background: 'var(--emerald-subtle)', border: '1px solid var(--emerald-border)', color: 'var(--emerald-text)', fontSize: '0.82rem', marginBottom: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <CheckCircle2 size={15} /> <span>{profileMsg}</span>
            </div>
          )}

          <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div>
              <label htmlFor="prof-name" style={{ fontSize: '0.82rem', fontWeight: 600 }}>Full Name</label>
              <input
                id="prof-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={{ marginTop: '4px' }}
              />
            </div>

            <div>
              <label htmlFor="prof-email" style={{ fontSize: '0.82rem', fontWeight: 600 }}>Registered Email</label>
              <div style={{ position: 'relative', marginTop: '4px' }}>
                <Mail size={15} style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input
                  id="prof-email"
                  type="email"
                  disabled
                  value={currentUser.email || ''}
                  style={{ paddingLeft: '2.25rem', opacity: 0.75 }}
                />
              </div>
            </div>

            <div>
              <label htmlFor="prof-phone" style={{ fontSize: '0.82rem', fontWeight: 600 }}>Phone Number</label>
              <div style={{ position: 'relative', marginTop: '4px' }}>
                <Phone size={15} style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input
                  id="prof-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 9876543210"
                  style={{ paddingLeft: '2.25rem' }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              <ShieldCheck size={15} />
              <span>Account Role: <strong>{currentUser.normalizedRole || currentUser.role}</strong></span>
            </div>

            <button type="submit" disabled={profileSaving} className="btn-primary" style={{ height: '40px', marginTop: '0.25rem' }}>
              {profileSaving ? 'Saving...' : 'Save Profile Changes'}
            </button>
          </form>
        </section>

        {/* Change Password */}
        <section className="glass-panel" style={{ padding: '1.5rem' }}>
          <h3 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Lock size={18} />
            <span>Change Password</span>
          </h3>

          {pwErr && (
            <div role="alert" style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', background: 'var(--rose-subtle)', border: '1px solid var(--rose-border)', color: 'var(--rose-text)', fontSize: '0.82rem', marginBottom: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <AlertCircle size={15} /> <span>{pwErr}</span>
            </div>
          )}
          {pwMsg && (
            <div role="status" style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', background: 'var(--emerald-subtle)', border: '1px solid var(--emerald-border)', color: 'var(--emerald-text)', fontSize: '0.82rem', marginBottom: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <CheckCircle2 size={15} /> <span>{pwMsg}</span>
            </div>
          )}

          <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div>
              <label htmlFor="prof-curr-pw" style={{ fontSize: '0.82rem', fontWeight: 600 }}>Current Password</label>
              <input
                id="prof-curr-pw"
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                style={{ marginTop: '4px' }}
              />
            </div>

            <div>
              <label htmlFor="prof-new-pw" style={{ fontSize: '0.82rem', fontWeight: 600 }}>New Password</label>
              <input
                id="prof-new-pw"
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                style={{ marginTop: '4px' }}
              />
            </div>

            <div>
              <label htmlFor="prof-conf-pw" style={{ fontSize: '0.82rem', fontWeight: 600 }}>Confirm New Password</label>
              <input
                id="prof-conf-pw"
                type="password"
                required
                minLength={6}
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                style={{ marginTop: '4px' }}
              />
            </div>

            <button type="submit" disabled={pwSaving} className="btn-primary" style={{ height: '40px', marginTop: '0.25rem' }}>
              {pwSaving ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        </section>
      </div>

      {/* Mobile Number Verification & AI Voice Reminder Consent */}
      <section className="glass-panel" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
          <div>
            <h3 style={{ fontSize: '1.08rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <PhoneCall size={18} />
              <span>Mobile Verification &amp; AI Voice Reminder Preferences</span>
            </h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '3px' }}>
              Verify your registered mobile number via SMS OTP and manage your opt-in consent for transactional AI booking reminder calls.
            </p>
          </div>
          <span className={`badge ${currentUser.phoneVerified ? 'badge-emerald' : 'badge-amber'}`}>
            {currentUser.phoneVerified ? 'Phone Verified' : 'Verification Required'}
          </span>
        </div>

        {phoneErr && (
          <div role="alert" style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', background: 'var(--rose-subtle)', border: '1px solid var(--rose-border)', color: 'var(--rose-text)', fontSize: '0.82rem', marginBottom: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <AlertCircle size={15} /> <span>{phoneErr}</span>
          </div>
        )}
        {phoneMsg && (
          <div role="status" style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', background: 'var(--emerald-subtle)', border: '1px solid var(--emerald-border)', color: 'var(--emerald-text)', fontSize: '0.82rem', marginBottom: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <CheckCircle2 size={15} /> <span>{phoneMsg}</span>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.25rem' }}>
          {/* Number + OTP Verification */}
          <div style={{ padding: '1rem', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-secondary)' }}>
            <div style={{ fontSize: '0.86rem', fontWeight: 700, marginBottom: '0.6rem' }}>1. Registered Mobile Number</div>
            <div style={{ display: 'grid', gridTemplateColumns: '98px 1fr', gap: '0.5rem', marginBottom: '0.65rem' }}>
              <select
                aria-label="Mobile Country Code"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                style={{ height: '40px', fontWeight: 600 }}
              >
                <option value="+91">IN +91</option>
                <option value="+1">US +1</option>
                <option value="+44">UK +44</option>
                <option value="+971">AE +971</option>
                <option value="+65">SG +65</option>
                <option value="+61">AU +61</option>
              </select>
              <input
                type="tel"
                aria-label="Mobile number for verification"
                placeholder={countryCode === '+91' ? '9876543210' : 'Mobile number'}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                style={{ height: '40px' }}
              />
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                disabled={phoneActionLoading}
                onClick={handleUpdateRegisteredPhone}
                className="btn-secondary"
                style={{ height: '36px', minHeight: '36px', fontSize: '0.8rem' }}
              >
                Update Number
              </button>
              <button
                type="button"
                disabled={phoneActionLoading || otpCooldown > 0}
                onClick={handleSendPhoneOtp}
                className="btn-primary"
                style={{ height: '36px', minHeight: '36px', fontSize: '0.8rem' }}
              >
                {otpCooldown > 0 ? `Resend OTP in ${otpCooldown}s` : 'Send SMS Verification OTP'}
              </button>
            </div>

            {currentUser.phoneVerified && currentUser.phoneVerifiedAt && (
              <p style={{ fontSize: '0.75rem', color: 'var(--emerald-text)', marginTop: '0.6rem' }}>
                Verified on {new Date(currentUser.phoneVerifiedAt).toLocaleString()}
              </p>
            )}

            {otpSent && (
              <form onSubmit={handleVerifyPhoneOtp} style={{ marginTop: '0.85rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-color)', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <div style={{ position: 'relative', flex: 1 }}>
                  <KeyRound size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    placeholder="6-digit SMS OTP"
                    value={phoneOtp}
                    onChange={(e) => setPhoneOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    style={{ paddingLeft: '32px', height: '38px', fontFamily: 'JetBrains Mono, monospace' }}
                  />
                </div>
                <button type="submit" disabled={phoneActionLoading} className="btn-primary" style={{ height: '38px', minHeight: '38px', fontSize: '0.8rem' }}>
                  Verify OTP
                </button>
              </form>
            )}
          </div>

          {/* Explicit AI Voice Reminder Consent Control */}
          <div style={{ padding: '1rem', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '0.75rem' }}>
            <div>
              <div style={{ fontSize: '0.86rem', fontWeight: 700, marginBottom: '0.35rem' }}>2. Automated AI Voice Call Consent</div>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 }}>
                Transactional appointment reminder calls notify you of live queue movement and confirm your arrival. Promotional calls are never made, and you may opt out anytime.
              </p>
              <div style={{ marginTop: '0.65rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                Status:{' '}
                <strong style={{ color: currentUser.voiceReminderConsent ? 'var(--emerald-text)' : 'var(--text-primary)' }}>
                  {currentUser.voiceReminderConsent ? 'Opted In (Transactional Reminders Enabled)' : 'Disabled / Opted Out'}
                </strong>
                {currentUser.voiceReminderConsent && currentUser.voiceReminderConsentAt && (
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    Consented: {new Date(currentUser.voiceReminderConsentAt).toLocaleString()}
                  </div>
                )}
                {!currentUser.voiceReminderConsent && currentUser.voiceReminderOptOutAt && (
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    Opted out: {new Date(currentUser.voiceReminderOptOutAt).toLocaleString()}
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {currentUser.voiceReminderConsent ? (
                <button
                  type="button"
                  disabled={phoneActionLoading}
                  onClick={() => handleToggleConsent(false)}
                  className="btn-secondary"
                  style={{ height: '36px', minHeight: '36px', fontSize: '0.8rem', borderColor: '#fecaca', color: '#991b1b' }}
                >
                  Withdraw Voice Call Consent
                </button>
              ) : (
                <button
                  type="button"
                  disabled={phoneActionLoading || !currentUser.phoneVerified}
                  onClick={() => handleToggleConsent(true)}
                  className="btn-primary"
                  style={{ height: '36px', minHeight: '36px', fontSize: '0.8rem' }}
                >
                  Enable AI Voice Reminders
                </button>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
export default ProfileView;
