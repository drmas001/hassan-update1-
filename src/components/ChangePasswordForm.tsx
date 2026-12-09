import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { useAuth, changeOwnPassword, MIN_PASSWORD_LENGTH } from '../lib/auth';
import toast from 'react-hot-toast';

const inputClass =
  'mt-1 block w-full rounded-md border border-gray-300 shadow-sm py-2 px-3 focus:outline-none focus:ring-blue-500 focus:border-blue-500 sm:text-sm';

interface ChangePasswordFormProps {
  onDone?: () => void;
}

export function ChangePasswordForm({ onDone }: ChangePasswordFormProps) {
  const { refreshUser } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) {
      toast.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
      return;
    }
    if (password !== confirm) {
      toast.error('Passwords do not match');
      return;
    }

    setLoading(true);
    try {
      await changeOwnPassword(currentPassword, password);
      await refreshUser();
      setCurrentPassword('');
      setPassword('');
      setConfirm('');
      toast.success('Password updated');
      onDone?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 max-w-sm">
      <div>
        <label htmlFor="current_password" className="block text-sm font-medium text-gray-700">
          Current password
        </label>
        <input
          id="current_password"
          type="password"
          autoComplete="current-password"
          required
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="new_password" className="block text-sm font-medium text-gray-700">
          New password (at least {MIN_PASSWORD_LENGTH} characters)
        </label>
        <input
          id="new_password"
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="confirm_password" className="block text-sm font-medium text-gray-700">
          Confirm new password
        </label>
        <input
          id="confirm_password"
          type="password"
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className={inputClass}
        />
      </div>
      <button
        type="submit"
        disabled={loading}
        className="inline-flex items-center px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50"
      >
        <KeyRound className="h-4 w-4 mr-2" />
        {loading ? 'Saving…' : 'Update password'}
      </button>
    </form>
  );
}
