import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth, type StaffRole } from '../lib/auth';
import { LoadingSpinner } from './LoadingSpinner';
import { ChangePasswordForm } from './ChangePasswordForm';

interface PrivateRouteProps {
  children: React.ReactNode;
  requiredRole?: StaffRole;
}

export function PrivateRoute({ children, requiredRole }: PrivateRouteProps) {
  const location = useLocation();
  const { user, loading } = useAuth();

  if (loading) {
    return <LoadingSpinner />;
  }

  if (!user) {
    // Redirect to login while saving the attempted location
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // A temporary password set by an administrator must be replaced first.
  if (user.must_change_password) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white shadow rounded-lg p-6 w-full max-w-md">
          <h2 className="text-lg font-medium text-gray-900">Choose a new password</h2>
          <p className="mt-1 mb-4 text-sm text-gray-600">
            Your password was set by an administrator. Choose your own before continuing.
          </p>
          <ChangePasswordForm />
        </div>
      </div>
    );
  }

  // Admins may open every page; other roles need the exact role.
  if (requiredRole && user.role !== requiredRole && user.role !== 'Admin') {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
}
