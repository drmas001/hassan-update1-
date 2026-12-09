import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import {
  callStaffAdmin,
  useAuth,
  EMPLOYEE_CODE_PATTERN,
  MIN_PASSWORD_LENGTH,
} from '../lib/auth';
import toast from 'react-hot-toast';

const inputClass =
  'mt-1 appearance-none block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm placeholder-gray-400 focus:outline-none focus:ring-blue-500 focus:border-blue-500 sm:text-sm';

// One-time page: creates the first Admin account using the setup code that
// was issued when the database was installed. It stops working afterwards.
export function SetupPage() {
  const navigate = useNavigate();
  const { signIn } = useAuth();
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    setup_code: '',
    employee_code: '',
    name: '',
    password: '',
    confirm: '',
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!EMPLOYEE_CODE_PATTERN.test(formData.employee_code.trim())) {
      toast.error('Employee code must be 3-32 letters, digits, dots, dashes or underscores');
      return;
    }
    if (formData.password.length < MIN_PASSWORD_LENGTH) {
      toast.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
      return;
    }
    if (formData.password !== formData.confirm) {
      toast.error('Passwords do not match');
      return;
    }

    setLoading(true);
    try {
      await callStaffAdmin({
        action: 'bootstrap',
        setup_code: formData.setup_code.trim(),
        employee_code: formData.employee_code.trim(),
        name: formData.name.trim(),
        password: formData.password,
      });
      await signIn(formData.employee_code, formData.password);
      toast.success('Administrator account created');
      navigate('/admin', { replace: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Setup failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex justify-center">
          <ShieldCheck className="h-12 w-12 text-blue-600" />
        </div>
        <h2 className="mt-6 text-center text-3xl font-extrabold text-gray-900">First-time setup</h2>
        <p className="mt-2 text-center text-sm text-gray-600">
          Create the first administrator account. This page works only once.
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-4 shadow sm:rounded-lg sm:px-10">
          <form className="space-y-5" onSubmit={handleSubmit}>
            <div>
              <label htmlFor="setup_code" className="block text-sm font-medium text-gray-700">
                Setup code
              </label>
              <input
                id="setup_code"
                name="setup_code"
                type="text"
                autoComplete="off"
                required
                value={formData.setup_code}
                onChange={handleChange}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="employee_code" className="block text-sm font-medium text-gray-700">
                Your employee code
              </label>
              <input
                id="employee_code"
                name="employee_code"
                type="text"
                autoComplete="username"
                required
                value={formData.employee_code}
                onChange={handleChange}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="name" className="block text-sm font-medium text-gray-700">
                Full name
              </label>
              <input
                id="name"
                name="name"
                type="text"
                autoComplete="name"
                required
                value={formData.name}
                onChange={handleChange}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="password" className="block text-sm font-medium text-gray-700">
                Password (at least {MIN_PASSWORD_LENGTH} characters)
              </label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={MIN_PASSWORD_LENGTH}
                value={formData.password}
                onChange={handleChange}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="confirm" className="block text-sm font-medium text-gray-700">
                Confirm password
              </label>
              <input
                id="confirm"
                name="confirm"
                type="password"
                autoComplete="new-password"
                required
                value={formData.confirm}
                onChange={handleChange}
                className={inputClass}
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex justify-center py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50"
            >
              {loading ? 'Creating…' : 'Create administrator'}
            </button>
          </form>

          <p className="mt-6 text-center text-sm">
            <Link to="/login" className="text-blue-600 hover:text-blue-500">
              Back to sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
