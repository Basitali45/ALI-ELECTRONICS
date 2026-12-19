import React, { useState, useEffect } from 'react';
import { Lock, Eye, EyeOff, ShieldCheck, X, AlertCircle, KeyRound, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';

interface AdminLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function AdminLoginModal({ isOpen, onClose, onSuccess }: AdminLoginModalProps) {
  const { login, setupOwner } = useAuth();
  const [mode, setMode] = useState<'loading' | 'setup' | 'login'>('loading');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setUsername('');
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setError('');
      setLoading(false);
      return;
    }

    let cancelled = false;
    setError('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setMode('loading');

    api
      .getAuthStatus()
      .then((status) => {
        if (!cancelled) {
          setMode(status.needsSetup ? 'setup' : 'login');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMode('login');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanUsername = username.trim();

    if (mode === 'setup') {
      if (cleanUsername.length < 3) {
        setError('Owner username or email must be at least 3 characters.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }

      setLoading(true);
      try {
        await setupOwner(cleanUsername, password);
        onSuccess();
        onClose();
      } catch (err: any) {
        setError(err?.message || 'Unable to set up owner account.');
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      await login(cleanUsername, password);
      onSuccess();
      onClose();
    } catch (err: any) {
      if (err?.needsSetup) {
        setMode('setup');
        setPassword('');
        setConfirmPassword('');
        setError('Please create your store owner credentials first.');
      } else {
        setError(err?.message || 'Invalid email/username or password.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div
        className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 animate-modal-drop"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Admin Portal"
          className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="text-center space-y-2 mb-6">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
            {mode === 'setup' ? <KeyRound className="w-6 h-6" /> : <ShieldCheck className="w-6 h-6" />}
          </div>
          <h3 className="font-heading font-extrabold text-2xl text-slate-900 dark:text-white">
            {mode === 'setup' ? 'Create Owner Account' : 'ZAPLIX Admin Portal'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {mode === 'setup'
              ? 'Set a private owner username and strong password (8+ characters). No default credentials are stored.'
              : 'Sign in with your private owner credentials to manage products, orders, and store settings.'}
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {mode === 'loading' ? (
          <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            <span>Checking security status...</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" autoComplete="off">
            <div className="space-y-1.5">
              <label
                htmlFor="admin-login-username"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Owner Email or Username
              </label>
              <input
                id="admin-login-username"
                type="text"
                autoComplete={mode === 'setup' ? 'off' : 'username'}
                placeholder="Enter admin email or username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-login-password"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                {mode === 'setup' ? 'Create Password (minimum 8 characters)' : 'Password'}
              </label>
              <div className="relative">
                <input
                  id="admin-login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'setup' ? 'Minimum 8 characters' : 'Enter your password'}
                  minLength={mode === 'setup' ? 8 : undefined}
                  required
                  className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {mode === 'setup' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-login-confirm"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Confirm Password
                </label>
                <input
                  id="admin-login-confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  minLength={8}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl font-bold text-sm bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-500/20 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              <span>
                {loading
                  ? mode === 'setup'
                    ? 'Securing Account...'
                    : 'Authenticating...'
                  : mode === 'setup'
                    ? 'Save Owner Credentials'
                    : 'Sign In as Owner'}
              </span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
