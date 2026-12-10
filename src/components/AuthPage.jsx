import React, { useState, useEffect } from 'react';
import { 
  Lock, 
  Mail, 
  User, 
  ShieldCheck, 
  Phone, 
  AlertCircle, 
  CheckCircle2, 
  Eye, 
  EyeOff, 
  ArrowRight,
  ArrowLeft,
  KeyRound,
  Ticket,
  Activity,
  Bell
} from 'lucide-react';
import { authApi } from '../api/client';

const OFFICE_PANEL_ROLES = [
  'admin',
  'staff',
  'OFFICE_STAFF',
  'HOSPITAL_STAFF',
  'OFFICE_ADMIN',
  'HOSPITAL_ADMIN',
  'SUPER_ADMIN',
];

function persistUserSession(data) {
  localStorage.setItem('queueless_auth_token', data.token);
  localStorage.setItem('queueless_current_user', JSON.stringify(data.user));
  if (OFFICE_PANEL_ROLES.includes(data.user?.role)) {
    localStorage.setItem('queueless_office_token', data.token);
    localStorage.setItem('queueless_office_user', JSON.stringify(data.user));
  } else {
    localStorage.removeItem('queueless_office_token');
    localStorage.removeItem('queueless_office_user');
  }
}

export function AuthPage({ 
  initialMode = 'login', 
  separatePage = false,
  onAuthSuccess, 
  onNavigateHome,
  onSwitchPage,
}) {
  // Modes: 'login' | 'otp' | 'register' | 'forgot' | 'reset'
  const [mode, setMode] = useState(initialMode === 'register' ? 'register' : 'login');
  
  // Form fields
  const [email, setEmail] = useState(() => localStorage.getItem('queueless_remember_email') || '');
  const [rememberMe, setRememberMe] = useState(() => Boolean(localStorage.getItem('queueless_remember_email')));
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);

  // Support email invitation / password setup deep links (?mode=reset&token=...&email=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlMode = params.get('mode');
    const urlToken = params.get('token');
    const urlEmail = params.get('email');
    if (urlEmail) setEmail(urlEmail);
    if (urlToken) setResetToken(urlToken);
    if (urlMode === 'reset' && urlToken) {
      setMode('reset');
    } else if (urlMode === 'otp') {
      setMode('otp');
    }
  }, []);
  
  // Status states
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [otpPreviewUrl, setOtpPreviewUrl] = useState('');

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [otpCooldown]);

  // Sync mode with props when initialMode changes
  useEffect(() => {
    if (initialMode === 'register') {
      setMode('register');
    } else if (initialMode === 'login') {
      setMode('login');
    }
  }, [initialMode]);

  // Update route/hash when mode changes
  const switchMode = (newMode) => {
    if (separatePage && onSwitchPage) {
      if (newMode === 'register') {
        onSwitchPage('/signup');
        return;
      }
      if ((initialMode === 'register') && (newMode === 'login' || newMode === 'otp')) {
        onSwitchPage('/login');
        return;
      }
    }
    setMode(newMode);
    setError('');
    setSuccessMessage('');
    setOtpPreviewUrl('');
    if (newMode !== 'otp') {
      setOtpSent(false);
      setOtpCode('');
    }
    if (!separatePage) {
      if (newMode === 'login' || newMode === 'otp') {
        window.location.hash = 'signin';
      } else if (newMode === 'register') {
        window.location.hash = 'signup';
      }
    }
  };

  const handleRequestOtp = async () => {
    if (!email.trim()) {
      setError('Please enter your registered email address first.');
      return;
    }
    setLoading(true);
    setError('');
    setSuccessMessage('');
    setOtpPreviewUrl('');
    try {
      const res = await authApi.requestOtp(email.trim());
      if (res.success) {
        setOtpSent(true);
        setOtpCooldown(res.data?.cooldownSeconds || 30);
        setOtpPreviewUrl(res.data?.devPreviewUrl || '');
        setSuccessMessage(res.message || 'Verification OTP sent to your email.');
      }
    } catch (err) {
      setError(err.message || 'Could not send Email OTP.');
    } finally {
      setLoading(false);
    }
  };

  // Form submit handler
  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccessMessage('');

    try {
      if (mode === 'login') {
        const res = await authApi.login(email.trim(), password, { requireOtp: true });
        if (res.success && res.data?.otpRequired) {
          if (rememberMe) {
            localStorage.setItem('queueless_remember_email', email.trim());
          } else {
            localStorage.removeItem('queueless_remember_email');
          }
          setMode('otp');
          setOtpSent(true);
          setOtpCode('');
          setOtpCooldown(res.data.cooldownSeconds || 30);
          setOtpPreviewUrl(res.data.devPreviewUrl || '');
          setSuccessMessage(res.message || `6-digit verification OTP sent to ${res.data.email || email.trim()}.`);
        } else if (res.success && res.data?.token) {
          if (rememberMe) {
            localStorage.setItem('queueless_remember_email', email.trim());
          } else {
            localStorage.removeItem('queueless_remember_email');
          }
          persistUserSession(res.data);
          setSuccessMessage(`Welcome back, ${res.data.user.name}!`);
          setTimeout(() => {
            if (onAuthSuccess) onAuthSuccess(res.data.user);
          }, 300);
        }
      } else if (mode === 'otp') {
        if (!otpSent) {
          await handleRequestOtp();
          return;
        }
        if (!otpCode.trim() || otpCode.trim().length < 6) {
          throw new Error('Please enter the 6-digit OTP sent to your email.');
        }
        const res = await authApi.verifyOtp(email.trim(), otpCode.trim());
        if (res.success && res.data) {
          persistUserSession(res.data);
          setSuccessMessage(`Welcome back, ${res.data.user.name}!`);
          setTimeout(() => {
            if (onAuthSuccess) onAuthSuccess(res.data.user);
          }, 300);
        }
      } else if (mode === 'register') {
        if (!name.trim()) throw new Error('Please enter your full name.');
        if (!phone.trim()) throw new Error('Please enter your mobile number.');
        if (password.length < 6) throw new Error('Password must be at least 6 characters long.');
        if (password !== confirmPassword) throw new Error('Passwords do not match. Please re-enter.');
        if (!acceptedTerms) throw new Error('Please accept the Terms and Conditions to create your account.');

        const res = await authApi.register({
          name: name.trim(),
          email: email.trim(),
          password,
          phone: phone.trim(),
          countryCode,
          requireOtp: true,
          voiceReminderConsent: true,
        });

        if (res.success && res.data?.otpRequired) {
          setMode('otp');
          setOtpSent(true);
          setOtpCode('');
          setOtpCooldown(res.data.cooldownSeconds || 30);
          setOtpPreviewUrl(res.data.devPreviewUrl || '');
          setSuccessMessage(
            res.message || `Account created! Enter the 6-digit verification OTP sent to ${res.data.email || email.trim()}.`
          );
        } else if (res.success && res.data?.token) {
          persistUserSession(res.data);
          setSuccessMessage(`Account created successfully! Welcome, ${res.data.user.name}.`);
          setTimeout(() => {
            if (onAuthSuccess) onAuthSuccess(res.data.user);
          }, 300);
        }
      } else if (mode === 'forgot') {
        if (!email.trim()) throw new Error('Please enter your email address.');
        const res = await authApi.forgotPassword(email.trim());
        if (res.success) {
          setSuccessMessage(res.message || 'Password reset token generated.');
          if (res.resetToken) {
            setResetToken(res.resetToken);
            setMode('reset');
          }
        }
      } else if (mode === 'reset') {
        if (!resetToken.trim()) throw new Error('Reset token is required.');
        if (newPassword.length < 6) throw new Error('New password must be at least 6 characters long.');

        const res = await authApi.resetPassword(resetToken.trim(), newPassword);
        if (res.success) {
          setSuccessMessage('Password updated successfully! You can now sign in.');
          setMode('login');
          setPassword('');
          setNewPassword('');
          setResetToken('');
        }
      }
    } catch (err) {
      setError(err.message || 'Authentication request failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-split-shell">
      {/* LEFT BRAND PANEL */}
      <aside className="auth-brand-pane">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', marginBottom: '2.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                background: '#1E3A8A',
                border: '1px solid #3B82F6',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#FFFFFF',
              }}>
                <Ticket size={21} />
              </div>
              <div>
                <div style={{ fontSize: '1.15rem', fontWeight: 800, letterSpacing: '-0.02em', color: '#FFFFFF' }}>
                  QueueLess
                </div>
                <div style={{ fontSize: '0.74rem', color: '#94A3B8' }}>
                  Smart Queue Platform
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onNavigateHome}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                fontSize: '0.8rem',
                fontWeight: 600,
                padding: '0.45rem 0.85rem',
                borderRadius: '8px',
                border: '1px solid #334155',
                background: 'rgba(255, 255, 255, 0.06)',
                color: '#E2E8F0',
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={14} />
              <span>Explore Offices</span>
            </button>
          </div>

          <div style={{ maxWidth: '420px' }}>
            <div style={{
              display: 'inline-block',
              padding: '4px 10px',
              borderRadius: '6px',
              background: '#1E293B',
              border: '1px solid #334155',
              fontSize: '0.74rem',
              fontWeight: 700,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              color: '#93C5FD',
              marginBottom: '1.1rem',
            }}>
              Zero Physical Waiting Lines
            </div>

            <h2 style={{
              fontSize: '2.15rem',
              fontWeight: 800,
              letterSpacing: '-0.03em',
              lineHeight: 1.15,
              color: '#FFFFFF',
              margin: '0 0 0.75rem',
            }}>
              Your Time Matters.
            </h2>

            <p style={{
              fontSize: '1.05rem',
              color: '#CBD5E1',
              lineHeight: 1.55,
              margin: '0 0 2.25rem',
            }}>
              Book smarter. Wait less. Get served faster.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.85rem' }}>
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '8px',
                  background: 'rgba(59, 130, 246, 0.16)',
                  border: '1px solid rgba(96, 165, 250, 0.3)',
                  color: '#93C5FD',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}>
                  <Ticket size={18} />
                </div>
                <div>
                  <div style={{ fontSize: '0.94rem', fontWeight: 700, color: '#FFFFFF' }}>Book tokens remotely.</div>
                  <div style={{ fontSize: '0.82rem', color: '#94A3B8', marginTop: '2px', lineHeight: 1.45 }}>
                    Reserve your visit across hospitals, banks, and public service offices before leaving home.
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.85rem' }}>
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '8px',
                  background: 'rgba(59, 130, 246, 0.16)',
                  border: '1px solid rgba(96, 165, 250, 0.3)',
                  color: '#93C5FD',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}>
                  <Activity size={18} />
                </div>
                <div>
                  <div style={{ fontSize: '0.94rem', fontWeight: 700, color: '#FFFFFF' }}>Track your live queue.</div>
                  <div style={{ fontSize: '0.82rem', color: '#94A3B8', marginTop: '2px', lineHeight: 1.45 }}>
                    Monitor real-time counter assignments, people ahead, and predicted wait durations.
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.85rem' }}>
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '8px',
                  background: 'rgba(59, 130, 246, 0.16)',
                  border: '1px solid rgba(96, 165, 250, 0.3)',
                  color: '#93C5FD',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}>
                  <Bell size={18} />
                </div>
                <div>
                  <div style={{ fontSize: '0.94rem', fontWeight: 700, color: '#FFFFFF' }}>Get real-time notifications.</div>
                  <div style={{ fontSize: '0.82rem', color: '#94A3B8', marginTop: '2px', lineHeight: 1.45 }}>
                    Receive instant QR digital passes, Email OTP sign-in codes, and counter call alerts.
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div style={{ fontSize: '0.78rem', color: '#64748B', paddingTop: '2rem', borderTop: '1px solid rgba(148, 163, 184, 0.14)', marginTop: '2rem' }}>
          QueueLess &bull; Enterprise Queue &amp; Appointment Synchronization
        </div>
      </aside>

      {/* RIGHT AUTHENTICATION FORM PANEL */}
      <main className="auth-form-pane">
        <div
          className="animate-slide-down"
          style={{
            maxWidth: '470px',
            width: '100%',
            padding: '2.25rem 2rem',
            borderRadius: '14px',
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            boxShadow: '0 10px 28px rgba(15, 23, 42, 0.06)',
          }}
        >
          {/* Form Card Header */}
          <div style={{ marginBottom: '1.5rem' }}>
            <h1 style={{
              fontSize: '1.6rem',
              fontWeight: 800,
              letterSpacing: '-0.025em',
              color: '#0F172A',
              margin: '0 0 0.35rem',
            }}>
              {mode === 'login' && 'Welcome Back'}
              {mode === 'otp' && 'Email OTP Verification'}
              {mode === 'register' && 'Create Your Account'}
              {mode === 'forgot' && 'Reset Your Password'}
              {mode === 'reset' && 'Set Account Password'}
            </h1>

            <p style={{
              fontSize: '0.875rem',
              color: '#475569',
              lineHeight: 1.5,
              margin: 0,
            }}>
              {mode === 'login' && 'Manage your visits and skip the waiting lines.'}
              {mode === 'otp' && 'Enter your registered email to receive a single-use 6-digit login code.'}
              {mode === 'register' && 'Create a free QueueLess customer account to book tokens and receive QR passes.'}
              {mode === 'forgot' && 'Enter your email address to receive secure password recovery instructions.'}
              {mode === 'reset' && 'Enter your setup/reset token and choose a secure new password.'}
            </p>
          </div>

        {/* Error Alert Banner */}
        {error && (
          <div 
            role="alert"
            style={{
              background: 'var(--rose-subtle)',
              border: '1px solid var(--rose-border)',
              color: 'var(--rose-text)',
              padding: '0.75rem 0.95rem',
              borderRadius: '8px',
              fontSize: '0.84rem',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.6rem',
              marginBottom: '1.25rem',
              lineHeight: 1.4,
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div style={{ flex: 1 }}>{error}</div>
          </div>
        )}

        {/* Success Alert Banner */}
        {successMessage && (
          <div 
            role="status"
            style={{
              background: 'var(--emerald-subtle)',
              border: '1px solid var(--emerald-border)',
              color: 'var(--emerald-text)',
              padding: '0.75rem 0.95rem',
              borderRadius: '8px',
              fontSize: '0.84rem',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.6rem',
              marginBottom: '1.25rem',
            }}
          >
            <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div style={{ flex: 1 }}>
              <div>{successMessage}</div>
              {otpPreviewUrl && (
                <a
                  href={otpPreviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: 'inline-block',
                    marginTop: '0.5rem',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    color: 'var(--text-primary)',
                    textDecoration: 'underline',
                  }}
                >
                  Open Dev Email Inbox (View OTP Code)
                </a>
              )}
            </div>
          </div>
        )}

        {/* FORM CONTENT */}
        <form onSubmit={handleSubmit} noValidate={false}>
          {/* ===================== SIGN UP FIELDS ===================== */}
          {mode === 'register' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.25rem' }}>
              {/* Full Name */}
              <div>
                <label 
                  htmlFor="auth-fullname"
                  style={{
                    display: 'block',
                    fontSize: '0.825rem',
                    fontWeight: 600,
                    marginBottom: '0.4rem',
                    color: 'var(--text-primary)',
                  }}
                >
                  Full Name <span style={{ color: 'var(--rose)' }}>*</span>
                </label>
                <div style={{ position: 'relative' }}>
                  <User size={16} style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted)',
                  }} />
                  <input
                    id="auth-fullname"
                    name="name"
                    type="text"
                    required
                    autoComplete="name"
                    placeholder="e.g. Alex Johnson"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    style={{
                      width: '100%',
                      paddingLeft: '38px',
                      height: '42px',
                      borderRadius: '8px',
                    }}
                  />
                </div>
              </div>

              {/* Mobile Number with Country Code */}
              <div>
                <label 
                  htmlFor="auth-phone"
                  style={{
                    display: 'block',
                    fontSize: '0.825rem',
                    fontWeight: 600,
                    marginBottom: '0.4rem',
                    color: 'var(--text-primary)',
                  }}
                >
                  Mobile Number <span style={{ color: 'var(--rose)' }}>*</span>{' '}
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 400 }}>(For OTP verification &amp; queue reminders)</span>
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '108px 1fr', gap: '0.5rem' }}>
                  <select
                    aria-label="Country code"
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    style={{ height: '42px', borderRadius: '8px', fontWeight: 600 }}
                  >
                    <option value="+91">IN +91</option>
                    <option value="+1">US +1</option>
                    <option value="+44">UK +44</option>
                    <option value="+971">AE +971</option>
                    <option value="+65">SG +65</option>
                    <option value="+61">AU +61</option>
                  </select>
                  <div style={{ position: 'relative' }}>
                    <Phone size={16} style={{
                      position: 'absolute',
                      left: '12px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted)',
                    }} />
                    <input
                      id="auth-phone"
                      name="tel"
                      type="tel"
                      required
                      autoComplete="tel"
                      inputMode="tel"
                      placeholder={countryCode === '+91' ? '9876543210' : 'Mobile number'}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      style={{
                        width: '100%',
                        paddingLeft: '38px',
                        height: '42px',
                        borderRadius: '8px',
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===================== COMMON EMAIL FIELD ===================== */}
          {(mode === 'login' || mode === 'otp' || mode === 'register' || mode === 'forgot') && (
            <div style={{ marginBottom: '1rem' }}>
              <label 
                htmlFor="auth-email"
                style={{
                  display: 'block',
                  fontSize: '0.825rem',
                  fontWeight: 600,
                  marginBottom: '0.4rem',
                  color: 'var(--text-primary)',
                }}
              >
                Email Address <span style={{ color: 'var(--rose)' }}>*</span>
              </label>
              <div style={{ position: 'relative' }}>
                <Mail size={16} style={{
                  position: 'absolute',
                  left: '12px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                }} />
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="username"
                  inputMode="email"
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{
                    width: '100%',
                    paddingLeft: '38px',
                    height: '42px',
                    borderRadius: '8px',
                  }}
                />
                <span className="field-error-msg">Enter a valid email address (e.g. name@example.com).</span>
              </div>
            </div>
          )}

          {/* ===================== EMAIL OTP VERIFICATION FIELD ===================== */}
          {mode === 'otp' && otpSent && (
            <div style={{ marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                <label htmlFor="auth-otp" style={{ fontSize: '0.825rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  6-Digit Verification OTP <span style={{ color: 'var(--rose)' }}>*</span>
                </label>
                <button
                  type="button"
                  disabled={loading || otpCooldown > 0}
                  onClick={handleRequestOtp}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    fontSize: '0.78rem',
                    color: otpCooldown > 0 ? 'var(--text-muted)' : 'var(--cyan-text, #2563EB)',
                    cursor: otpCooldown > 0 ? 'not-allowed' : 'pointer',
                    fontWeight: 600,
                  }}
                >
                  {otpCooldown > 0 ? `Resend in ${otpCooldown}s` : 'Resend OTP'}
                </button>
              </div>
              <div style={{ position: 'relative' }}>
                <KeyRound size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input
                  id="auth-otp"
                  name="otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  placeholder="Enter 6-digit code"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  style={{
                    width: '100%',
                    paddingLeft: '38px',
                    height: '42px',
                    borderRadius: '8px',
                    fontFamily: 'JetBrains Mono, monospace',
                    letterSpacing: '0.18em',
                  }}
                />
                <span className="field-error-msg">Enter the exact 6-digit numeric OTP from your email.</span>
              </div>
            </div>
          )}

          {/* ===================== SIGN IN PASSWORD FIELD ===================== */}
          {mode === 'login' && (
            <div style={{ marginBottom: '1.25rem' }}>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '0.4rem',
              }}>
                <label 
                  htmlFor="auth-password"
                  style={{
                    fontSize: '0.825rem',
                    fontWeight: 600,
                    color: 'var(--text-primary)',
                  }}
                >
                  Password <span style={{ color: 'var(--rose)' }}>*</span>
                </label>
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    fontSize: '0.78rem',
                    color: 'var(--cyan-text, #2563EB)',
                    cursor: 'pointer',
                    fontWeight: 500,
                  }}
                >
                  Forgot password?
                </button>
              </div>
              <div style={{ position: 'relative' }}>
                <Lock size={16} style={{
                  position: 'absolute',
                  left: '12px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                }} />
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={{
                    width: '100%',
                    paddingLeft: '38px',
                    paddingRight: '38px',
                    height: '42px',
                    borderRadius: '8px',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  style={{
                    position: 'absolute',
                    right: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    padding: '4px',
                    display: 'flex',
                  }}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>

              <label
                htmlFor="auth-remember-me"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  marginTop: '0.75rem',
                  fontSize: '0.82rem',
                  color: '#475569',
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
              >
                <input
                  id="auth-remember-me"
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  style={{ width: '15px', height: '15px', accentColor: '#0F172A' }}
                />
                <span>Remember me on this device</span>
              </label>
            </div>
          )}

          {/* ===================== SIGN UP PASSWORD & CONFIRM ===================== */}
          {mode === 'register' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.25rem' }}>
              <div>
                <label 
                  htmlFor="auth-new-password"
                  style={{
                    display: 'block',
                    fontSize: '0.825rem',
                    fontWeight: 600,
                    marginBottom: '0.4rem',
                    color: 'var(--text-primary)',
                  }}
                >
                  Create Password <span style={{ color: 'var(--rose)' }}>*</span>
                </label>
                <div style={{ position: 'relative' }}>
                  <Lock size={16} style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted)',
                  }} />
                  <input
                    id="auth-new-password"
                    name="new-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder="At least 6 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    style={{
                      width: '100%',
                      paddingLeft: '38px',
                      paddingRight: '38px',
                      height: '42px',
                      borderRadius: '8px',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-muted)',
                      cursor: 'pointer',
                      padding: '4px',
                      display: 'flex',
                    }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div>
                <label 
                  htmlFor="auth-confirm-password"
                  style={{
                    display: 'block',
                    fontSize: '0.825rem',
                    fontWeight: 600,
                    marginBottom: '0.4rem',
                    color: 'var(--text-primary)',
                  }}
                >
                  Confirm Password <span style={{ color: 'var(--rose)' }}>*</span>
                </label>
                <div style={{ position: 'relative' }}>
                  <ShieldCheck size={16} style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted)',
                  }} />
                  <input
                    id="auth-confirm-password"
                    name="confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    placeholder="Repeat password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    style={{
                      width: '100%',
                      paddingLeft: '38px',
                      height: '42px',
                      borderRadius: '8px',
                    }}
                  />
                </div>
              </div>

              <label
                htmlFor="auth-accept-terms"
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '0.55rem',
                  fontSize: '0.8rem',
                  color: '#475569',
                  lineHeight: 1.4,
                  cursor: 'pointer',
                  marginTop: '0.15rem',
                }}
              >
                <input
                  id="auth-accept-terms"
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  style={{ width: '16px', height: '16px', marginTop: '2px', accentColor: '#0F172A', flexShrink: 0 }}
                />
                <span>
                  I accept the QueueLess <strong>Terms and Conditions</strong> and consent to receiving booking confirmations &amp; queue alerts by email.
                </span>
              </label>
            </div>
          )}

          {/* ===================== FORGOT PASSWORD TOKEN INPUT ===================== */}
          {mode === 'reset' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.25rem' }}>
              <div>
                <label 
                  htmlFor="auth-reset-token"
                  style={{
                    display: 'block',
                    fontSize: '0.825rem',
                    fontWeight: 600,
                    marginBottom: '0.4rem',
                    color: 'var(--text-primary)',
                  }}
                >
                  Reset Token <span style={{ color: 'var(--rose)' }}>*</span>
                </label>
                <div style={{ position: 'relative' }}>
                  <KeyRound size={16} style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted)',
                  }} />
                  <input
                    id="auth-reset-token"
                    name="token"
                    type="text"
                    required
                    placeholder="Enter reset token"
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    style={{
                      width: '100%',
                      paddingLeft: '38px',
                      height: '42px',
                      borderRadius: '8px',
                    }}
                  />
                </div>
              </div>

              <div>
                <label 
                  htmlFor="auth-reset-new-password"
                  style={{
                    display: 'block',
                    fontSize: '0.825rem',
                    fontWeight: 600,
                    marginBottom: '0.4rem',
                    color: 'var(--text-primary)',
                  }}
                >
                  New Password <span style={{ color: 'var(--rose)' }}>*</span>
                </label>
                <div style={{ position: 'relative' }}>
                  <Lock size={16} style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted)',
                  }} />
                  <input
                    id="auth-reset-new-password"
                    name="new-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder="At least 6 characters"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    style={{
                      width: '100%',
                      paddingLeft: '38px',
                      paddingRight: '38px',
                      height: '42px',
                      borderRadius: '8px',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-muted)',
                      cursor: 'pointer',
                      padding: '4px',
                      display: 'flex',
                    }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* SUBMIT BUTTON */}
          <button
            type="submit"
            disabled={loading}
            className="btn-primary"
            style={{
              width: '100%',
              height: '44px',
              justifyContent: 'center',
              fontSize: '0.9rem',
              fontWeight: 700,
              borderRadius: '8px',
              marginTop: '0.5rem',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            {loading ? (
              <span>Authenticating...</span>
            ) : (
              <>
                {mode === 'login' && <span>Sign In</span>}
                {mode === 'otp' && <span>{otpSent ? 'Verify OTP & Sign In' : 'Send Login OTP'}</span>}
                {mode === 'register' && <span>Create Account</span>}
                {mode === 'forgot' && <span>Generate Reset Token</span>}
                {mode === 'reset' && <span>Set New Password</span>}
                <ArrowRight size={16} />
              </>
            )}
          </button>

        </form>

        {/* BOTTOM SWITCHER & LINKS */}
        <div style={{
          marginTop: '1.5rem',
          paddingTop: '1.25rem',
          borderTop: '1px solid var(--border-color)',
          textAlign: 'center',
          fontSize: '0.84rem',
          color: 'var(--text-secondary)',
        }}>
          {(mode === 'login' || mode === 'otp') ? (
            <div>
              Don&apos;t have an account yet?{' '}
              <button
                type="button"
                onClick={() => switchMode('register')}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  color: '#0F172A',
                  fontWeight: 700,
                  cursor: 'pointer',
                  textDecoration: 'underline',
                  textUnderlineOffset: '3px',
                }}
              >
                Create Account
              </button>
            </div>
          ) : mode === 'register' ? (
            <div>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => switchMode('login')}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  color: '#0F172A',
                  fontWeight: 700,
                  cursor: 'pointer',
                  textDecoration: 'underline',
                  textUnderlineOffset: '3px',
                }}
              >
                Sign in to existing account
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => switchMode('login')}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: '#0F172A',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              ← Back to Sign In
            </button>
          )}

          {/* Continue as Guest option */}
          <div style={{ marginTop: '1rem' }}>
            <button
              type="button"
              onClick={onNavigateHome}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'var(--text-muted)',
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              Prefer to book as a guest? <span style={{ textDecoration: 'underline' }}>Explore Offices without an account →</span>
            </button>
          </div>
        </div>
        </div>
      </main>
    </div>
  );
}
export default AuthPage;
